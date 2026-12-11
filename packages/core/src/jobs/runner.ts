import type { SortKey, Where } from '@flexicms/db';
import {
	JobCancelledError,
	type FlexiCmsConfig,
	type TaskConfig,
	type WorkflowConfig,
} from '../flexi/types';
import type { FlexiCms } from '../local-api/types';
import { notFoundError } from '../local-api/errors';
import { validateFieldsData } from '../validation';
import { buildJobsAccessRequest, evaluateJobsAccess } from './access';
import { allTaskConfigs, resolveTaskConfig } from './registry';
import { JOBS_TABLE } from './table';
import type {
	JobDoc,
	JobLogEntry,
	JobRunResult,
	RunByIDJobOptions,
	RunJobsOptions,
	RunJobsResult,
} from './types';

/**
 * Señal interna: el job fue cancelado desde fuera (`flexicms.jobs.cancel`) y el
 * invoker la lanza entre tasks para abortar el handler sin marcar nada más
 * (jobs/spec R6: el job ya está marcado por la cancelación).
 */
class JobCancelledSignal extends Error {
	constructor() {
		super('Job cancelled');
		this.name = 'JobCancelledSignal';
	}
}

type AnyJobRow = Record<string, unknown>;

/** Sintaxis sort de `flexicms.find` (`'-createdAt'` = LIFO) → `SortKey[]` (queues/spec R1). */
export function parseProcessingOrder(order: string): SortKey[] {
	return order
		.split(',')
		.map((part) => part.trim())
		.filter(Boolean)
		.map((part) =>
			part.startsWith('-')
				? { field: part.slice(1), direction: 'desc' as const }
				: { field: part, direction: 'asc' as const },
		);
}

/**
 * Resuelve el `processingOrder` de una cola (queues/spec R1): string global,
 * `{ default, queues }` por cola o función `({ queue })`. Default FIFO
 * (`createdAt` asc).
 */
export function resolveProcessingOrder(
	jobsConfig: FlexiCmsConfig['jobs'],
	queue: string,
): SortKey[] {
	const order = jobsConfig?.processingOrder;
	let spec: string | undefined;
	if (typeof order === 'string') spec = order;
	else if (typeof order === 'function') spec = order({ queue });
	else if (order && typeof order === 'object') spec = order.queues?.[queue] ?? order.default;
	return parseProcessingOrder(spec ?? 'createdAt');
}

/** `retries` número del config (tasks/spec R4); `undefined` cuando no lo declara. */
function numericRetries(
	retries: number | { shouldRestore?: boolean | ((args: { input: unknown }) => boolean) } | undefined,
): number | undefined {
	return typeof retries === 'number' ? retries : undefined;
}

/**
 * Presupuesto de reintentos de un intento fallido (tasks/spec R4/R5 +
 * workflows/spec R6): el `retries` del task gana; si no declara, hereda el del
 * workflow (un `retries: 0` de workflow anula el del task).
 */
function resolveRetryBudget(taskConfig?: TaskConfig, workflowConfig?: WorkflowConfig): number {
	const taskRetries = numericRetries(taskConfig?.retries);
	if (taskRetries !== undefined) return taskRetries;
	const workflowRetries = numericRetries(workflowConfig?.retries);
	if (workflowRetries !== undefined) return workflowRetries;
	return 0;
}

/**
 * `retries.shouldRestore` (tasks/spec R4): `true` por defecto — un task que ya
 * consta `complete` en `taskStatus` devuelve el output cacheado; `false` o la
 * forma función evaluada con el input deciden si se re-ejecuta.
 */
function resolveShouldRestore(
	config: TaskConfig | WorkflowConfig | undefined,
	input: Record<string, unknown>,
): boolean {
	const retries = config?.retries;
	if (typeof retries === 'object' && retries !== null && retries.shouldRestore !== undefined) {
		if (typeof retries.shouldRestore === 'function') {
			return Boolean(retries.shouldRestore({ input }));
		}
		return retries.shouldRestore;
	}
	return true;
}

function logEntry(message: string, state?: string): JobLogEntry {
	return { message, createdAt: new Date().toISOString(), ...(state === undefined ? {} : { state }) };
}

function appendLog(job: AnyJobRow, message: string, state?: string): JobLogEntry[] {
	const log = Array.isArray(job.log) ? [...(job.log as JobLogEntry[])] : [];
	log.push(logEntry(message, state));
	return log;
}

/** Estructura `taskStatus[slug][taskId]` (workflows/spec R5). */
type TaskStatusNode = {
	input: unknown;
	output: unknown;
	complete: boolean;
	totalTried: number;
};

function taskStatusOf(job: AnyJobRow | null): Record<string, Record<string, TaskStatusNode>> {
	if (!job || typeof job.taskStatus !== 'object' || job.taskStatus === null) return {};
	return { ...(job.taskStatus as Record<string, Record<string, TaskStatusNode>>) };
}

/** `deleteJobOnComplete` (jobs/spec R3): booleano o función `({ job }) => boolean`. */
function shouldDeleteOnComplete(jobsConfig: FlexiCmsConfig['jobs'], job: AnyJobRow): boolean {
	const setting = jobsConfig?.deleteJobOnComplete;
	if (typeof setting === 'function') return Boolean(setting({ job }));
	return setting === true;
}

interface RunContext {
	flexicms: FlexiCms;
	jobsConfig: FlexiCmsConfig['jobs'];
	/** `req` que reciben handlers/onFail/onSuccess (patrón `buildHookRequest`). */
	req: Record<string, unknown>;
}

/**
 * Fábrica de invokers compartida por workflows (workflows/spec R2–R5) y
 * handlers de task standalone (tasks/spec R7, F5): `tasks.<slug>(taskId,
 * { input })` cachea por `(slug, taskId)` en `job.taskStatus` e `inlineTask(
 * taskId, { task })` bajo `inline`; entre sub-tasks se comprueba la
 * cancelación externa del job (jobs/spec R6). Con
 * `jobs.addParentToTaskLog: true` cada resultado de sub-task añade una entry
 * de log con `parentTaskSlug` para observabilidad.
 */
async function createTaskInvokers(
	ctx: RunContext,
	job: AnyJobRow,
	parentSlug: string,
): Promise<{
	tasks: Record<string, (taskId: string, args: { input: Record<string, unknown> }) => Promise<{ output: unknown }>>;
	inlineTask: (taskId: string, args: { task: (args: { req: unknown }) => Promise<{ output: unknown }> | { output: unknown } }) => Promise<{ output: unknown }>;
}> {
	const getFresh = async (): Promise<AnyJobRow> => {
		const current = (await ctx.flexicms.db.get(JOBS_TABLE, job.id as string | number)) ?? job;
		if (current.cancelledAt != null) throw new JobCancelledSignal();
		return current;
	};

	const persistTaskStatus = async (
		status: Record<string, Record<string, TaskStatusNode>>,
		current: AnyJobRow,
		logEntry?: JobLogEntry,
	): Promise<void> => {
		const patch: Record<string, unknown> = { taskStatus: status };
		if (logEntry) patch.log = [...(Array.isArray(current.log) ? (current.log as JobLogEntry[]) : []), logEntry];
		await ctx.flexicms.db.update(JOBS_TABLE, job.id as string | number, patch);
		// workflows/spec R5: `job.taskStatus` accesible dentro del handler — se
		// mantiene viva sobre el mismo objeto que recibió el handler.
		(job as { taskStatus?: unknown }).taskStatus = status;
	};

	// tasks/spec R7: entry de log del sub-task solo con `addParentToTaskLog`.
	const subTaskLog = (message: string, state?: string): JobLogEntry | undefined => {
		if (ctx.jobsConfig?.addParentToTaskLog !== true) return undefined;
		return { message, createdAt: new Date().toISOString(), ...(state === undefined ? {} : { state }), parentTaskSlug: parentSlug };
	};

	const runTaskFn = async (
		slug: string,
		taskConfig: TaskConfig | undefined,
		taskId: string,
		taskInput: Record<string, unknown>,
	): Promise<{ output: unknown }> => {
		if (!taskConfig) {
			throw new Error(`jobs.run: el workflow invoca el task '${slug}' que no existe en jobs.tasks`);
		}
		const current = await getFresh();
		const status = taskStatusOf(current);
		const cached = status[slug]?.[taskId];
		if (cached?.complete === true && resolveShouldRestore(taskConfig, taskInput)) {
			return { output: cached.output };
		}
		const fieldErrors = validateFieldsData(taskConfig.inputSchema ?? [], taskInput, {
			data: taskInput,
			operation: 'create',
		});
		if (fieldErrors.length > 0) {
			const details = fieldErrors.map((e) => `${e.field}: ${e.message}`).join('; ');
			throw new Error(`jobs.run: input inválido para '${slug}' (task '${taskId}') — ${details}`);
		}
		try {
			const result = await taskConfig.handler({
				input: taskInput,
				job: current as unknown as JobDoc,
				req: ctx.req as never,
				// Sub-tasks anidados: el sub-task recibe los mismos invokers
				// del job (tasks/spec R7 permite anidación arbitraria).
				tasks: invokers.tasks,
				inlineTask: invokers.inlineTask,
			} as never);
			// Re-lectura tras el handler: una invocación anidada puede haber
			// persistido más claves de `taskStatus` (sub-tasks de sub-tasks).
			// Sin check de cancelación aquí — el resultado se persiste aunque
			// el job se haya cancelado mientras corría el sub-task (la marca
			// de cancelación gana en el flujo exterior, jobs/spec R6).
			const after = (await ctx.flexicms.db.get(JOBS_TABLE, job.id as string | number)) ?? current;
			const status = taskStatusOf(after);
			status[slug] = status[slug] ?? {};
			status[slug][taskId] = {
				input: taskInput,
				output: result.output,
				complete: true,
				totalTried: (cached?.totalTried ?? 0) + 1,
			};
			await persistTaskStatus(status, after, subTaskLog(`task '${slug}' (${taskId}) completado`, 'succeeded'));
			return { output: result.output };
		} catch (error) {
			if (error instanceof JobCancelledSignal) throw error;
			// El intento fallido también cuenta en `totalTried` (workflows R5) y se
			// persiste `complete: false` — la reanudación lo re-ejecutará.
			const after = (await ctx.flexicms.db.get(JOBS_TABLE, job.id as string | number)) ?? current;
			const status = taskStatusOf(after);
			status[slug] = status[slug] ?? {};
			status[slug][taskId] = {
				input: taskInput,
				output: cached?.output ?? null,
				complete: false,
				totalTried: (cached?.totalTried ?? 0) + 1,
			};
			await persistTaskStatus(status, after, subTaskLog(`task '${slug}' (${taskId}) falló`, 'error'));
			throw error;
		}
	};

	const invokers = {
		// Invokers tipados por slug: un slug no registrado falla el intento con un
		// error descriptivo en vez de un TypeError opaco.
		tasks: {} as Record<string, (taskId: string, args: { input: Record<string, unknown> }) => Promise<{ output: unknown }>>,
		inlineTask: async (
			taskId: string,
			args: { task: (args: { req: unknown }) => Promise<{ output: unknown }> | { output: unknown } },
		): Promise<{ output: unknown }> => {
			const current = await getFresh();
			const status = taskStatusOf(current);
			const cached = status.inline?.[taskId];
			if (cached?.complete === true) {
				// Parity con Payload: los datos inline no se tipan; la restauración
				// por defecto aplica igual que en los tasks registrados.
				return { output: cached.output };
			}
			const result = await args.task({ req: ctx.req });
			status.inline = status.inline ?? {};
			status.inline[taskId] = {
				input: null,
				output: result.output,
				complete: true,
				totalTried: (cached?.totalTried ?? 0) + 1,
			};
			await persistTaskStatus(status, current, subTaskLog(`inline task (${taskId}) completado`, 'succeeded'));
			return { output: result.output };
		},
	};
	for (const taskConfig of allTaskConfigs(ctx.flexicms.config)) {
		invokers.tasks[taskConfig.slug] = (taskId, args) =>
			runTaskFn(taskConfig.slug, taskConfig, taskId, (args?.input ?? {}) as Record<string, unknown>);
	}
	// Proxy con error descriptivo: un slug no registrado falla el intento con
	// un mensaje claro en vez de un TypeError opaco.
	const tasks = new Proxy(invokers.tasks, {
		get(target, slug: string) {
			if (!(slug in target)) {
				throw new Error(`jobs.run: el workflow invoca el task '${slug}' que no existe en jobs.tasks`);
			}
			return target[slug];
		},
	});
	return { tasks, inlineTask: invokers.inlineTask };
}

/** Ejecuta el handler de un task standalone y devuelve su `output`. */
async function executeTaskHandler(
	ctx: RunContext,
	taskConfig: TaskConfig,
	job: AnyJobRow,
): Promise<Record<string, unknown>> {
	const input = (job.input ?? {}) as Record<string, unknown>;
	// tasks/spec R7 (F5): el handler de un task puede ejecutar sub-tasks con
	// los mismos invokers que un workflow — mismo motor, misma reanudación.
	const invokers = await createTaskInvokers(ctx, job, taskConfig.slug);
	const result = await taskConfig.handler({
		input,
		job: job as unknown as JobDoc,
		req: ctx.req as never,
		tasks: invokers.tasks,
		inlineTask: invokers.inlineTask,
	} as never);
	return result.output as Record<string, unknown>;
}

/**
 * Ejecuta un job de workflow con el invoker runtime de `../workflows/`
 * (spec R2–R5): `tasks.<slug>(taskId, { input })` cachea por `(slug, taskId)`
 * en `job.taskStatus`, `inlineTask(taskId, { task })` bajo `inline`, y entre
 * tasks se comprueba la cancelación externa del job (jobs/spec R6).
 */
async function executeWorkflowHandler(
	ctx: RunContext,
	workflowConfig: WorkflowConfig,
	job: AnyJobRow,
): Promise<void> {
	const invokers = await createTaskInvokers(ctx, job, workflowConfig.slug);
	// jobs/spec R6: cancelación externa antes del primer task.
	const current = await ctx.flexicms.db.get(JOBS_TABLE, job.id as string | number);
	if ((current ?? job).cancelledAt != null) throw new JobCancelledSignal();

	await workflowConfig.handler({
		input: (job.input ?? {}) as Record<string, unknown>,
		job: job as unknown as JobDoc,
		tasks: invokers.tasks,
		inlineTask: invokers.inlineTask,
		req: ctx.req as never,
	} as Parameters<WorkflowConfig['handler']>[0]);
}

/** Ejecuta un job ya marcado `processing: true` y persiste el resultado (queues/spec R4). */
async function runMarkedJob(ctx: RunContext, initialJob: AnyJobRow): Promise<JobRunResult> {
	const id = initialJob.id as string | number;
	const jobsConfig = ctx.jobsConfig;
	const taskConfig = resolveTaskConfig(ctx.flexicms, initialJob.taskSlug);
	const workflowConfig = jobsConfig?.workflows?.find((w) => w.slug === initialJob.workflowSlug);

	const failAttempt = async (error: unknown): Promise<JobRunResult> => {
		const message = error instanceof Error ? error.message : String(error);
		const current = (await ctx.flexicms.db.get(JOBS_TABLE, id)) ?? initialJob;
		// tasks/spec R6: `JobCancelledError` cancela sin reintentos ni onFail.
		if (error instanceof JobCancelledError) {
			await ctx.flexicms.db.update(JOBS_TABLE, id, {
				cancelledAt: new Date(),
				processing: false,
				log: appendLog(current, message, 'cancelled'),
			});
			return { id, status: 'cancelled' };
		}
		// tasks/spec R5: fallo de intento — onFail corre, luego reintento o fallo definitivo.
		if (taskConfig?.onFail) {
			try {
				await taskConfig.onFail({
					input: (current.input ?? {}) as Record<string, unknown>,
					job: current,
					req: ctx.req as never,
					error,
				});
			} catch (hookError) {
				const hookMessage = hookError instanceof Error ? hookError.message : String(hookError);
				await ctx.flexicms.db.update(JOBS_TABLE, id, {
					log: appendLog(current, `onFail error: ${hookMessage}`, 'error'),
				});
			}
		}
		const totalTried = Number(current.totalTried ?? 0) + 1;
		const budget = resolveRetryBudget(taskConfig, workflowConfig);
		if (totalTried <= budget) {
			// Quedan reintentos: vuelve a la cola con el contador actualizado.
			await ctx.flexicms.db.update(JOBS_TABLE, id, {
				processing: false,
				totalTried,
				error: message,
				log: appendLog(current, message, 'error'),
			});
			return { id, status: 'failed', error: message };
		}
		await ctx.flexicms.db.update(JOBS_TABLE, id, {
			processing: false,
			hasError: true,
			error: message,
			totalTried,
			log: appendLog(current, message, 'error'),
		});
		return { id, status: 'failed', error: message };
	};

	try {
		if (initialJob.taskSlug != null && !taskConfig) {			throw new Error(`jobs.run: el job referencia el task '${String(initialJob.taskSlug)}' que ya no existe en jobs.tasks`);
		}
		if (initialJob.workflowSlug != null && !workflowConfig) {
			throw new Error(`jobs.run: el job referencia el workflow '${String(initialJob.workflowSlug)}' que ya no existe en jobs.workflows`);
		}

		if (initialJob.taskSlug != null) {
			// D3/D4 (tasks/spec R3): revalidación al ejecutar (drift de schema).
			const input = (initialJob.input ?? {}) as Record<string, unknown>;
			const fieldErrors = validateFieldsData(taskConfig!.inputSchema ?? [], input, {
				data: input,
				operation: 'create',
			});
			if (fieldErrors.length > 0) {
				const details = fieldErrors.map((e) => `${e.field}: ${e.message}`).join('; ');
				throw new Error(`jobs.run: input inválido para '${String(initialJob.taskSlug)}' — ${details}`);
			}
			const output = await executeTaskHandler(ctx, taskConfig!, initialJob);
			// jobs/spec R6: si el job se canceló mientras el task (único) corría,
			// no se marca completado — la cancelación ya está persistida.
			const afterRun = await ctx.flexicms.db.get(JOBS_TABLE, id);
			if (afterRun?.cancelledAt != null) return { id, status: 'skipped' };
			// tasks/spec R5: el output se persiste en `job.taskStatus` (taskId 'main'
			// para jobs standalone de un solo task).
			const slug = taskConfig!.slug;
			const status = taskStatusOf(initialJob);
			status[slug] = status[slug] ?? {};
			status[slug]['main'] = {
				input,
				output,
				complete: true,
				totalTried: Number(initialJob.totalTried ?? 0) + 1,
			};
			const completed = await ctx.flexicms.db.update(JOBS_TABLE, id, {
				completedAt: new Date(),
				processing: false,
				totalTried: Number(initialJob.totalTried ?? 0) + 1,
				taskStatus: status,
			});
			if (taskConfig!.onSuccess) {
				try {
					await taskConfig!.onSuccess({
						input,
						job: completed ?? initialJob,
						req: ctx.req as never,
						output,
					});
				} catch (hookError) {
					const hookMessage = hookError instanceof Error ? hookError.message : String(hookError);
					await ctx.flexicms.db.update(JOBS_TABLE, id, {
						log: appendLog(initialJob, `onSuccess error: ${hookMessage}`, 'error'),
					});
				}
			}
			if (shouldDeleteOnComplete(jobsConfig, completed ?? initialJob)) {
				await ctx.flexicms.db.delete(JOBS_TABLE, id);
			}
			return { id, status: 'succeeded' };
		}

		// Job de workflow: el handler entero corre; los invokers restauran los
		// tasks ya completos desde `taskStatus` (workflows/spec R3).
		await executeWorkflowHandler(ctx, workflowConfig!, initialJob);
		// jobs/spec R6: cancelación externa durante el último task — la marca de
		// cancelación gana sobre el `completedAt`.
		const afterWorkflow = await ctx.flexicms.db.get(JOBS_TABLE, id);
		if (afterWorkflow?.cancelledAt != null) return { id, status: 'skipped' };
		const completed = await ctx.flexicms.db.update(JOBS_TABLE, id, {
			completedAt: new Date(),
			processing: false,
			totalTried: Number(initialJob.totalTried ?? 0) + 1,
		});
		if (shouldDeleteOnComplete(jobsConfig, completed ?? initialJob)) {
			await ctx.flexicms.db.delete(JOBS_TABLE, id);
		}
		return { id, status: 'succeeded' };
	} catch (error) {
		if (error instanceof JobCancelledSignal) {
			// Cancelación externa entre tasks (jobs/spec R6): el job ya está
			// marcado por `flexicms.jobs.cancel`; el task actual terminó.
			return { id, status: 'skipped' };
		}
		return failAttempt(error);
	}
}

/** Ejecuta un job concreto (marcándolo `processing`) sin filtros de cola. */
async function executeJob(ctx: RunContext, job: AnyJobRow): Promise<JobRunResult> {
	const marked = await ctx.flexicms.db.update(JOBS_TABLE, job.id as string | number, {
		processing: true,
	});
	return runMarkedJob(ctx, (marked ?? job));
}

/**
 * `flexicms.jobs.run` (queues/spec R4): recoge un lote de la cola con la
 * query de recogida (`processing: false`, `waitUntil` nulo o pasado,
 * `processingOrder`, `limit`), excluye por `concurrencyKey` cuando
 * `enableConcurrencyControl` está activo y ejecuta los jobs en orden.
 */
export async function runJobsOperation(flexicms: FlexiCms, args: RunJobsOptions): Promise<RunJobsResult> {
	await evaluateJobsAccess({
		flexicms,
		operation: 'run',
		req: args.req,
		overrideAccess: args.overrideAccess,
	});

	const jobsConfig = flexicms.config.jobs;
	const queue = args.allQueues === true ? null : (args.queue ?? 'default');
	const limit = args.limit && args.limit > 0 ? args.limit : 10;
	const now = new Date();

	const pickup: Where = {
		processing: { equals: false },
		hasError: { equals: false },
		completedAt: { equals: null },
		cancelledAt: { equals: null },
		// `waitUntil` futuro no se recoge (jobs/spec R3).
		or: [{ waitUntil: { equals: null } }, { waitUntil: { less_than_equal: now } }],
	};
	if (queue !== null) pickup.queue = { equals: queue };
	const where: Where = args.where ? { and: [pickup, args.where] } : pickup;

	const batch = await flexicms.db.list(JOBS_TABLE, {
		where,
		// Override puntual del caller (queues/spec R1): `args.processingOrder`
		// gana sobre el `jobs.processingOrder` de la config.
		sort: args.processingOrder
			? parseProcessingOrder(args.processingOrder)
			: resolveProcessingOrder(jobsConfig, queue ?? 'default'),
		limit,
	});

	const ctx: RunContext = {
		flexicms,
		jobsConfig,
		req: buildJobsAccessRequest(flexicms, flexicms.config, args.req) as unknown as Record<string, unknown>,
	};

	// workflows/spec R7 (exclusive): keys en curso excluyen pending; dentro del
	// lote solo corre el primero de cada key, el resto queda para el siguiente run.
	const exclusiveKeys = new Set<string>();
	if (jobsConfig?.enableConcurrencyControl === true) {
		const running = await flexicms.db.list(JOBS_TABLE, {
			where: { processing: { equals: true }, completedAt: { equals: null }, cancelledAt: { equals: null } },
		});
		for (const row of running) {
			if (typeof row.concurrencyKey === 'string') exclusiveKeys.add(row.concurrencyKey);
		}
	}

	const results: JobRunResult[] = [];
	const batchKeys = new Set<string>();
	for (const job of batch) {
		if (jobsConfig?.enableConcurrencyControl === true && typeof job.concurrencyKey === 'string') {
			if (exclusiveKeys.has(job.concurrencyKey) || batchKeys.has(job.concurrencyKey)) {
				results.push({ id: job.id as string | number, status: 'skipped' });
				continue;
			}
			batchKeys.add(job.concurrencyKey);
		}
		results.push(await executeJob(ctx, job));
	}
	return { results };
}

/**
 * `flexicms.jobs.runByID` (queues/spec R6): ejecuta un job concreto,
 * independiente de su cola y de `waitUntil`. Jobs ya finalizados/en curso se
 * reportan como `skipped`.
 */
export async function runJobsByIDOperation(flexicms: FlexiCms, args: RunByIDJobOptions): Promise<JobRunResult> {
	await evaluateJobsAccess({
		flexicms,
		operation: 'run',
		req: args.req,
		overrideAccess: args.overrideAccess,
	});

	const job = await flexicms.db.get(JOBS_TABLE, args.id);
	if (!job) throw notFoundError();
	if (job.processing === true || job.completedAt != null || job.hasError === true || job.cancelledAt != null) {
		return { id: args.id, status: 'skipped' };
	}
	const ctx: RunContext = {
		flexicms,
		jobsConfig: flexicms.config.jobs,
		req: buildJobsAccessRequest(flexicms, flexicms.config, args.req) as unknown as Record<string, unknown>,
	};
	return executeJob(ctx, job);
}
