import { randomBytes } from 'node:crypto';
import type { DatabaseAdapter } from '@flexicms/db';

const MAX_ATTEMPTS = 8;

/**
 * Deriva la base de un username desde el local-part de un email:
 * minúsculas, se mantienen `[a-z0-9._-]`, el resto se reemplaza por `.`,
 * se limpian extremos y duplicados. Fallback `user` (U3).
 */
export function usernameBaseFromEmail(email: unknown): string {
	const local = typeof email === 'string' ? email.split('@')[0] ?? '' : '';
	const base = local
		.toLowerCase()
		.replace(/[^a-z0-9._-]+/g, '.')
		.replace(/\.{2,}/g, '.')
		.replace(/^[._-]+|[._-]+$/g, '');
	return base.length > 0 ? base : 'user';
}

const isTaken = async (db: DatabaseAdapter, slug: string, candidate: string): Promise<boolean> =>
	(await db.count(slug, { username: { equals: candidate } })) > 0;

/**
 * Genera un username único: la base si está libre, si no `base-<código>`
 * aleatorio corto (~6 hex) con reintentos acotados (U4).
 */
export async function generateUsername(
	db: DatabaseAdapter,
	slug: string,
	email: unknown,
): Promise<string> {
	const base = usernameBaseFromEmail(email);
	if (!(await isTaken(db, slug, base))) return base;
	for (let i = 0; i < MAX_ATTEMPTS; i++) {
		const candidate = `${base}-${randomBytes(3).toString('hex')}`;
		if (!(await isTaken(db, slug, candidate))) return candidate;
	}
	throw new Error(`No se pudo generar un username único para '${base}'`);
}

/**
 * Backfill de usuarios existentes con `username` NULL/ vacío: les asigna un
 * username derivado de su email (U6).
 */
export async function backfillUsernames(
	db: DatabaseAdapter,
	collection: { slug: string },
): Promise<void> {
	const rows = await db.list(collection.slug, {});
	const pending = rows.filter(
		(row) => typeof row.username !== 'string' || row.username.trim() === '',
	);
	for (const row of pending) {
		const username = await generateUsername(db, collection.slug, row.email);
		await db.update(collection.slug, String(row.id), { username });
	}
}