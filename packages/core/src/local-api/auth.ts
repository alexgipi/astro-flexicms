import { randomUUID } from 'node:crypto';

import type { Collection, CollectionAuthHookArgs, FlexiCmsConfig, HookContext } from '../flexi/types';
import { getCollection as getCollectionFromConfig } from '../flexi/config-helpers';
import { buildAccessRequest, resolveAccess } from '../access';
import { buildHookRequest, createHookContext, runTransformHooks } from '../hooks/context';
import {
	normalizeAuth,
	stripHiddenFields,
	prepareAuthWriteData,
} from '../auth/fields';
import {
	computeLockUntil,
	hashPassword,
	isLocked,
	needsPasswordRehash,
	resolveCollectionPasswordHashing,
	verifyPassword,
} from '../auth/password';
import { signResetToken, signToken, verifyResetToken } from '../auth/jwt';
import { createSession, deleteSessionsForUser } from '../auth/sessions';
import { createAuthToken, redeemRefreshToken } from '../auth/refresh-tokens';
import { sendForgotPasswordEmail } from '../auth/email';
import { resolveRequestUser } from '../auth/strategies';
import { computePermissions } from '../access/permissions';
import { APIError, notFoundError, forbiddenError } from './errors';
import type {
	AuthOptions,
	AuthResult,
	Document,
	FlexiCms,
	ForgotPasswordOptions,
	ForgotPasswordResult,
	LoginOptions,
	LoginResult,
	RedeemRefreshTokenOptions,
	RedeemRefreshTokenResult,
	ResetPasswordOptions,
	ResetPasswordResult,
	UnlockOptions,
	VerifyEmailOptions,
} from './types';

function resolveAuthCollection(config: FlexiCmsConfig, slug: string): Collection {
	const collection = getCollectionFromConfig(config, slug);
	if (!collection) throw new APIError(`Unknown collection: ${slug}`, 404);
	if (!collection.auth) throw new APIError(`Unauthorized`, 401);
	return collection;
}

function authHookReq(
	config: FlexiCmsConfig,
	collection: Collection,
	context: HookContext,
	flexicms: FlexiCms,
	user?: Record<string, unknown> | null,
): import('../flexi/types').HookRequest {
	return buildHookRequest({ config, collection, user, context, flexicms });
}

async function createOrReuseSession(
	flexicms: FlexiCms,
	collection: Collection,
	user: Record<string, unknown>,
	tokenExpiration: number,
): Promise<string> {
	const sid = randomUUID();
	await createSession(flexicms.config.db, {
		userId: String(user.id),
		collection: collection.slug,
		sid,
		expiration: new Date(Date.now() + tokenExpiration * 1000),
	});
	return sid;
}

/** L23 (login) — parity con `src/lib/auth/operations.ts` (D1) sin cookies. */
export async function localLogin(flexicms: FlexiCms, options: LoginOptions): Promise<LoginResult> {
	const { config } = flexicms;
	const collection = resolveAuthCollection(config, options.collection);
	const auth = normalizeAuth(collection.auth);
	const passwordHashing = resolveCollectionPasswordHashing(collection, config);
	if (auth.disableLocalStrategy) {
		throw new APIError('Local authentication is disabled for this collection.', 401);
	}

	const { email, password } = options;
	const username = options.username;

	let user: Record<string, unknown> | null = null;
	if (auth.loginWithUsername.enabled) {
		const uname = typeof username === 'string' ? username.trim() : '';
		const em = typeof email === 'string' ? email.trim().toLowerCase() : '';
		if (uname) {
			const rows = await config.db.list(collection.slug, { where: { username: uname }, limit: 1 });
			user = rows[0] ?? null;
		} else if (em && auth.loginWithUsername.allowEmailLogin) {
			const rows = await config.db.list(collection.slug, { where: { email: em }, limit: 1 });
			user = rows[0] ?? null;
		}
	} else {
		const em = typeof email === 'string' ? email.trim().toLowerCase() : '';
		if (!em) throw new APIError('Invalid Credentials', 401);
		const rows = await config.db.list(collection.slug, { where: { email: em }, limit: 1 });
		user = rows[0] ?? null;
	}

	if (!user) throw new APIError('Invalid Credentials', 401);
	if (isLocked(user.lockUntil)) throw new APIError('Account locked. Too many login attempts.', 423);
	if (auth.verify && !user._verified) throw new APIError('Email not verified.', 403);

	const passwordValue = typeof password === 'string' ? password : '';
	const match = await verifyPassword(passwordValue, user.password as string | null);
	if (!match) {
		const attempts = Number(user.loginAttempts ?? 0) + 1;
		const lock = computeLockUntil(auth.maxLoginAttempts, auth.lockTime, attempts);
		await config.db.update(collection.slug, String(user.id), {
			loginAttempts: attempts,
			lockUntil: lock ? new Date(lock) : null,
		});
		if (lock) throw new APIError('Account locked. Too many login attempts.', 423);
		throw new APIError('Invalid Credentials', 401);
	}

	const authUpdates: Record<string, unknown> = { loginAttempts: 0, lockUntil: null };
	if (needsPasswordRehash(user.password as string | null | undefined, passwordHashing)) {
		const upgraded = await hashPassword(passwordValue, passwordHashing);
		authUpdates.password = upgraded;
		user = { ...user, password: upgraded };
	}
	await config.db.update(collection.slug, String(user.id), authUpdates);

	const context = createHookContext(options.context);
	let loginUser = user;
	const beforeArgs: CollectionAuthHookArgs = {
		collection,
		req: authHookReq(config, collection, context, flexicms, loginUser),
		context,
		operation: 'login',
		user: loginUser ?? undefined,
	};
	await runTransformHooks(collection.hooks?.beforeLogin, beforeArgs, 'user');
	if (beforeArgs.user) loginUser = beforeArgs.user;

	const { token, exp, refreshToken } = await createAuthToken({
		collection,
		user: loginUser,
		shouldCreateRefreshToken: Boolean(auth.refreshTokens),
		config,
		req: options.req,
		context,
	});
	const [visible] = stripHiddenFields([loginUser], collection);

	let responseUser: Record<string, unknown> = visible;
	const afterArgs: CollectionAuthHookArgs = {
		collection,
		req: authHookReq(config, collection, context, flexicms, visible),
		context,
		operation: 'login',
		user: visible,
		token,
		exp,
	};
	await runTransformHooks(collection.hooks?.afterLogin, afterArgs, 'user');
	if (afterArgs.user) responseUser = afterArgs.user;

	// La Local API expone siempre el token (backchannel de servidor); la capa
	// HTTP es la que deja de exponerlo con `removeTokenFromResponses` (L23).
	return {
		token,
		user: responseUser,
		exp,
		...(refreshToken !== undefined ? { refreshToken } : {}),
	};
}

/**
 * RT26 — canje de refresh token desde la Local API: mismas reglas que la ruta
 * HTTP (incluida revocación por reuso) pero sin cookies ni hooks `refresh`.
 */
export async function localRedeemRefreshToken(
	flexicms: FlexiCms,
	options: RedeemRefreshTokenOptions,
): Promise<RedeemRefreshTokenResult | null> {
	const { config } = flexicms;
	const collection = resolveAuthCollection(config, options.collection);
	const result = await redeemRefreshToken({
		config,
		collection: collection.slug,
		refreshToken: options.refreshToken,
		context: options.context,
		req: options.req,
	});
	if (!result) return null;
	return {
		collection: result.collection,
		user: result.user,
		token: result.token,
		exp: result.exp,
		refreshToken: result.refreshToken,
	};
}

/** L24 (forgot password) — parity con D7: envía el email y devuelve el token. */
export async function localForgotPassword(
	flexicms: FlexiCms,
	options: ForgotPasswordOptions,
): Promise<ForgotPasswordResult> {
	const { config } = flexicms;
	const collection = resolveAuthCollection(config, options.collection);
	const auth = normalizeAuth(collection.auth);
	const context = createHookContext(options.context);

	const email = typeof options.email === 'string' ? options.email.trim().toLowerCase() : '';
	const rows = await config.db.list(collection.slug, { where: { email }, limit: 1 });
	const user = rows[0];
	let token: string | undefined;
	if (user) {
		token = await signResetToken(collection, user, auth.forgotPassword.expiration, config);
		await sendForgotPasswordEmail({
			config,
			collection,
			req: options.req,
			user,
			token,
		});
	}

	for (const hook of collection.hooks?.afterForgotPassword ?? []) {
		await hook({
			collection,
			req: authHookReq(config, collection, context, flexicms, user ?? options.user),
			context,
			operation: 'forgot-password',
			args: { email },
		});
	}
	return { message: 'Success', token };
}

/** L25 (reset password) — parity con D8: no toca cookies. */
export async function localResetPassword(
	flexicms: FlexiCms,
	options: ResetPasswordOptions,
): Promise<ResetPasswordResult> {
	const { config } = flexicms;
	const collection = resolveAuthCollection(config, options.collection);
	const auth = normalizeAuth(collection.auth);

	const { token, password } = options;
	if (typeof token !== 'string' || typeof password !== 'string' || password === '') {
		throw new APIError('Missing token or password', 400);
	}

	const claims = await verifyResetToken(token, collection.slug, config);
	if (!claims?.id) throw new APIError('Reset password token invalid or expired', 400);

	const row = await config.db.get(collection.slug, claims.id);
	if (!row) throw new APIError('Reset password token invalid or expired', 400);

	const hashed = await hashPassword(password, resolveCollectionPasswordHashing(collection, config));
	await config.db.update(collection.slug, String(claims.id), { password: hashed });

	if (auth.useSessions) await deleteSessionsForUser(config.db, collection.slug, String(claims.id));
	const sid = auth.useSessions
		? await createOrReuseSession(flexicms, collection, row, auth.tokenExpiration)
		: undefined;

	const jwt = await signToken({
		collection,
		user: row,
		tokenExpiration: auth.tokenExpiration,
		sid,
		config,
	});
	const exp = Math.floor(Date.now() / 1000) + auth.tokenExpiration;
	const [visible] = stripHiddenFields([row], collection);
	return { token: jwt, user: visible, exp };
}

/** L26 (unlock) — requiere `options.user` y acceso `unlock` (401/403). */
export async function localUnlock(flexicms: FlexiCms, options: UnlockOptions): Promise<boolean> {
	const { config } = flexicms;
	const collection = resolveAuthCollection(config, options.collection);
	if (!options.user) throw new APIError('Unauthorized', 401);

	const accessReq = buildAccessRequest(collection, options.user, config, options.context, flexicms);
	const resolution = await resolveAccess({ owner: collection, operation: 'unlock', req: accessReq });
	if (resolution !== true) throw forbiddenError();

	const email = typeof options.email === 'string' ? options.email.trim().toLowerCase() : undefined;
	const username = typeof options.username === 'string' ? options.username.trim() : undefined;

	let id: string | undefined;
	if (email) {
		const rows = await config.db.list(collection.slug, { where: { email }, limit: 1 });
		id = rows[0] ? String(rows[0].id) : undefined;
	} else if (username) {
		const rows = await config.db.list(collection.slug, { where: { username }, limit: 1 });
		id = rows[0] ? String(rows[0].id) : undefined;
	}
	if (!id) throw new APIError('User not found', 404);

	await config.db.update(collection.slug, id, { loginAttempts: 0, lockUntil: null });
	return true;
}

/** L27 (verify email) — 404 si `auth.verify` no está habilitado. */
export async function localVerifyEmail(flexicms: FlexiCms, options: VerifyEmailOptions): Promise<boolean> {
	const { config } = flexicms;
	const collection = resolveAuthCollection(config, options.collection);
	const auth = normalizeAuth(collection.auth);
	if (!auth.verify) {
		throw new APIError('Email verification is not enabled for this collection.', 404);
	}

	const token = options.token;
	if (!token) throw new APIError('Email verification token is invalid.', 400);

	const rows = await config.db.list(collection.slug, { where: { _verificationToken: token }, limit: 1 });
	if (!rows[0]) throw new APIError('Email verification token is invalid.', 400);

	await config.db.update(collection.slug, String(rows[0].id), { _verified: true, _verificationToken: null });
	return true;
}

/** L23 (auth) — resuelve el usuario de la request (parity con D6 sin cookies). */
export async function localAuth(flexicms: FlexiCms, options: AuthOptions): Promise<AuthResult> {
	const { config } = flexicms;
	const collection = resolveAuthCollection(config, options.collection);
	const auth = normalizeAuth(collection.auth);

	if (!options.req && !options.headers) throw new APIError('Missing parameters', 400);
	const request =
		options.req ?? new Request('http://flexicms.local', { headers: options.headers });
	const resolution = await resolveRequestUser(request, collection, config, config.db);
	if (resolution.blocked) throw new APIError(resolution.blocked.message, resolution.blocked.status);

	const user = resolution.user;
	const strategy = resolution.strategy ?? 'local-jwt';
	const result: AuthResult = {
		user: null,
		// L23: sin sesión no hay permisos que reflejar.
		permissions: null,
		strategy,
		sid: resolution.sid ?? null,
		...(resolution.responseHeaders ? { responseHeaders: resolution.responseHeaders } : {}),
	};
	if (!user) return result;

	// L23: el Access Operation se calcula siempre (parity con `payload.auth`),
	// reutilizando el mismo `resolveAccess` que el enforcement. El usuario
	// resuelto y la instancia se pasan a las access fns como `req.user`/`req.flexicms`.
	result.permissions = await computePermissions({ config, user, flexicms });

	const [visible] = stripHiddenFields([{ ...user, _strategy: strategy }], collection);
	result.user = visible;

	if (strategy === 'local-jwt') {
		let sid = resolution.sid ?? undefined;
		if (auth.useSessions && !sid) {
			sid = await createOrReuseSession(flexicms, collection, user, auth.tokenExpiration);
		}
		const token = await signToken({
			collection,
			user,
			tokenExpiration: auth.tokenExpiration,
			sid,
			config,
		});
		const exp = Math.floor(Date.now() / 1000) + auth.tokenExpiration;
		if (!auth.removeTokenFromResponses) {
			result.token = token;
			result.exp = exp;
		}
		result.sid = sid ?? null;
	}
	return result;
}