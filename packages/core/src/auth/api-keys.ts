import { createHash, randomBytes } from 'node:crypto';
import type { Collection } from '../flexi/types';
import { normalizeAuth } from './fields';
import type { DatabaseAdapter } from '@flexicms/db';

/**
 * Desviación del contrato: Payload cifra la API key con el secret; FlexiCMS la
 * hashea e indexa (B5). `apiKey` guarda el hash — nunca se puede recuperar —
 * y `apiKeyIndex` permite la búsqueda por índice.
 */
export function hashApiKey(key: string): string {
	return createHash('sha256').update(key).digest('hex');
}

/** Genera una nueva API key. Devuelve la clave en claro (solo una vez) y sus derivados. */
export function generateApiKey(): { apiKey: string; apiKeyHash: string; apiKeyIndex: string } {
	const apiKey = randomBytes(32).toString('hex');
	return { apiKey, apiKeyHash: hashApiKey(apiKey), apiKeyIndex: hashApiKey(apiKey) };
}

export interface ApiKeyAuthResult {
	user: Record<string, unknown> | null;
	strategy: 'api-key';
}

/** Cabecera `Authorization: <collection-slug> API-Key <key>` (C4). */
export function parseApiKeyHeader(authorization: string | null, slug: string): string | null {
	if (!authorization) return null;
	const parts = authorization.trim().split(/\s+/);
	if (parts.length !== 3) return null;
	const [collection, verb, key] = parts;
	if (collection !== slug || verb !== 'API-Key' || !key || key.length === 0) return null;
	return key;
}

/**
 * Resuelve un usuario por API key: lookup por `apiKeyIndex` y comparación del hash.
 * Se salta sobre colecciones sin `useAPIKey`.
 */
export async function authenticateApiKey(
	collection: Collection,
	key: string,
	db: DatabaseAdapter,
): Promise<Record<string, unknown> | null> {
	if (!normalizeAuth(collection.auth).useAPIKey) return null;
	const hashed = hashApiKey(key);
	const rows = await db.list(collection.slug, {
		where: { apiKeyIndex: hashed, enableAPIKey: true },
		limit: 1,
	});
	const row = rows[0];
	if (!row) return null;
	// Comparación del hash almacenado como verificación extra (B5).
	if (row.apiKey && String(row.apiKey) !== hashed) return null;
	return row;
}

export async function authenticateApiKeyHeader(
	collection: Collection,
	authorization: string | null,
	db: DatabaseAdapter,
): Promise<ApiKeyAuthResult> {
	const key = parseApiKeyHeader(authorization, collection.slug);
	if (!key) return { user: null, strategy: 'api-key' };
	const user = await authenticateApiKey(collection, key, db);
	return { user, strategy: 'api-key' };
}