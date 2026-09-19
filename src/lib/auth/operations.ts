import { randomUUID } from 'node:crypto';
import type { APIContext } from 'astro';
import flexicmsConfig from '../../../flexicms.config';
import type { Collection } from '../flexi/types';
import { getDb } from '../collections';
import { normalizeAuth, stripHiddenFields } from './fields';
import {
	computeLockUntil,
	hashPassword,
	isLocked,
	verifyPassword,
} from './password';
import { signResetToken, signToken, verifyResetToken } from './jwt';
import { setTokenCookie, clearTokenCookie } from './cookies';
import { createSession, deleteSession, deleteSessionsForUser, extendSession } from './sessions';
import { sendForgotPasswordEmail } from './email';
import { buildAccessRequest, resolveAccess } from '../access';
import { forbiddenResponse, jsonError } from '../api/errors';
import type { DatabaseAdapter } from '../db/types';

const json = (data: unknown, status = 200): Response =>
	new Response(JSON.stringify(data), {
		status,
		headers: { 'Content-Type': 'application/json' },
	});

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

/** D1 — POST /api/{col}/login */
export async function loginOperation(ctx: APIContext, collection: Collection): Promise<Response> {
	const db: DatabaseAdapter = getDb();
	const auth = normalizeAuth(collection.auth);
	if (auth.disableLocalStrategy) {
		return jsonError('Local authentication is disabled for this collection.', 401);
	}

	const body = (await readBody(ctx.request)) ?? {};
	const { email, password } = body as { email?: unknown; password?: unknown };
	const username = (body as { username?: unknown }).username;

	let user: Record<string, unknown> | null = null;
	if (auth.loginWithUsername.enabled) {
		const uname = typeof username === 'string' ? username.trim() : '';
		const em = typeof email === 'string' ? email.trim().toLowerCase() : '';
		if (uname) {
			const rows = await db.list(collection.slug, { where: { username: uname }, limit: 1 });
			user = rows[0] ?? null;
		} else if (em && auth.loginWithUsername.allowEmailLogin) {
			const rows = await db.list(collection.slug, { where: { email: em }, limit: 1 });
			user = rows[0] ?? null;
		}
	} else {
		const em = typeof email === 'string' ? email.trim().toLowerCase() : '';
		if (!em) return jsonError('Invalid Credentials', 401);
		const rows = await db.list(collection.slug, { where: { email: em }, limit: 1 });
		user = rows[0] ?? null;
	}

	if (!user) return jsonError('Invalid Credentials', 401);

	if (isLocked(user.lockUntil)) {
		return jsonError('Account locked. Too many login attempts.', 423);
	}
	if (auth.verify && !user._verified) {
		return jsonError('Email not verified.', 403);
	}

	const match = await verifyPassword(typeof password === 'string' ? password : '', user.password as string | null);
	if (!match) {
		const attempts = Number(user.loginAttempts ?? 0) + 1;
		const lock = computeLockUntil(auth.maxLoginAttempts, auth.lockTime, attempts);
		await db.update(collection.slug, String(user.id), {
			loginAttempts: attempts,
			lockUntil: lock ? new Date(lock) : null,
		});
		if (lock) return jsonError('Account locked. Too many login attempts.', 423);
		return jsonError('Invalid Credentials', 401);
	}

	await db.update(collection.slug, String(user.id), { loginAttempts: 0, lockUntil: null });

	const sid = auth.useSessions
		? await createOrReuseSession(db, collection, user, auth.tokenExpiration)
		: undefined;
	const token = await signToken({
		collection,
		user,
		tokenExpiration: auth.tokenExpiration,
		sid,
		config: flexicmsConfig,
	});
	const exp = Math.floor(Date.now() / 1000) + auth.tokenExpiration;

	const [visible] = stripHiddenFields([user], collection);
	const data: Record<string, unknown> = { message: 'Auth Passed', user: visible };
	if (!auth.removeTokenFromResponses) {
		data.token = token;
		data.exp = exp;
	}
	const res = json(data, 200);
	setTokenCookie(res.headers, token, { maxAge: auth.tokenExpiration, ...auth.cookies });
	return res;
}

/** D2 — POST /api/{col}/logout */
export async function logoutOperation(ctx: APIContext, collection: Collection): Promise<Response> {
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
	return res;
}

/** D3 — POST /api/{col}/unlock */
export async function unlockOperation(ctx: APIContext, collection: Collection): Promise<Response> {
	const db: DatabaseAdapter = getDb();
	if (!ctx.locals.user) return jsonError('Unauthorized', 401);

	const accessReq = buildAccessRequest(collection, ctx.locals.user, flexicmsConfig);
	const resolution = await resolveAccess({ owner: collection, operation: 'unlock', req: accessReq });
	if (resolution !== true) return forbiddenResponse();

	const body = (await readBody(ctx.request)) ?? {};
	const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : undefined;
	const username = typeof body.username === 'string' ? body.username.trim() : undefined;

	let id: string | undefined;
	if (email) {
		const rows = await db.list(collection.slug, { where: { email }, limit: 1 });
		id = rows[0] ? String(rows[0].id) : undefined;
	} else if (username) {
		const rows = await db.list(collection.slug, { where: { username }, limit: 1 });
		id = rows[0] ? String(rows[0].id) : undefined;
	}
	if (!id) return jsonError('User not found', 404);

	await db.update(collection.slug, id, { loginAttempts: 0, lockUntil: null });
	return json({ message: 'Success' });
}

/** D4 — POST /api/{col}/refresh-token */
export async function refreshOperation(ctx: APIContext, collection: Collection): Promise<Response> {
	const db: DatabaseAdapter = getDb();
	const auth = normalizeAuth(collection.auth);
	const user = ctx.locals.user;
	if (!user || ctx.locals.strategy !== 'local-jwt') {
		return jsonError('Token refresh failed', 401);
	}

	let sid = ctx.locals.sid ?? undefined;
	if (auth.useSessions) {
		if (sid) {
			await extendSession(db, collection.slug, sid, new Date(Date.now() + auth.tokenExpiration * 1000));
		} else {
			sid = await createOrReuseSession(db, collection, user, auth.tokenExpiration);
		}
	}

	const token = await signToken({
		collection,
		user,
		tokenExpiration: auth.tokenExpiration,
		sid,
		config: flexicmsConfig,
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
	return res;
}

/** D5 — POST /api/{col}/verify/[token] */
export async function verifyOperation(ctx: APIContext, collection: Collection): Promise<Response> {
	const db: DatabaseAdapter = getDb();
	const auth = normalizeAuth(collection.auth);
	if (!auth.verify) {
		return jsonError('Email verification is not enabled for this collection.', 404);
	}

	const token = ctx.params.token;
	if (!token) return jsonError('Email verification token is invalid.', 400);

	const rows = await db.list(collection.slug, { where: { _verificationToken: token }, limit: 1 });
	if (!rows[0]) return jsonError('Email verification token is invalid.', 400);

	await db.update(collection.slug, String(rows[0].id), { _verified: true, _verificationToken: null });
	return json({ message: 'Email verified successfully.' }, 200);
}

/** D6 — GET /api/{col}/me */
export async function meOperation(ctx: APIContext, collection: Collection): Promise<Response> {
	const db: DatabaseAdapter = getDb();
	const auth = normalizeAuth(collection.auth);
	const user = ctx.locals.user;
	const strategy = ctx.locals.strategy ?? 'local-jwt';
	if (!user) return json({ user: null });

	const [visible] = stripHiddenFields([{ ...user, _strategy: strategy }], collection);
	const data: Record<string, unknown> = { user: visible, collection: collection.slug };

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
			config: flexicmsConfig,
		});
		const exp = Math.floor(Date.now() / 1000) + auth.tokenExpiration;
		if (!auth.removeTokenFromResponses) {
			data.token = token;
			data.exp = exp;
		}
		const res = json(data, 200);
		setTokenCookie(res.headers, token, { maxAge: auth.tokenExpiration, ...auth.cookies });
		return res;
	}

	return json(data, 200);
}

/** D7 — POST /api/{col}/forgot-password */
export async function forgotPasswordOperation(ctx: APIContext, collection: Collection): Promise<Response> {
	const db: DatabaseAdapter = getDb();
	const auth = normalizeAuth(collection.auth);
	const body = (await readBody(ctx.request)) ?? {};
	const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';

	const rows = await db.list(collection.slug, { where: { email }, limit: 1 });
	const user = rows[0];
	if (user) {
		const token = await signResetToken(collection, user, auth.forgotPassword.expiration, flexicmsConfig);
		await sendForgotPasswordEmail({
			config: flexicmsConfig,
			collection,
			req: ctx.request,
			user,
			token,
		});
	}
	return json({ message: 'Success' });
}

/** D8 — POST /api/{col}/reset-password */
export async function resetPasswordOperation(ctx: APIContext, collection: Collection): Promise<Response> {
	const db: DatabaseAdapter = getDb();
	const auth = normalizeAuth(collection.auth);
	const body = (await readBody(ctx.request)) ?? {};
	const { token, password } = body as { token?: unknown; password?: unknown };

	if (typeof token !== 'string' || typeof password !== 'string' || password === '') {
		return jsonError('Missing token or password', 400);
	}

	const claims = await verifyResetToken(token, collection.slug, flexicmsConfig);
	if (!claims?.id) return jsonError('Reset password token invalid or expired', 400);

	const row = await db.get(collection.slug, claims.id);
	if (!row) return jsonError('Reset password token invalid or expired', 400);

	const hashed = await hashPassword(password);
	await db.update(collection.slug, String(claims.id), { password: hashed });

	if (auth.useSessions) {
		await deleteSessionsForUser(db, collection.slug, String(claims.id));
	}
	const sid = auth.useSessions ? await createOrReuseSession(db, collection, row, auth.tokenExpiration) : undefined;

	const jwt = await signToken({
		collection,
		user: row,
		tokenExpiration: auth.tokenExpiration,
		sid,
		config: flexicmsConfig,
	});
	const exp = Math.floor(Date.now() / 1000) + auth.tokenExpiration;
	const [visible] = stripHiddenFields([row], collection);

	const data: Record<string, unknown> = {
		message: 'Password reset successfully.',
		token: jwt,
		user: visible,
		exp,
	};
	if (auth.removeTokenFromResponses) {
		delete data.token;
		delete data.exp;
	}
	const res = json(data, 200);
	setTokenCookie(res.headers, jwt, { maxAge: auth.tokenExpiration, ...auth.cookies });
	return res;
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