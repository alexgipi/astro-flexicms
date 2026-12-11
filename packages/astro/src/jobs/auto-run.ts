import { nextCronOccurrence } from '@flexicms/core/jobs/cron';
import { resolveAutoRunEntries, runAutoRunTick } from '@flexicms/core/jobs/auto-run';
import { getFlexicms } from '@flexicms/core/local-api';
import type { AutoRunConfig } from '@flexicms/core/jobs/types';
import type { FlexiCms } from '@flexicms/core/local-api';

/**
 * Timers de `autoRun` (queues/spec R2, decisión D1): viven en la integración
 * de Astro / entrypoint del servidor, nunca en el core (que se usa también en
 * scripts y tests). El tick puro es `@flexicms/core/jobs/auto-run`.
 */

export interface AutoRunController {
	/** Cancela todos los timers y evita que se reprogramen (teardown/HMR). */
	stop: () => void;
}

export interface AutoRunTimer {
	cancel: () => void;
}

export interface StartAutoRunOptions {
	/** Instancia a usar; default `getFlexicms()`. */
	flexicms?: FlexiCms;
	/** Reloj inyectable (tests). */
	now?: () => Date;
	/** Programación inyectable (tests): recibe ms y el callback del tick. */
	schedule?: (ms: number, run: () => void) => AutoRunTimer;
	/** Logger compatible con `AstroIntegrationLogger` y `console`. */
	logger?: { info?: (message: string) => void; error?: (message: string) => void; warn?: (message: string) => void };
	/** Permite arrancar en un entorno detectado como serverless (solo tests). */
	allowServerless?: boolean;
}

const defaultSchedule = (ms: number, run: () => void): AutoRunTimer => {
	const handle = setTimeout(() => run(), ms);
	return { cancel: () => clearTimeout(handle) };
};

/** Entornos serverless conocidos: `autoRun` no puede arrancar aquí (spec R2). */
export function isServerlessEnvironment(env: NodeJS.ProcessEnv = process.env): boolean {
	return Boolean(
		env.VERCEL || env.NETLIFY || env.CF_PAGES || env.AWS_LAMBDA_FUNCTION_NAME ||
		env.LAMBDA_TASK_ROOT || env.FUNCTIONS_WORKER_RUNTIME,
	);
}

/**
 * Arranca un timer por entrada de `jobs.autoRun` y devuelve un controlador
 * para pararlos. En dev lo llama la integración (`astro:server:setup`); en un
 * servidor Node standalone debe llamarlo el entrypoint del servidor tras
 * crear la instancia de FlexiCMS. En serverless no arranca: se avisa y se
 * devuelve un controlador inerte.
 */
export async function startAutoRun(options: StartAutoRunOptions = {}): Promise<AutoRunController> {
	const warn = options.logger?.warn ?? options.logger?.error;
	if (!options.allowServerless && isServerlessEnvironment()) {
		warn?.('[flexicms] autoRun requiere un servidor persistente; no se arranca en serverless (usa el endpoint /api/flexicms-jobs/run).');
		return { stop: () => {} };
	}

	const flexicms = options.flexicms ?? getFlexicms();
	const entries: AutoRunConfig[] = await resolveAutoRunEntries(flexicms);
	if (entries.length === 0) return { stop: () => {} };

	const schedule = options.schedule ?? defaultSchedule;
	const now = options.now ?? (() => new Date());
	const timers = new Set<AutoRunTimer>();
	let stopped = false;

	const arm = (entry: AutoRunConfig): void => {
		if (stopped) return;
		const next = nextCronOccurrence(entry.cron, now());
		if (next === null) {
			options.logger?.info?.(`[flexicms] autoRun '${entry.cron}' no vuelve a ocurrir; timer no programado.`);
			return;
		}
		const ms = Math.max(0, next.getTime() - now().getTime());
		const timer = schedule(ms, () => {
			timers.delete(timer);
			void (async () => {
				try {
					const result = await runAutoRunTick(flexicms, entry);
					if (result.ran) {
						options.logger?.info?.(
							`[flexicms] autoRun ${result.queue}: scheduled=${result.scheduled} executed=${result.executed} failed=${result.failed}`,
						);
					}
				} catch (error) {
					options.logger?.error?.(`[flexicms] autoRun error: ${error instanceof Error ? error.message : String(error)}`);
				} finally {
					arm(entry);
				}
			})();
		});
		timers.add(timer);
	};

	for (const entry of entries) arm(entry);

	return {
		stop: () => {
			stopped = true;
			for (const timer of timers) timer.cancel();
			timers.clear();
		},
	};
}
