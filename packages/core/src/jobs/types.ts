import type { OperationRequest } from '../local-api/types';
import type { Where } from '@flexicms/db';

/**
 * Entry de log de un job (jobs/spec R1): `{ message, createdAt, state? }`.
 * `createdAt` en ISO 8601; `flexicms.jobs.queue` la rellena si viene sin ella.
 * `parentTaskSlug` (tasks/spec R7): solo con `jobs.addParentToTaskLog: true`
 * — identifica el task/workflow padre de un sub-task para observabilidad.
 */
export interface JobLogEntry {
	message: string;
	createdAt?: string;
	state?: string;
	/** Task/workflow padre de la invocación (con `addParentToTaskLog: true`). */
	parentTaskSlug?: string;
}

/**
 * Documento de la tabla interna `flexicms_jobs` (jobs/spec R1). Las fechas
 * dependen del adapter (Date en memory/Mongo, string ISO en PG): el contrato
 * las declara en ambas representaciones y el consumidor normaliza.
 */
export interface JobDoc {
	id: string | number;
	/** Referencia al task; exactamente uno de `taskSlug`/`workflowSlug`. */
	taskSlug?: string | null;
	/** Referencia al workflow; exactamente uno de `taskSlug`/`workflowSlug`. */
	workflowSlug?: string | null;
	/** Nombre de cola; default `'default'` (jobs/spec R3). */
	queue: string;
	/** El input proporcionado al encolar (jobs/spec R2). */
	input: Record<string, unknown>;
	/** El job no se recoge hasta que pasa esta fecha; null = elegible ya. */
	waitUntil: string | Date | null;
	/** true mientras corre el job. */
	processing: boolean;
	/** true si el job falló definitivamente. */
	hasError: boolean;
	/** Mensaje del último error que falló el job. */
	error?: string | null;
	/** null hasta completar. */
	completedAt: string | Date | null;
	/** Intentos ejecutados (tasks/spec R4/R5). */
	totalTried: number;
	/** Outputs por `(taskSlug, taskId)` (workflows/spec R5). */
	taskStatus: Record<string, unknown>;
	/** Entries de log `{ message, createdAt, state? }`. */
	log: JobLogEntry[];
	/** Solo con `jobs.enableConcurrencyControl` (workflows/spec R7). */
	concurrencyKey?: string | null;
	/** Si `deleteJobOnComplete` o el trash del proyecto lo usan. */
	deletedAt?: string | Date | null;
	/**
	 * Marca de cancelación (jobs/spec R6, F4): la ponen `flexicms.jobs.cancel`/
	 * `cancelByID` y `JobCancelledError`. Distingue la cancelación de un fallo
	 * definitivo (`hasError`) y excluye el job de la recogida del runner.
	 */
	cancelledAt?: string | Date | null;
}

/**
 * Args de `flexicms.jobs.queue` (jobs/spec R2). Con `overrideAccess: false`
 * se evalúa `jobs.access.queue` con el `req` de la operación (patrón
 * `createLocalReq`, jobs/spec R4); por defecto (`true`) no se evalúa access.
 */
export interface QueueJobOptions {
	/** Slug del task en `jobs.tasks`; exactamente uno de `task`/`workflow`. */
	task?: string;
	/** Slug del workflow en `jobs.workflows`; exactamente uno de `task`/`workflow`. */
	workflow?: string;
	/** El input del job; se valida contra el `inputSchema` del target (D3/D4). */
	input: Record<string, unknown>;
	/** El job no se recoge hasta esta fecha (jobs/spec R3). */
	waitUntil?: Date;
	/** Nombre de cola; default `'default'`. */
	queue?: string;
	/** Entries iniciales de log persistidas desde la creación. */
	log?: JobLogEntry[];
	/** `req` de la operación (HTTP, hook o sintético). */
	req?: OperationRequest;
	/** Default `true` (parity Local API); con `false` evalúa `jobs.access.queue`. */
	overrideAccess?: boolean;
}

/**
 * Args de `flexicms.jobs.schedulePublish` (versions/spec V1.7/V4.11): encola
 * el task interno de publish/unpublish con `waitUntil`. Con
 * `overrideAccess: false` se evalúa `jobs.access.queue` con el `req` recibido.
 */
export interface SchedulePublishOptions {
	/** Slug de la colección; exactamente uno de `collection`/`global`. */
	collection?: string;
	/** Slug del global; exactamente uno de `collection`/`global`. */
	global?: string;
	/** ID del documento (obligatorio para colecciones). */
	id?: string;
	/** Estado a aplicar cuando venza el job. */
	status: 'published' | 'draft';
	/** Fecha (o ISO) de publicación/despublicación; debe ser futura. */
	waitUntil: Date | string;
	/** Aplica `_status` a todos los locales (localization/spec R6). */
	allLocales?: boolean;
	/** Nombre de cola; default `'default'`. */
	queue?: string;
	/** `req` de la operación (HTTP, hook o sintético). */
	req?: OperationRequest;
	/** Default `true`; con `false` evalúa `jobs.access.queue`. */
	overrideAccess?: boolean;
}

/**
 * Args de `flexicms.jobs.cancelByID` (jobs/spec R6, F4): cancela un job
 * encolado o en curso por ID. Con `overrideAccess: false` se evalúa
 * `jobs.access.cancel`.
 */
export interface CancelByIDJobOptions {
	/** ID del job a cancelar. */
	id: string | number;
	/** `req` de la operación (HTTP, hook o sintético). */
	req?: OperationRequest;
	/** Default `true` (parity Local API); con `false` evalúa `jobs.access.cancel`. */
	overrideAccess?: boolean;
}

/**
 * Args de `flexicms.jobs.cancel` (jobs/spec R6, F4): cancelación en lote con
 * una query `Where` (misma sintaxis que `flexicms.find`). Solo cancela los
 * jobs aún elegibles (encolados o en curso); los finalizados se ignoran.
 */
export interface CancelJobOptions {
	/** Query `Where` sobre `flexicms_jobs` (misma sintaxis que `flexicms.find`). */
	where: Where;
	/** `req` de la operación (HTTP, hook o sintético). */
	req?: OperationRequest;
	/** Default `true` (parity Local API); con `false` evalúa `jobs.access.cancel`. */
	overrideAccess?: boolean;
}

/**
 * Config de un worker `autoRun` (queues/spec R2): un tick evaluado según
 * `cron` (mismo parser que `../schedules/`) que por defecto encola los
 * schedules vencidos de la cola y ejecuta un lote de jobs.
 */
export interface AutoRunConfig {
	cron: string;
	/** Cola a manejar; default `'default'`. */
	queue?: string;
	/** Jobs por lote; default 10. */
	limit?: number;
	/** `true` salta `handleSchedules` y solo ejecuta jobs. Default `false`. */
	disableScheduling?: boolean;
}

/**
 * Args de `flexicms.jobs.run` (queues/spec R4): ejecuta un lote de jobs de
 * una cola (o de todas con `allQueues`) con la query de recogida del runner.
 */
export interface RunJobsOptions {
	/** Nombre de cola; default `'default'`. Ignorado con `allQueues`. */
	queue?: string;
	/** Jobs por lote; default 10. */
	limit?: number;
	/** Ejecuta jobs de todas las colas (ignora `queue`). */
	allQueues?: boolean;
	/** Filtro `Where` adicional sobre la recogida (misma sintaxis que `find`). */
	where?: Where;
	/**
	 * Override puntual del orden de procesamiento de este lote (queues/spec
	 * R1, parity `RunJobsArgs.processingOrder` de Payload): sintaxis sort de
	 * `flexicms.find` (`'-createdAt'` = LIFO). Gana sobre `jobs.processingOrder`
	 * de la config (string, por-cola o función). No se persiste por job —
	 * solo afecta a la recogida de esta invocación.
	 */
	processingOrder?: string;
	/** `req` de la operación (HTTP, hook o sintético). */
	req?: OperationRequest;
	/** Default `true` (parity Local API); con `false` evalúa `jobs.access.run`. */
	overrideAccess?: boolean;
}

/** Args de `flexicms.jobs.runByID` (queues/spec R6): ejecuta un job concreto. */
export interface RunByIDJobOptions {
	/** ID del job a ejecutar, independiente de su cola. */
	id: string | number;
	/** `req` de la operación (HTTP, hook o sintético). */
	req?: OperationRequest;
	/** Default `true` (parity Local API); con `false` evalúa `jobs.access.run`. */
	overrideAccess?: boolean;
}

/** Resultado por job de una corrida del runner (queues/spec R4). */
export type JobRunStatus = 'succeeded' | 'failed' | 'cancelled' | 'skipped';

export interface JobRunResult {
	id: string | number;
	status: JobRunStatus;
	/** Mensaje del error cuando `status: 'failed'`. */
	error?: string;
}

/** Resultado de `flexicms.jobs.run`/`runByID`. */
export interface RunJobsResult {
	results: JobRunResult[];
}

/**
 * Args de `flexicms.jobs.handleSchedules` (schedules/spec R4): evalúa los
 * schedules vencidos y encola sus jobs. Con `overrideAccess: false` se
 * evalúa `jobs.access.run` (el scheduler comparte access con el runner,
 * decisión D6).
 */
export interface HandleSchedulesOptions {
	/** Solo evalúa los schedules de esta cola; default `'default'`. Ignorado con `allQueues`. */
	queue?: string;
	/** Evalúa los schedules de todas las colas (ignora `queue`). */
	allQueues?: boolean;
	/** `req` de la operación (HTTP, hook o sintético). */
	req?: OperationRequest;
	/** Default `true` (parity Local API); con `false` evalúa `jobs.access.run`. */
	overrideAccess?: boolean;
}

/** Estado por schedule evaluado en una invocación de `handleSchedules`. */
export type ScheduleRunStatus = 'scheduled' | 'skipped';

export interface ScheduleRunResult {
	/** Clave estable del queueable: `${'task'|'workflow'}:${slug}:${index}`. */
	key: string;
	/** Cola del schedule. */
	queue: string;
	status: ScheduleRunStatus;
	/** ID del job encolado cuando `status: 'scheduled'`. */
	jobId?: string | number;
	/** Motivo del salto cuando `status: 'skipped'`. */
	reason?: 'not-due' | 'duplicate' | 'hook';
}

/** Resultado de `flexicms.jobs.handleSchedules`. */
export interface HandleSchedulesResult {
	results: ScheduleRunResult[];
}
