import type { CollectionField } from '../flexi/types';
import type { DatabaseAdapter } from '@flexicms/db';

export const JOBS_TABLE = 'flexicms_jobs';

/** Campos de la colecci�n interna de jobs (spec jobs R1). */
export function jobTableFields(enableConcurrencyControl: boolean = false): CollectionField[] {
	const fields: CollectionField[] = [
		{ name: 'taskSlug', type: 'text', index: true },
		{ name: 'workflowSlug', type: 'text', index: true },
		{ name: 'queue', type: 'text', index: true },
		{ name: 'input', type: 'json' },
		{ name: 'waitUntil', type: 'date', index: true },
		{ name: 'processing', type: 'checkbox', index: true },
		{ name: 'hasError', type: 'checkbox', index: true },
		{ name: 'error', type: 'textarea' },
		{ name: 'completedAt', type: 'date', index: true },
		{ name: 'totalTried', type: 'number' },
		{ name: 'taskStatus', type: 'json' },
		{ name: 'log', type: 'json' },
		// R1: el campo existe siempre; su índice solo se crea con
		// `enableConcurrencyControl` (workflows/spec R7).
		{ name: 'concurrencyKey', type: 'text', index: enableConcurrencyControl },
		{ name: 'deletedAt', type: 'date', index: true },
		// R6 (F4): marca de cancelación — distingue un job cancelado de un
		// fallo definitivo (`hasError`) y excluye el job de la recogida.
		{ name: 'cancelledAt', type: 'date', index: true },
	];
	return fields;
}

export async function ensureJobsTable(db: DatabaseAdapter, enableConcurrencyControl: boolean = false): Promise<void> {
	const fields = jobTableFields(enableConcurrencyControl);
	if (!(await db.tableExists(JOBS_TABLE))) {
		await db.createTable(JOBS_TABLE, fields);
	} else {
		// `cancelledAt` se añadió en F4: las tablas existentes se sincronizan
		// con `ensureColumns` (idempotente), igual que el push de colecciones.
		await db.ensureColumns(JOBS_TABLE, fields);
	}
	await db.ensureIndexes(JOBS_TABLE, fields);
	// �ndice compuesto para la query de recogida del runner (queue+processing+waitUntil).
	if (typeof db.ensureCompoundIndexes === 'function') {
		await db.ensureCompoundIndexes(JOBS_TABLE, [
			{ fields: ['queue', 'processing', 'waitUntil'] },
		]);
	}
}
