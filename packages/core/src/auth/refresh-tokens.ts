import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

import type { Collection, FlexiCmsConfig, HookContext } from '../flexi/types';
import { getFlexicmsConfig } from '../collections';
import {
	DEFAULT_REFRESH_TOKEN_EXPIRATION,
	normalizeAuth,
	stripHiddenFields,
	getRefreshTokenExpiration,
} from './fields';

export { DEFAULT_REFRESH_TOKEN_EXPIRATION, getRefreshTokenExpiration };
import { signToken } from './jwt';
import { getSecret } from './password';
import {
	createSession,
	deleteSession,
	findSession,
	updateSessionRefresh,
	type SessionRecord,
} from './sessions';

export const REFRESH_TOKEN_PREFIX = 'v1:';
export const REFRESH_TOKEN_GRACE_MS = 30 * 1000;
const REFRESH_TOKEN_KEY_DOMAIN = 'flexicms-refresh-token';

export interface RefreshTokenPayload {
	collection: string;
	sid: string;
	userID: string;
	refreshCount: number;
}

function deriveKey(config: FlexiCmsConfig): Buffer | null {
	const secret = getSecret(config);
	if (!secret) return null;
	return createHash('sha256')
		.update(`${REFRESH_TOKEN_KEY_DOMAIN}\0${secret}`)
		.digest();
}

/**
 * Cifra el contenido de un refresh token (RT6): AES-256-GCM con IV aleatorio y
 * prefijo `v1:`. La clave se deriva del `secret` vigente de la config.
 */
export function encryptRefreshToken(payload: RefreshTokenPayload, config: FlexiCmsConfig): string {
	const key = deriveKey(config);
	if (!key) throw new Error('Missing secret to create refresh tokens');
	const iv = randomBytes(12);
	const cipher = createCipheriv('aes-256-gcm', key, iv);
	const ciphertext = Buffer.concat([
		cipher.update(JSON.stringify(payload), 'utf8'),
		cipher.final(),
	]);
	const tag = cipher.getAuthTag();
	return `${REFRESH_TOKEN_PREFIX}${iv.toString('base64url')}.${tag.toString('base64url')}.${ciphertext.toString('base64url')}`;
}

/**
 * Descifra y valida un refresh token (RT6). Cualquier fallo (prefijo, base64,
 * autenticación GCM, JSON o forma) devuelve `null`; nunca lanza.
 */
export function decryptRefreshToken(
	token: string,
	config: FlexiCmsConfig,
): RefreshTokenPayload | null {
	try {
		if (typeof token !== 'string' || !token.startsWith(REFRESH_TOKEN_PREFIX)) return null;
		const key = deriveKey(config);
		if (!key) return null;
		const body = token.slice(REFRESH_TOKEN_PREFIX.length);
		const parts = body.split('.');
		if (parts.length !== 3) return null;
		const [ivPart, tagPart, ciphertextPart] = parts;
		if (!ivPart || !tagPart || !ciphertextPart) return null;
		const iv = Buffer.from(ivPart, 'base64url');
		const tag = Buffer.from(tagPart, 'base64url');
		const ciphertext = Buffer.from(ciphertextPart, 'base64url');
		if (iv.length !== 12 || tag.length !== 16) return null;
		const decipher = createDecipheriv('aes-256-gcm', key, iv);
		decipher.setAuthTag(tag);
		const plaintext = Buffer.concat([
			decipher.update(ciphertext),
			decipher.final(),
		]).toString('utf8');
		const parsed = JSON.parse(plaintext) as unknown;
		if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
		const data = parsed as Record<string, unknown>;
		if (
			typeof data.collection !== 'string' ||
			data.collection.length === 0 ||
			typeof data.sid !== 'string' ||
			data.sid.length === 0 ||
			typeof data.userID !== 'string' ||
			data.userID.length === 0 ||
			typeof data.refreshCount !== 'number' ||
			!Number.isInteger(data.refreshCount) ||
			data.refreshCount < 0
		) {
			return null;
		}
		return {
			collection: data.collection,
			sid: data.sid,
			userID: data.userID,
			refreshCount: data.refreshCount,
		};
	} catch {
		return null;
	}
}

export interface CreateRefreshTokenArgs {
	collection: string;
	session: Pick<SessionRecord, 'sid'> & { refreshCount?: number | null };
	userID: string;
	config: FlexiCmsConfig;
	/** Override explícito del contador (p. ej. token vigente tras gracia). */
	refreshCount?: number;
}

/** Crea un refresh token para una sesión y contador concretos (RT6–RT7). */
export function createRefreshToken(args: CreateRefreshTokenArgs): string {
	const refreshCount =
		args.refreshCount !== undefined
			? args.refreshCount
			: Number(args.session.refreshCount ?? 0);
	return encryptRefreshToken(
		{
			collection: args.collection,
			sid: args.session.sid,
			userID: args.userID,
			refreshCount,
		},
		args.config,
	);
}

function resolveConfig(options: {
	config?: FlexiCmsConfig;
	req?: unknown;
	context?: HookContext;
}): FlexiCmsConfig {
	if (options.config) return options.config;
	const req = options.req as
		| { flexicms?: { config?: FlexiCmsConfig } }
		| undefined;
	const fromReq = req?.flexicms?.config;
	if (fromReq) return fromReq;
	return getFlexicmsConfig();
}

function resolveAuthCollection(
	config: FlexiCmsConfig,
	collection: string | Collection | undefined,
): Collection | null {
	if (!collection) return null;
	const resolved =
		typeof collection === 'string'
			? config.collections.find((c) => c.slug === collection)
			: collection;
	if (!resolved?.auth) return null;
	return resolved;
}

export interface CreateAuthTokenOptions {
	collection: string | Collection;
	user: Record<string, unknown>;
	email?: string;
	shouldCreateRefreshToken?: boolean;
	config?: FlexiCmsConfig;
	req?: unknown;
	context?: HookContext;
}

export interface CreateAuthTokenResult {
	token: string;
	exp: number;
	sid?: string;
	refreshToken?: string;
}

/**
 * Crea la sesión (si `useSessions`), firma el JWT y, con
 * `shouldCreateRefreshToken`, emite un refresh token (RT27–RT28). Uso interno
 * de `localLogin` y export público para plugins.
 */
export async function createAuthToken(
	options: CreateAuthTokenOptions,
): Promise<CreateAuthTokenResult> {
	const config = resolveConfig(options);
	const collection = resolveAuthCollection(config, options.collection);
	if (!collection) {
		throw new Error(
			`createAuthToken: unknown or non-auth collection '${typeof options.collection === 'string' ? options.collection : options.collection.slug}'`,
		);
	}
	const auth = normalizeAuth(collection.auth);
	const shouldCreateRefreshToken =
		options.shouldCreateRefreshToken === true && auth.useSessions;

	const tokenUser =
		options.email !== undefined && options.user.email === undefined
			? { ...options.user, email: options.email }
			: options.user;

	let sid: string | undefined;
	let refreshToken: string | undefined;
	if (auth.useSessions) {
		const sessionExpirationSeconds =
			auth.refreshTokens || shouldCreateRefreshToken
				? getRefreshTokenExpiration(auth)
				: auth.tokenExpiration;
		const session = await createSession(config.db, {
			userId: String(options.user.id),
			collection: collection.slug,
			expiration: new Date(Date.now() + sessionExpirationSeconds * 1000),
		});
		sid = session.sid;
		if (shouldCreateRefreshToken) {
			refreshToken = createRefreshToken({
				collection: collection.slug,
				session,
				userID: String(options.user.id),
				config,
			});
		}
	}

	const token = await signToken({
		collection,
		user: tokenUser,
		tokenExpiration: auth.tokenExpiration,
		sid,
		config,
	});
	const exp = Math.floor(Date.now() / 1000) + auth.tokenExpiration;
	return {
		token,
		exp,
		...(sid !== undefined ? { sid } : {}),
		...(refreshToken !== undefined ? { refreshToken } : {}),
	};
}

export interface RedeemRefreshTokenOptions {
	/** Slug o definición de la colección; si se omite se usa la del token. */
	collection?: string | Collection;
	refreshToken: string;
	config?: FlexiCmsConfig;
	req?: unknown;
	context?: HookContext;
}

export interface RedeemRefreshTokenResult {
	collection: string;
	user: Record<string, unknown>;
	token: string;
	exp: number;
	refreshToken: string;
}

/**
 * Valida y rota un refresh token (RT18–RT19, RT21, RT26–RT28) sin cookies ni
 * hooks. Devuelve `null` para cualquier token inválido o reuso (que revoca la
 * sesión); los errores de configuración/colección se propagan.
 */
export async function redeemRefreshToken(
	options: RedeemRefreshTokenOptions,
): Promise<RedeemRefreshTokenResult | null> {
	const config = resolveConfig(options);
	const payload = decryptRefreshToken(options.refreshToken, config);
	if (!payload) return null;

	let collection: Collection | undefined | null;
	if (options.collection !== undefined) {
		const requested =
			typeof options.collection === 'string'
				? config.collections.find((c) => c.slug === options.collection)
				: options.collection;
		if (!requested?.auth) {
			// Errores de configuración/colección: lanzar como en la Local API.
			throw new Error(
				`redeemRefreshToken: unknown or non-auth collection '${typeof options.collection === 'string' ? options.collection : options.collection.slug}'`,
			);
		}
		collection = requested;
	} else {
		collection = config.collections.find((c) => c.slug === payload.collection);
		if (!collection?.auth) return null;
	}

	if (payload.collection !== collection.slug) return null;
	const auth = normalizeAuth(collection.auth);
	if (!auth.useSessions) return null;

	const db = config.db;
	const session = await findSession(db, collection.slug, payload.sid);
	if (!session) return null;
	if (String(session.user_id) !== payload.userID) return null;

	const user = await db.get(collection.slug, payload.userID);
	if (!user) return null;
	if (user.deletedAt) return null;
	if (auth.verify && !user._verified) return null;

	const now = Date.now();
	const currentCount = Number(session.refreshCount ?? 0) || 0;
	const previousCount = payload.refreshCount;
	let nextCount: number;

	if (previousCount === currentCount) {
		nextCount = currentCount + 1;
		const expirationSeconds = getRefreshTokenExpiration(auth);
		const updated = await updateSessionRefresh(
			db,
			collection.slug,
			payload.sid,
			{
				refreshCount: nextCount,
				refreshedAt: new Date(now),
				expiration: new Date(now + expirationSeconds * 1000),
			},
			payload.userID,
		);
		if (!updated) return null;
	} else if (previousCount === currentCount - 1) {
		const refreshedAtMs = session.refreshedAt
			? new Date(session.refreshedAt as unknown as string | Date).getTime()
			: Number.NaN;
		const withinGrace =
			Number.isFinite(refreshedAtMs) &&
			now - refreshedAtMs < REFRESH_TOKEN_GRACE_MS;
		if (!withinGrace) {
			// Reuso fuera de gracia: revocar sesión y rechazar (RT19).
			await deleteSession(db, collection.slug, payload.sid);
			return null;
		}
		// Refresco concurrente/duplicado dentro de 30 s: no avanzar ni extender.
		nextCount = currentCount;
	} else {
		// Cualquier otro contador es reuso: revocar sesión y rechazar.
		await deleteSession(db, collection.slug, payload.sid);
		return null;
	}

	const nextRefreshToken = createRefreshToken({
		collection: collection.slug,
		session: { sid: payload.sid, refreshCount: session.refreshCount },
		userID: payload.userID,
		config,
		refreshCount: nextCount,
	});
	const token = await signToken({
		collection,
		user,
		tokenExpiration: auth.tokenExpiration,
		sid: payload.sid,
		config,
	});
	const exp = Math.floor(Date.now() / 1000) + auth.tokenExpiration;
	const [visible] = stripHiddenFields([user], collection);
	return {
		collection: collection.slug,
		user: visible,
		token,
		exp,
		refreshToken: nextRefreshToken,
	};
}
