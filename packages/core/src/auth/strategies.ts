import type { Collection, FlexiCmsConfig } from '../flexi/types';
import type { DatabaseAdapter } from '@flexicms/db';
import { getTokenCookie } from './cookies';
import { resolveUserFromToken } from './jwt';
import { normalizeAuth } from './fields';
import { authenticateApiKeyHeader } from './api-keys';

export type AuthStrategyName = 'local-jwt' | 'api-key' | string;

export interface RequestUserResolution {
	user: Record<string, unknown> | null;
	strategy: AuthStrategyName | null;
	sid?: string | null;
	/** `exp` (segundos Unix) de las claims del JWT cuando la auth fue `local-jwt`. */
	exp?: number | null;
	responseHeaders?: Headers;
	fromCookie: boolean;
	blocked?: { message: string; status: number };
}

function isAllowedOrigin(config: FlexiCmsConfig, origin: string): boolean {
	const allowed = new Set<string>((config.csrf ?? []).map((o) => o.replace(/\/+$/, '')));
	if (config.serverURL) allowed.add(config.serverURL.replace(/\/+$/, ''));
	if (allowed.has(origin.replace(/\/+$/, ''))) return true;
	return false;
}

function sameOrigin(request: Request, origin: string): boolean {
	try {
		const url = new URL(request.url);
		const originUrl = new URL(origin);
		return url.origin === originUrl.origin;
	} catch {
		return false;
	}
}

/**
 * Resuelve el usuario de la request para un request concreto (C5–C7).
 *
 * Estrategias built-in, por orden: cookie `flexicms-token`, cabecera
 * `Authorization: JWT <token>`, con `local-jwt` como strategy; después
 * `Authorization: <slug> API-Key <key>` (`api-key`); y por último las
 * estrategias custom de `auth.strategies` en el orden declarado.
 */
export async function resolveRequestUser(
	request: Request,
	collection: Collection,
	config: FlexiCmsConfig,
	db: DatabaseAdapter,
): Promise<RequestUserResolution> {
	if (!collection.auth) return { user: null, strategy: null, exp: null, fromCookie: false };

	const auth = normalizeAuth(collection.auth);
	const authorization = request.headers.get('authorization');

	const cookieToken = getTokenCookie(request);
	const headerToken = authorization?.startsWith('JWT ') ? authorization.slice(4).trim() : undefined;
	const token = headerToken ?? cookieToken;
	const fromCookie = Boolean(cookieToken && !headerToken);

	let user: Record<string, unknown> | null = null;
	let strategy: AuthStrategyName | null = null;
	let sid: string | null | undefined;
	let exp: number | null = null;

	if (token) {
		const resolved = await resolveUserFromToken(token, collection, config, db);
		if (resolved) {
			// CSRF: autenticación por cookie solo desde orígenes permitidos (C3).
			if (fromCookie) {
				const origin = request.headers.get('origin');
				if (origin && !isAllowedOrigin(config, origin) && !sameOrigin(request, origin)) {
					return {
						user: null,
						strategy: null,
						fromCookie,
						blocked: {
							message: `A request with a 'Cookie' header was received from a different domain than the 'serverURL' option. See your CSRF whitelist for more information.`,
							status: 403,
						},
					};
				}
			}
			user = resolved.user;
			strategy = 'local-jwt';
			sid = resolved.claims.sid ?? null;
			exp = typeof resolved.claims.exp === 'number' ? resolved.claims.exp : null;
		}
	}

	if (!user) {
		const apiKey = await authenticateApiKeyHeader(collection, authorization, db);
		if (apiKey.user) {
			user = apiKey.user;
			strategy = 'api-key';
		}
	}

	if (!user && auth.strategies.length > 0) {
		for (const custom of auth.strategies) {
			const result = await custom.authenticate({
				canSetHeaders: true,
				headers: request.headers,
				flexicms: {
					config,
					collection: collection.slug,
				},
				isGraphQL: false,
			});
			if (result.user) {
				user = { collection: collection.slug, ...result.user };
				strategy = custom.name;
				sid = undefined;
				if (result.responseHeaders) {
					return {
						user,
						strategy,
						sid,
						exp: null,
						responseHeaders: result.responseHeaders,
						fromCookie: false,
					};
				}
				break;
			}
		}
	}

	return { user, strategy, sid, exp, fromCookie };
}