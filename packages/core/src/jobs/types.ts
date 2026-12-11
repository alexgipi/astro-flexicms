import type { OperationRequest } from '../local-api/types';

/**
 * Entry de log de un job (jobs/spec R1): `{ message, createdAt, state? }`.
 * `createdAt` en ISO 8601; `flexicms.jobs.queue` la rellena si viene sin ella.
 */
export interface JobLogEntry {
	message: string;
	createdAt?: string;
	state?: string;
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
}

/**
 * Args de `flexicms.jobs.queue` (jobs/spec R2). `overrideAccess` se acepta
 * desde el contrato; su evaluación contra `jobs.access.queue` llega con la
 * Fase 3 de la spec (por defecto las operaciones de jobs no evalúan access,
 * parity Local API).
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
	/** Override puntual del orden de procesamiento (queues/spec R1). */
	processingOrder?: string;
	/** `req` de la operación (HTTP, hook o sintético). */
	req?: OperationRequest;
	/** Default `true` (parity Local API); con `false` evalúa `jobs.access.queue` (F3). */
	overrideAccess?: boolean;
}
