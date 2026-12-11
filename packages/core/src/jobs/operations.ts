import type { Where } from '@flexicms/db';
import type { ConcurrencyConfig, Field } from '../flexi/types';
import type { FlexiCms } from '../local-api/types';
import { notFoundError } from '../local-api/errors';
import { validateFieldsData } from '../validation';
import { evaluateJobsAccess } from './access';
import { resolveTaskConfig } from './registry';
import { JOBS_TABLE } from './table';
import type {
	CancelByIDJobOptions,
	CancelJobOptions,
	JobDoc,
	JobLogEntry,
	QueueJobOptions,
} from './types';

/** Calcula la concurrency key de un target con `concurrency` declarado (workflows/spec R7). */
function computeConcurrencyKey(
	concurrency: ConcurrencyConfig,
	input: Record<string, unknown>,
	queue: string,
): string {
	if (typeof concurrency === 'function') return concurrency({ input });
	return concurrency.key({ input, queue });
}

/** Localiza el task/workflow objetivo del encolado (jobs/spec R2). */
type QueueTarget = {
	inputSchema?: Field[];
	concurrency?: ConcurrencyConfig;
};

/**
 * `flexicms.jobs.queue` (jobs/spec R2): valida el target y su input, persiste
 * el job en `flexicms_jobs` con `processing: false` y devuelve el JobDoc. La
 * validación al encolar reutiliza la misma infra de campos que el CRUD
 * (`validateFieldsData`, decision D3/D4 compartida con tasks/spec).
 */
export async function queueJobOperation(flexicms: FlexiCms, args: QueueJobOptions): Promise<JobDoc> {
	// jobs/spec R4: `jobs.access.queue` solo se evalúa con `overrideAccess: false`
	// (default parity Local API); deniega antes de resolver o persistir nada.
	await evaluateJobsAccess({
		flexicms,
		operation: 'queue',
		req: args.req,
		overrideAccess: args.overrideAccess,
	});

	const jobsConfig = flexicms.config.jobs;
	const hasTask = typeof args.task === 'string' && args.task !== '';
	const hasWorkflow = typeof args.workflow === 'string' && args.workflow !== '';
	if (hasTask === hasWorkflow) {
		throw new Error("jobs.queue: se requiere exactamente una de las claves 'task' o 'workflow'");
	}
	const taskConfig = hasTask ? resolveTaskConfig(flexicms, args.task) : undefined;
	const workflowConfig = hasWorkflow
		? jobsConfig?.workflows?.find((w) => w.slug === args.workflow)
		: undefined;
	if (hasTask && !taskConfig) {
		throw new Error(`jobs.queue: no hay ningún task '${args.task}' definido en jobs.tasks`);
	}
	if (hasWorkflow && !workflowConfig) {
		throw new Error(`jobs.queue: no hay ningún workflow '${args.workflow}' definido en jobs.workflows`);
	}
	const target = (taskConfig ?? workflowConfig) as QueueTarget | undefined;
	const slug = (hasTask ? args.task : args.workflow) as string;

	// D3/D4 (tasks/spec R3): validación del input al encolar con feedback
	// inmediato al caller; el runner revalidará al ejecutar (drift de schema).
	const inputSchema = target?.inputSchema ?? [];
	const input = args.input ?? {};
	const fieldErrors = validateFieldsData(inputSchema, input, { data: input, operation: 'create' });
	if (fieldErrors.length > 0) {
		const details = fieldErrors.map((e) => `${e.field}: ${e.message}`).join('; ');
		throw new Error(`jobs.queue: input inválido para '${slug}' — ${details}`);
	}

	// jobs/spec R3: el `queue` explícito del caller gana; si no, el default
	// declarado por el workflow (workflows/spec R1); si no, `'default'`.
	const queue = args.queue ?? workflowConfig?.queue ?? 'default';
	const enableConcurrency = jobsConfig?.enableConcurrencyControl === true;
	let concurrencyKey: string | null = null;
	if (enableConcurrency && target?.concurrency) {
		concurrencyKey = computeConcurrencyKey(target.concurrency, input, queue);
	}

	// workflows/spec R7: `supersedes` elimina los pending con la misma key
	// (nunca running ni fallidos/completados — se conservan para historial).
	if (concurrencyKey !== null && enableConcurrency) {
		const supersedes = typeof target?.concurrency === 'object' && target.concurrency.supersedes === true;
		if (supersedes) {
			const where: Where = {
				concurrencyKey: { equals: concurrencyKey },
				processing: { equals: false },
			};
			const pending = await flexicms.db.list(JOBS_TABLE, { where });
			for (const row of pending) {
				if (row.completedAt != null || row.hasError === true) continue;
				await flexicms.db.delete(JOBS_TABLE, row.id as string | number);
			}
		}
	}

	const log: JobLogEntry[] = (args.log ?? []).map((entry) => ({
		message: entry.message,
		createdAt: entry.createdAt ?? new Date().toISOString(),
		...(entry.state === undefined ? {} : { state: entry.state }),
	}));

	const doc = await flexicms.db.create(JOBS_TABLE, {
		taskSlug: hasTask ? slug : null,
		workflowSlug: hasWorkflow ? slug : null,
		queue,
		input,
		waitUntil: args.waitUntil ?? null,
		processing: false,
		hasError: false,
		error: null,
		completedAt: null,
		totalTried: 0,
		taskStatus: {},
		log,
		concurrencyKey,
		deletedAt: null,
		cancelledAt: null,
	});
	return doc as unknown as JobDoc;
}

/** Un job es cancelable mientras no esté completado, fallido ni cancelado (jobs/spec R6). */
function isCancelable(job: Record<string, unknown> | null): boolean {
	if (!job) return false;
	return job.completedAt == null && job.hasError !== true && job.cancelledAt == null;
}

/** Marca un job como cancelado: `cancelledAt` + entry de log (jobs/spec R6, F4). */
async function markCancelled(
	flexicms: FlexiCms,
	job: Record<string, unknown>,
	message = 'Job cancelled',
): Promise<JobDoc> {
	const log = Array.isArray(job.log) ? [...(job.log as JobLogEntry[])] : [];
	log.push({ message, createdAt: new Date().toISOString(), state: 'cancelled' });
	const updated = await flexicms.db.update(JOBS_TABLE, job.id as string | number, {
		cancelledAt: new Date(),
		// Un job running cancelado deja de estar en curso: el runner aborta
		// entre tasks; el task actual ya habrá terminado de ejecutar.
		processing: false,
		log,
	});
	return (updated ?? job) as unknown as JobDoc;
}

/**
 * `flexicms.jobs.cancelByID` (jobs/spec R6, F4): cancela un job encolado o en
 * curso. Un job finalizado (completado/fallido/cancelado) no se puede cancelar
 * — se lanza 404 de negocio para distinguirlo de un ID inexistente.
 */
export async function cancelJobByIDOperation(
	flexicms: FlexiCms,
	args: CancelByIDJobOptions,
): Promise<JobDoc> {
	await evaluateJobsAccess({
		flexicms,
		operation: 'cancel',
		req: args.req,
		overrideAccess: args.overrideAccess,
	});

	const job = await flexicms.db.get(JOBS_TABLE, args.id);
	if (!job) throw notFoundError();
	if (!isCancelable(job)) {
		throw notFoundError(`jobs.cancelByID: el job '${String(args.id)}' ya está finalizado y no se puede cancelar`);
	}
	return markCancelled(flexicms, job);
}

/**
 * `flexicms.jobs.cancel` (jobs/spec R6, F4): cancelación en lote con una
 * query `Where` (misma sintaxis que `flexicms.find`). Solo cancela los jobs
 * aún elegibles; los finalizados que casen la query se ignoran.
 */
export async function cancelJobOperation(
	flexicms: FlexiCms,
	args: CancelJobOptions,
): Promise<JobDoc[]> {
	await evaluateJobsAccess({
		flexicms,
		operation: 'cancel',
		req: args.req,
		overrideAccess: args.overrideAccess,
	});

	const candidates = await flexicms.db.list(JOBS_TABLE, { where: args.where });
	const cancelled: JobDoc[] = [];
	for (const job of candidates) {
		if (!isCancelable(job)) continue;
		cancelled.push(await markCancelled(flexicms, job));
	}
	return cancelled;
}
