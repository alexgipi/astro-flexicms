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
		{ name: 'concurrencyKey', type: 'text', index: true },
		{ name: 'deletedAt', type: 'date', index: true },
	];
	if (!enableConcurrencyControl) {
		// El campo se mantiene en el schema siempre (R1); el �ndice condicional
		// se aplica v�a ensureIndexes del adapter cuando el flag est� activo.
	}
	return fields;
}

export async function ensureJobsTable(db: DatabaseAdapter, enableConcurrencyControl: boolean = false): Promise<void> {
	const fields = jobTableFields(enableConcurrencyControl);
	if (!(await db.tableExists(JOBS_TABLE))) {
		await db.createTable(JOBS_TABLE, fields);
	}
	await db.ensureIndexes(JOBS_TABLE, fields);
	// �ndice compuesto para la query de recogida del runner (queue+processing+waitUntil).
	if (typeof db.ensureCompoundIndexes === 'function') {
		await db.ensureCompoundIndexes(JOBS_TABLE, [
			{ fields: ['queue', 'processing', 'waitUntil'] },
		]);
	}
}
