import { isCronParseable } from './cron';
import type { AutoRunConfig } from './types';
import type { FlexiCms } from '../local-api/types';

/**
 * Resultado de un tick de `autoRun` (queues/spec R2/R3). `ran: false` significa
 * que `shouldAutoRun` decidió saltar ese tick.
 */
export interface AutoRunTickResult {
	ran: boolean;
	queue: string;
	/** Schedules encolados en este tick (0 si `disableScheduling`). */
	scheduled: number;
	/** Jobs ejecutados con éxito. */
	executed: number;
	/** Jobs que agotaron los reintentos. */
	failed: number;
}

/**
 * Resuelve las entradas de `jobs.autoRun` (array o función, queues/spec R3).
 * La validación de la config estática vive en `validateJobsConfig`; aquí se
 * revalidan las entradas devueltas por la forma función, que pueden cambiar en
 * caliente. No arranca timers: eso es responsabilidad de la integración (D1).
 */
export async function resolveAutoRunEntries(flexicms: FlexiCms): Promise<AutoRunConfig[]> {
	const setting = flexicms.config.jobs?.autoRun;
	if (setting === undefined) return [];
	const entries = typeof setting === 'function' ? await setting(flexicms) : setting;
	if (!Array.isArray(entries)) {
		throw new Error('jobs.autoRun: la funcion debe devolver un array de configuraciones');
	}
	for (const entry of entries) {
		if (entry === null || typeof entry !== 'object' || typeof entry.cron !== 'string' || !isCronParseable(entry.cron)) {
			throw new Error(`jobs.autoRun: cron invalido '${String(entry?.cron)}' (5 campos, o 6 con segundos)`);
		}
	}
	return entries;
}

/**
 * Un tick de `autoRun`: `shouldAutoRun` → `handleSchedules` de la cola (salvo
 * `disableScheduling`) → `run` de la cola con `limit`. Como el CLI, el worker
 * está en proceso de confianza y no evalúa `jobs.access` (D3): el acceso se
 * comprueba en los endpoints, no aquí.
 */
export async function runAutoRunTick(flexicms: FlexiCms, entry: AutoRunConfig): Promise<AutoRunTickResult> {
	const queue = entry.queue ?? 'default';
	const shouldAutoRun = flexicms.config.jobs?.shouldAutoRun;
	if (shouldAutoRun !== undefined && !(await shouldAutoRun(flexicms))) {
		return { ran: false, queue, scheduled: 0, executed: 0, failed: 0 };
	}

	let scheduled = 0;
	if (entry.disableScheduling !== true) {
		const result = await flexicms.jobs.handleSchedules({ queue, overrideAccess: true });
		scheduled = result.results.filter((r) => r.status === 'scheduled').length;
	}

	const result = await flexicms.jobs.run({
		queue,
		...(entry.limit === undefined ? {} : { limit: entry.limit }),
		overrideAccess: true,
	});
	return {
		ran: true,
		queue,
		scheduled,
		executed: result.results.filter((r) => r.status === 'succeeded').length,
		failed: result.results.filter((r) => r.status === 'failed').length,
	};
}
