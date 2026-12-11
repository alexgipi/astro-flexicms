import type { CollectionField } from '../flexi/types';
import type { DatabaseAdapter } from '@flexicms/db';

export const JOBS_TABLE = 'flexicms_jobs';

/**
 * Tabla interna de stats del scheduler (schedules/spec R1/R3.1, decisión D5):
 * global interno (fila única, invisible a REST/Admin) con `lastScheduled` por
 * queueable-key. Mismo patrón de naming `flexicms_*` que `flexicms_jobs`.
 */
export const JOBS_STATS_TABLE = 'flexicms_jobs_stats';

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

/**
 * Crea/sincroniza el global interno `flexicms_jobs_stats` (schedules/spec R2,
 * D5): tabla fila-única con `lastScheduled` (JSON: clave estable por queueable
 * → ISO 8601 de su última ocurrencia encolada). Idempotente, igual que
 * `ensureJobsTable`. La fila única se crea perezosamente en el primer
 * `writeLastScheduled` (el id lo genera el adapter: en Postgres la PK es
 * uuid, así que no puede ser un slug fijo como los globals de config).
 */
export async function ensureJobsStatsTable(db: DatabaseAdapter): Promise<void> {
	const fields: CollectionField[] = [{ name: 'lastScheduled', type: 'json' }];
	if (!(await db.tableExists(JOBS_STATS_TABLE))) {
		await db.createTable(JOBS_STATS_TABLE, fields);
	} else {
		await db.ensureColumns(JOBS_STATS_TABLE, fields);
	}
}

/** Lee la fila única de stats; `null` si aún no existe. */
export async function readJobsStats(db: DatabaseAdapter): Promise<Record<string, unknown> | null> {
	const rows = await db.list(JOBS_STATS_TABLE, { limit: 1 });
	return (rows[0] as Record<string, unknown> | undefined) ?? null;
}

/**
 * Persiste `lastScheduled[key] = dateISO` en la fila única de stats
 * (schedules/spec R3.4), preservando las demás claves. Crea la fila si es la
 * primera escritura (id generado por el adapter).
 */
export async function writeLastScheduled(
	db: DatabaseAdapter,
	key: string,
	dateISO: string,
): Promise<void> {
	const row = await readJobsStats(db);
	if (row === null) {
		await db.create(JOBS_STATS_TABLE, { lastScheduled: { [key]: dateISO } });
		return;
	}
	const lastScheduled = {
		...((row.lastScheduled as Record<string, unknown> | undefined) ?? {}),
		[key]: dateISO,
	};
	await db.update(JOBS_STATS_TABLE, row.id as string | number, { lastScheduled });
}
