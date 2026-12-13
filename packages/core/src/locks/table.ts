import type { CollectionField } from '../flexi/types';
import type { DatabaseAdapter } from '@flexicms/db';

/** admin/locked-documents/spec R2: colección interna invisible a REST/Admin. */
export const LOCKS_TABLE = 'flexicms_locks';

/**
 * Un lock por documento (colección) o por global. `docId` es `null` en globals
 * y el id de documento (como string) en colecciones; `user` es el id del
 * lockeador, `lockedAt`/`expiresAt` son ISO 8601.
 */
export function lockTableFields(): CollectionField[] {
	return [
		{ name: 'slug', type: 'text', index: true },
		{ name: 'docId', type: 'text', index: true },
		{ name: 'user', type: 'text', index: true },
		{ name: 'lockedAt', type: 'date' },
		{ name: 'expiresAt', type: 'date', index: true },
	];
}

/** Crea/sincroniza la tabla interna de locks y su índice único (R2.1). */
export async function ensureLocksTable(db: DatabaseAdapter): Promise<void> {
	const fields = lockTableFields();
	if (!(await db.tableExists(LOCKS_TABLE))) {
		await db.createTable(LOCKS_TABLE, fields);
	} else {
		await db.ensureColumns(LOCKS_TABLE, fields);
	}
	await db.ensureIndexes(LOCKS_TABLE, fields);
	if (typeof db.ensureCompoundIndexes === 'function') {
		await db.ensureCompoundIndexes(LOCKS_TABLE, [{ fields: ['slug', 'docId'], unique: true }]);
	}
}
