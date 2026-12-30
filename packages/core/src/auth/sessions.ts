import { randomUUID } from 'node:crypto';
import type { CollectionField } from '../flexi/types';
import type { DatabaseAdapter } from '@flexicms/db';

export const SESSIONS_TABLE = 'flexicms_sessions';

/** Tabla interna (no un documento de colección) para `useSessions` (B6; RT5). */
export function sessionTableFields(): CollectionField[] {
	return [
		{ name: 'user_id', type: 'text', index: true },
		{ name: 'collection', type: 'text', index: true },
		{ name: 'sid', type: 'text', unique: true, index: true },
		{ name: 'expiration', type: 'date', index: true },
		{ name: 'refreshCount', type: 'number' },
		{ name: 'refreshedAt', type: 'date' },
	];
}

export interface SessionRecord {
	id: string;
	user_id: string;
	collection: string;
	sid: string;
	expiration: Date;
	/** Número de rotaciones con refresh token; filas sin valor cuentan como 0 (RT5). */
	refreshCount: number;
	/** Última rotación con un refresh token; `null` si nunca se ha canjeado. */
	refreshedAt: Date | null;
	createdAt: Date;
}

export async function ensureSessionsTable(db: DatabaseAdapter): Promise<void> {
	if (!(await db.tableExists(SESSIONS_TABLE))) {
		await db.createTable(SESSIONS_TABLE, sessionTableFields());
	}
	// RT5/RT33: tablas existentes reciben las columnas nuevas de forma idempotente.
	await db.ensureColumns(SESSIONS_TABLE, sessionTableFields());
	await db.ensureIndexes(SESSIONS_TABLE, sessionTableFields());
}

export interface CreateSessionInput {
	userId: string;
	collection: string;
	sid?: string;
	expiration: Date;
}

function normalizeSessionRow(row: Record<string, unknown>): SessionRecord {
	const count = Number(row.refreshCount ?? 0);
	const refreshedAt = row.refreshedAt;
	return {
		...(row as unknown as SessionRecord),
		refreshCount: Number.isFinite(count) ? count : 0,
		refreshedAt:
			refreshedAt instanceof Date
				? refreshedAt
				: refreshedAt
					? new Date(String(refreshedAt))
					: null,
	};
}

export async function createSession(db: DatabaseAdapter, input: CreateSessionInput): Promise<SessionRecord> {
	const row = await db.create(SESSIONS_TABLE, {
		id: randomUUID(),
		user_id: input.userId,
		collection: input.collection,
		sid: input.sid ?? randomUUID(),
		expiration: input.expiration,
		refreshCount: 0,
		refreshedAt: null,
	});
	return normalizeSessionRow(row);
}

export async function findSession(db: DatabaseAdapter, collection: string, sid: string): Promise<SessionRecord | null> {
	const rows = await db.list(SESSIONS_TABLE, {
		where: { collection, sid },
		limit: 1,
	});
	const row = rows[0] as Record<string, unknown> | undefined;
	if (!row) return null;
	if (new Date(row.expiration as string | Date).getTime() <= Date.now()) {
		await db.delete(SESSIONS_TABLE, String(row.id));
		return null;
	}
	return normalizeSessionRow(row);
}

/**
 * Extiende la expiración de una sesión existente. Devuelve `false` si la sesión
 * no existe o no pertenece al usuario indicado (hardening de refresh-token,
 * spec authentication I3): nunca se extiende una sesión revocada/ausente.
 */
export async function extendSession(
	db: DatabaseAdapter,
	collection: string,
	sid: string,
	expiration: Date,
	userId?: string,
): Promise<boolean> {
	const rows = await db.list(SESSIONS_TABLE, {
		where: { collection, sid },
		limit: 1,
	});
	const row = rows[0] as unknown as { id?: unknown; user_id?: unknown } | undefined;
	if (!row?.id) return false;
	if (userId !== undefined && String(row.user_id) !== String(userId)) return false;
	await db.update(SESSIONS_TABLE, String(row.id), { expiration });
	return true;
}

/**
 * Actualiza de forma atómica por fila el estado de rotación de una sesión
 * (RT19): contador absoluto, `refreshedAt` y nueva expiración en una sola
 * escritura. Nunca usa incremento relativo (`refreshCount + 1`).
 */
export async function updateSessionRefresh(
	db: DatabaseAdapter,
	collection: string,
	sid: string,
	update: { refreshCount: number; refreshedAt: Date; expiration: Date },
	userId?: string,
): Promise<boolean> {
	const rows = await db.list(SESSIONS_TABLE, {
		where: { collection, sid },
		limit: 1,
	});
	const row = rows[0] as Record<string, unknown> | undefined;
	if (!row?.id) return false;
	if (userId !== undefined && String(row.user_id) !== String(userId)) return false;
	await db.update(SESSIONS_TABLE, String(row.id), {
		refreshCount: update.refreshCount,
		refreshedAt: update.refreshedAt,
		expiration: update.expiration,
	});
	return true;
}

export async function deleteSession(db: DatabaseAdapter, collection: string, sid: string): Promise<void> {
	const rows = await db.list(SESSIONS_TABLE, {
		where: { collection, sid },
		limit: 1,
	});
	if (rows[0]?.id) {
		await db.delete(SESSIONS_TABLE, String(rows[0].id));
	}
}

/** Elimina todas las sesiones del usuario para la colección (G2). */
export async function deleteSessionsForUser(db: DatabaseAdapter, collection: string, userId: string): Promise<void> {
	const rows = await db.list(SESSIONS_TABLE, { where: { collection, user_id: userId } });
	for (const row of rows) {
		await db.delete(SESSIONS_TABLE, String(row.id));
	}
}