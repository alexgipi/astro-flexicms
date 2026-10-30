import { createHash } from 'node:crypto';
import { SignJWT, jwtVerify, type JWTPayload } from 'jose';
import type { Collection, FlexiCmsConfig } from '../flexi/types';
import { normalizeAuth } from './fields';
import { collectTokenData } from './token-data';
import { getSecret } from './password';
import { findSession } from './sessions';
import type { DatabaseAdapter } from '@flexicms/db';

/** Secret procesado: SHA-256 del secret en hex, primeros 32 chars (compat Payload, C2). */
export function processedSecret(secret: string): string {
	return createHash('sha256').update(secret).digest('hex').slice(0, 32);
}

function keyFor(config: FlexiCmsConfig): Uint8Array {
	return new TextEncoder().encode(processedSecret(getSecret(config)));
}

export interface SignTokenOptions {
	collection: Collection;
	user: Record<string, unknown>;
	tokenExpiration: number;
	sid?: string;
	config: FlexiCmsConfig;
}

export interface TokenClaims extends JWTPayload {
	id?: string;
	email?: string | null;
	collection?: string;
	sid?: string;
}

/** Claims: `id`, `email`, `collection`, `iat`, `exp` + campos `saveToJWT` (+ `sid` con sesiones). */
export async function signToken(options: SignTokenOptions): Promise<string> {
	const auth = normalizeAuth(options.collection.auth);
	const claims: Record<string, unknown> = {
		id: String(options.user.id),
		email: options.user.email ?? null,
		collection: options.collection.slug,
	};
	if (auth.useSessions && options.sid) claims.sid = options.sid;

	collectTokenData(options.collection.fields, options.user, claims);

	return new SignJWT(claims as JWTPayload)
		.setProtectedHeader({ alg: 'HS256' })
		.setIssuedAt()
		.setExpirationTime(Math.floor(Date.now() / 1000) + options.tokenExpiration)
		.sign(keyFor(options.config));
}

export async function verifyToken(token: string, collection: string, config: FlexiCmsConfig): Promise<TokenClaims | null> {
	if (!token) return null;
	try {
		const { payload } = await jwtVerify(token, keyFor(config), { algorithms: ['HS256'] });
		if (payload.collection !== collection) return null;
		return payload as TokenClaims;
	} catch {
		return null;
	}
}

export function tokenExpirationSeconds(collection: Collection): number {
	return normalizeAuth(collection.auth).tokenExpiration;
}

const RESET_TOKEN_TYPE = 'flexicms-reset-password';

/** Token JWT firmado para el flujo forgot/reset-password (F3). `expirationMs` en ms. */
export async function signResetToken(
	collection: Collection,
	user: Record<string, unknown>,
	expirationMs: number,
	config: FlexiCmsConfig,
): Promise<string> {
	return new SignJWT({ id: String(user.id), collection: collection.slug, type: RESET_TOKEN_TYPE } as JWTPayload)
		.setProtectedHeader({ alg: 'HS256' })
		.setIssuedAt()
		.setExpirationTime(new Date(Date.now() + expirationMs))
		.sign(keyFor(config));
}

export async function verifyResetToken(
	token: string,
	collection: string,
	config: FlexiCmsConfig,
): Promise<TokenClaims | null> {
	if (!token) return null;
	try {
		const { payload } = await jwtVerify(token, keyFor(config), { algorithms: ['HS256'] });
		if (payload.collection !== collection) return null;
		if (payload.type !== RESET_TOKEN_TYPE) return null;
		return payload as TokenClaims;
	} catch {
		return null;
	}
}

export interface ResolvedUser {
	user: Record<string, unknown>;
	claims: TokenClaims;
}

/**
 * Tras verificar el token, resuelve el usuario bindeado (poblado con `auth.depth`),
 * validando también la sesión cuando `useSessions` está activo (G1).
 */
export async function resolveUserFromToken(
	token: string,
	collection: Collection,
	config: FlexiCmsConfig,
	db: DatabaseAdapter,
): Promise<ResolvedUser | null> {
	const auth = normalizeAuth(collection.auth);
	const claims = await verifyToken(token, collection.slug, config);
	if (!claims?.id) return null;

	if (auth.useSessions) {
		if (!claims.sid) return null;
		const session = await findSession(db, collection.slug, claims.sid);
		if (!session || String(session.user_id) !== String(claims.id)) return null;
	}

	const row = await db.get(collection.slug, claims.id);
	if (!row) return null;

	if (auth.depth > 0) {
		const { populate } = await import('../populate');
		const [populated] = await populate(collection, [row], auth.depth, {}, db, config);
		return { user: populated ?? row, claims };
	}

	return { user: row, claims };
}