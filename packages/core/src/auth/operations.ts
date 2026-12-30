import { randomUUID } from 'node:crypto';
import type { FlexicmsAPIContext } from '../api/context';
import { getFlexicmsConfig } from '../collections';
import type { Collection, CollectionAuthHookArgs, HookContext } from '../flexi/types';
import { getDb } from '../collections';
import { normalizeAuth, stripHiddenFields } from './fields';
import { signToken } from './jwt';
import { setTokenCookie, clearTokenCookie } from './cookies';
import { createSession, deleteSession, deleteSessionsForUser, extendSession } from './sessions';
import { redeemRefreshToken } from './refresh-tokens';
import { buildHookRequest, createHookContext, runHooks } from '../hooks/context';
import { handleRestError } from '../api/after-error';
import { jsonError } from '../api/errors';
import { computePermissions } from '../access/permissions';
import type { DatabaseAdapter } from '@flexicms/db';
import { getFlexicms } from '../local-api';

const json = (data: unknown, status = 200): Response =>
	new Response(JSON.stringify(data), {
		status,
		headers: { 'Content-Type': 'application/json' },
	});

/**
 * Envuelve una operación de auth (spec hooks/overview R7): crea el contexto único
 * de la operación, lo comparte con los hooks y, si un hook lanza un error, lo
 * devuelve formateado como `{ errors: [{ message }] }` tras correr `afterError`.
 * La instancia de la Local API se expone a los hooks como `req.flexicms` (L2).
 */
async function withHookContext(
	collection: Collection,
	user: Record<string, unknown> | null | undefined,
	run: (context: HookContext) => Promise<Response>,
): Promise<Response> {
	const context = createHookContext();
	try {
		return await run(context);
	} catch (error) {
		return handleRestError({ error, config: getFlexicmsConfig(), collection, user: user ?? null, context, flexicms: getFlexicms() });
	}
}

/** `req` de hooks de auth con el contexto compartido de la operación. */
function authHookReq(
	collection: Collection,
	context: HookContext,
	user?: Record<string, unknown> | null,
): import('../flexi/types').HookRequest {
	return buildHookRequest({ config: getFlexicmsConfig(), collection, user, context, flexicms: getFlexicms() });
}

async function readBody(request: Request): Promise<Record<string, unknown> | null> {
	try {
		const body = await request.json();
		if (typeof body === 'object' && body !== null && !Array.isArray(body)) {
			return body as Record<string, unknown>;
		}
	} catch {
		// no body
	}
	return null;
}

export function missingAuthResponse(): Response {
	return jsonError('The requested operation is not available for this collection.', 404);
}

/**
 * D1 — POST /api/{col}/login: delega en `flexicms.login` (spec local-api L24) y
 * añade la parte HTTP (mensaje, cookie, `removeTokenFromResponses`).
 */
export async function loginOperation(ctx: FlexicmsAPIContext, collection: Collection): Promise<Response> {
	return withHookContext(collection, null, async (context) => {
		const auth = normalizeAuth(collection.auth);

		const body = (await readBody(ctx.request)) ?? {};
		const { email, password } = body as { email?: unknown; password?: unknown };
		const username = (body as { username?: unknown }).username;

		const flexicms = getFlexicms();
		const result = await flexicms.login({
			collection: collection.slug,
			email: typeof email === 'string' ? email : undefined,
			username: typeof username === 'string' ? username : undefined,
			password: typeof password === 'string' ? password : '',
			context,
			req: ctx.request,
		});

		const data: Record<string, unknown> = { message: 'Auth Passed', user: result.user };
		if (!auth.removeTokenFromResponses) {
			data.token = result.token;
			data.exp = result.exp;
			if (result.refreshToken !== undefined) data.refreshToken = result.refreshToken;
		}
		const res = json(data, 200);
		setTokenCookie(res.headers, result.token, { maxAge: auth.tokenExpiration, ...auth.cookies });
		return res;
	});
}

/** D2 — POST /api/{col}/logout (sesiones/cookies; sin operación en la Local API). */
export async function logoutOperation(ctx: FlexicmsAPIContext, collection: Collection): Promise<Response> {
	return withHookContext(collection, ctx.locals.user, async (context) => {
		const db: DatabaseAdapter = getDb();
		const auth = normalizeAuth(collection.auth);
		const allSessions = ctx.url.searchParams.get('allSessions') === 'true';

		if (auth.useSessions && ctx.locals.sid) {
			if (allSessions && ctx.locals.user?.id) {
				await deleteSessionsForUser(db, collection.slug, String(ctx.locals.user.id));
			} else {
				await deleteSession(db, collection.slug, ctx.locals.sid);
			}
		}

		const res = json({ message: 'You have been logged out successfully.' }, 200);
		clearTokenCookie(res.headers, { ...auth.cookies });

		await runHooks(collection.hooks?.afterLogout, {
			collection,
			req: authHookReq(collection, context, ctx.locals.user),
			context,
			operation: 'logout',
		});

		return res;
	});
}

/** D3 — POST /api/{col}/unlock: delega en `flexicms.unlock` (L26). */
export async function unlockOperation(ctx: FlexicmsAPIContext, collection: Collection): Promise<Response> {
	return withHookContext(collection, ctx.locals.user, async (context) => {
		if (!ctx.locals.user) return jsonError('Unauthorized', 401);

		const body = (await readBody(ctx.request)) ?? {};
		const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : undefined;
		const username = typeof body.username === 'string' ? body.username.trim() : undefined;

		const flexicms = getFlexicms();
		await flexicms.unlock({
			collection: collection.slug,
			email,
			username,
			user: ctx.locals.user,
			context,
		});
		return json({ message: 'Success' });
	});
}

/** D4 — POST /api/{col}/refresh-token (sesiones/cookies; sin operación en la Local API). */
export async function refreshOperation(ctx: FlexicmsAPIContext, collection: Collection): Promise<Response> {
	return withHookContext(collection, ctx.locals.user, async (context) => {
		const db: DatabaseAdapter = getDb();
		const auth = normalizeAuth(collection.auth);

		// RT15: un `refreshToken` string no vacío en el body bifurca a la ruta de
		// refresh tokens, que no depende del access token/cookie/locals.user.
		const body = await readBody(ctx.request);
		const bodyRefreshToken =
			body && typeof body.refreshToken === 'string' && body.refreshToken.length > 0
				? body.refreshToken
				: null;
		if (bodyRefreshToken) {
			const redeemed = await redeemRefreshToken({
				config: getFlexicmsConfig(),
				collection,
				refreshToken: bodyRefreshToken,
				context,
			});
			if (!redeemed) return jsonError('Token refresh failed', 403);
			const user = redeemed.user;

			// RT20: hooks `refresh` tras validar/canjear y resolver el usuario.
			if (collection.hooks?.refresh?.length) {
				const refreshArgs: CollectionAuthHookArgs = {
					collection,
					req: authHookReq(collection, context, user),
					context,
					operation: 'refresh-token',
					user,
					args: { user },
				};
				for (const hook of collection.hooks.refresh) {
					const maybe = await hook(refreshArgs);
					if (maybe !== undefined) {
						if (maybe instanceof Response) return maybe;
						if (maybe && typeof maybe === 'object' && !Array.isArray(maybe)) {
							const value = { ...(maybe as Record<string, unknown>) };
							if (value.refreshToken === undefined) value.refreshToken = redeemed.refreshToken;
							return json(value, 200);
						}
						return json(maybe, 200);
					}
				}
			}

			const [visible] = stripHiddenFields([user], collection);
			const data: Record<string, unknown> = {
				message: 'Token refresh successful',
				refreshedToken: redeemed.token,
				exp: redeemed.exp,
				refreshToken: redeemed.refreshToken,
				user: { ...visible, collection: collection.slug },
			};
			if (auth.removeTokenFromResponses) {
				delete data.refreshedToken;
				delete data.exp;
				delete data.refreshToken;
			}
			const res = json(data, 200);
			setTokenCookie(res.headers, redeemed.token, {
				maxAge: auth.tokenExpiration,
				...auth.cookies,
			});
			await runHooks(collection.hooks?.afterRefresh, {
				collection,
				req: authHookReq(collection, context, user),
				context,
				operation: 'refresh-token',
				token: redeemed.token,
				exp: redeemed.exp,
			});
			return res;
		}

		const user = ctx.locals.user;
		if (!user || ctx.locals.strategy !== 'local-jwt') {
			return jsonError('Token refresh failed', 401);
		}

		// refresh: reemplaza el flujo por defecto si devuelve un valor.
		if (collection.hooks?.refresh?.length) {
			const refreshArgs: CollectionAuthHookArgs = {
				collection,
				req: authHookReq(collection, context, user),
				context,
				operation: 'refresh-token',
				user,
				args: { user },
			};
			for (const hook of collection.hooks.refresh) {
				const maybe = await hook(refreshArgs);
				if (maybe !== undefined) {
					return maybe instanceof Response ? maybe : json(maybe, 200);
				}
			}
		}

		// RT8: con refreshTokens activo, el refresco por access token/cookie
		// también extiende la sesión con `refreshTokens.expiration`.
		const sessionExpiration = auth.refreshTokens
			? auth.refreshTokens.expiration
			: auth.tokenExpiration;
		let sid = ctx.locals.sid ?? undefined;
		if (auth.useSessions) {
			if (sid) {
				// I3: no se emite un token nuevo si la sesión ya no existe/coincide.
				const extended = await extendSession(
					db,
					collection.slug,
					sid,
					new Date(Date.now() + sessionExpiration * 1000),
					String(user.id),
				);
				if (!extended) return jsonError('Token refresh failed', 401);
			} else {
				sid = await createOrReuseSession(db, collection, user, sessionExpiration);
			}
		}

		const token = await signToken({
			collection,
			user,
			tokenExpiration: auth.tokenExpiration,
			sid,
			config: getFlexicmsConfig(),
		});
		const exp = Math.floor(Date.now() / 1000) + auth.tokenExpiration;
		const [visible] = stripHiddenFields([user], collection);

		const data: Record<string, unknown> = {
			message: 'Token refresh successful',
			refreshedToken: token,
			exp,
			user: { ...visible, collection: collection.slug },
		};
		if (auth.removeTokenFromResponses) {
			delete data.refreshedToken;
			delete data.exp;
		}
		const res = json(data, 200);
		setTokenCookie(res.headers, token, { maxAge: auth.tokenExpiration, ...auth.cookies });

		await runHooks(collection.hooks?.afterRefresh, {
			collection,
			req: authHookReq(collection, context, user),
			context,
			operation: 'refresh-token',
			token,
			exp,
		});

		return res;
	});
}

/** D5 — POST /api/{col}/verify/[token]: delega en `flexicms.verifyEmail` (L28). */
export async function verifyOperation(ctx: FlexicmsAPIContext, collection: Collection): Promise<Response> {
	const flexicms = getFlexicms();
	try {
		await flexicms.verifyEmail({
			collection: collection.slug,
			token: ctx.params.token ?? '',
			req: ctx.request,
		});
		return json({ message: 'Email verified successfully.' }, 200);
	} catch (error) {
		return handleRestError({ error, config: getFlexicmsConfig(), collection, user: ctx.locals.user, context: createHookContext(), flexicms });
	}
}

/** D6 — GET /api/{col}/me (sesiones/cookies; sin operación en la Local API). */
export async function meOperation(ctx: FlexicmsAPIContext, collection: Collection): Promise<Response> {
	return withHookContext(collection, ctx.locals.user, async (context) => {
		const db: DatabaseAdapter = getDb();
		const auth = normalizeAuth(collection.auth);
		const user = ctx.locals.user;
		const strategy = ctx.locals.strategy ?? 'local-jwt';

		// me: reemplaza el flujo por defecto si devuelve un valor.
		if (collection.hooks?.me?.length) {
			const meArgs: CollectionAuthHookArgs = {
				collection,
				req: authHookReq(collection, context, user),
				context,
				operation: 'me',
				user: user ?? undefined,
				args: { user: user ?? undefined },
			};
			for (const hook of collection.hooks.me) {
				const maybe = await hook(meArgs);
				if (maybe !== undefined) {
					return maybe instanceof Response ? maybe : json(maybe, 200);
				}
			}
		}

		if (!user) return json({ user: null, permissions: null });

		// Access Operation (spec local-api L23): el mismo mapa que `flexicms.auth`.
		const permissions = await computePermissions({
			config: getFlexicmsConfig(),
			user,
			context,
			flexicms: getFlexicms(),
		});
		const [visible] = stripHiddenFields([{ ...user, _strategy: strategy }], collection);
		const data: Record<string, unknown> = { user: visible, collection: collection.slug, permissions };

		let res: Response;
		if (strategy === 'local-jwt') {
			let sid: string | undefined;
			if (auth.useSessions) {
				sid = ctx.locals.sid ?? undefined;
				if (!sid) sid = await createOrReuseSession(db, collection, user, auth.tokenExpiration);
			}
			const token = await signToken({
				collection,
				user,
				tokenExpiration: auth.tokenExpiration,
				sid,
				config: getFlexicmsConfig(),
			});
			const exp = Math.floor(Date.now() / 1000) + auth.tokenExpiration;
			if (!auth.removeTokenFromResponses) {
				data.token = token;
				data.exp = exp;
			}
			res = json(data, 200);
			setTokenCookie(res.headers, token, { maxAge: auth.tokenExpiration, ...auth.cookies });
		} else {
			res = json(data, 200);
		}

		// afterMe: tras construir la respuesta; un hook que devuelva una Response la reemplaza.
		const meArgs: CollectionAuthHookArgs = {
			collection,
			req: authHookReq(collection, context, visible),
			context,
			operation: 'me',
			user: visible,
			response: res,
		};
		for (const hook of collection.hooks?.afterMe ?? []) {
			const maybe = await hook(meArgs);
			if (maybe instanceof Response) return maybe;
		}

		return res;
	});
}

/** D7 — POST /api/{col}/forgot-password: delega en `flexicms.forgotPassword` (L25). */
export async function forgotPasswordOperation(ctx: FlexicmsAPIContext, collection: Collection): Promise<Response> {
	return withHookContext(collection, ctx.locals.user, async (context) => {
		const body = (await readBody(ctx.request)) ?? {};
		const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';

		const flexicms = getFlexicms();
		await flexicms.forgotPassword({
			collection: collection.slug,
			email,
			user: ctx.locals.user ?? null,
			context,
			req: ctx.request,
		});
		return json({ message: 'Success' });
	});
}

/** D8 — POST /api/{col}/reset-password: delega en `flexicms.resetPassword` (L26) y añade la cookie. */
export async function resetPasswordOperation(ctx: FlexicmsAPIContext, collection: Collection): Promise<Response> {
	return withHookContext(collection, null, async (context) => {
		const auth = normalizeAuth(collection.auth);
		const body = (await readBody(ctx.request)) ?? {};
		const { token, password } = body as { token?: unknown; password?: unknown };

		const flexicms = getFlexicms();
		const result = await flexicms.resetPassword({
			collection: collection.slug,
			token: typeof token === 'string' ? token : '',
			password: typeof password === 'string' ? password : '',
			context,
		});

		const data: Record<string, unknown> = {
			message: 'Password reset successfully.',
			token: result.token,
			user: result.user,
			exp: result.exp,
		};
		if (auth.removeTokenFromResponses) {
			delete data.token;
			delete data.exp;
		}
		const res = json(data, 200);
		setTokenCookie(res.headers, result.token, { maxAge: auth.tokenExpiration, ...auth.cookies });
		return res;
	});
}

async function createOrReuseSession(
	db: DatabaseAdapter,
	collection: Collection,
	user: Record<string, unknown>,
	tokenExpiration: number,
): Promise<string> {
	const sid = randomUUID();
	await createSession(db, {
		userId: String(user.id),
		collection: collection.slug,
		sid,
		expiration: new Date(Date.now() + tokenExpiration * 1000),
	});
	return sid;
}
