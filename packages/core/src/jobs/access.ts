import type { FlexiCmsConfig, FlexiCmsRequest, HookContext, JobsAccessConfig } from '../flexi/types';
import type { FlexiCms } from '../local-api/types';
import type { OperationRequest } from '../local-api/types';
import { forbiddenError } from '../local-api/errors';

/** Operaciones de jobs con access control (jobs/spec R4). */
export type JobsAccessOperation = 'queue' | 'run' | 'cancel';

/**
 * `req` sintético que reciben las access fns de `jobs.access.*` desde la Local
 * API (jobs/spec R4): mismo patrón que `createLocalReq` de la Local API — se
 * construye a partir del `req` de la operación (HTTP, hook o sintético
 * `{ transactionID }`), exponiendo `user`, `flexicms`, `config` y `context`.
 * Los endpoints REST de `../queues/` pasan su `FlexiCmsRequest` real; este
 * builder garantiza que ambos comparten el shape que consume el access.
 */
export function buildJobsAccessRequest(
	flexicms: FlexiCms,
	config: FlexiCmsConfig,
	req: OperationRequest | undefined,
): FlexiCmsRequest {
	const source = (req ?? {}) as {
		user?: unknown;
		context?: HookContext;
		transactionID?: unknown;
		/**
		 * Headers de la petición HTTP cuando el `req` viene de un endpoint REST
		 * (queues/spec R5): `jobs.access.run` custom los inspecciona para el
		 * patrón serverless `CRON_SECRET` (`Authorization: Bearer <secret>`).
		 */
		headers?: unknown;
	};
	const user = source.user && typeof source.user === 'object'
		? (source.user as Record<string, unknown>)
		: null;
	// El `req` sintético no es una Request HTTP real; el contrato de access
	// solo consume user/flexicms/config/context (parity `createLocalReq`), con
	// `headers` opcional cuando el caller es un endpoint.
	return {
		user,
		flexicms,
		config,
		...(source.context === undefined ? {} : { context: source.context }),
		...(typeof source.transactionID === 'string' ? { transactionID: source.transactionID } : {}),
		...(source.headers === undefined ? {} : { headers: source.headers }),
	} as unknown as FlexiCmsRequest;
}

/**
 * Evalúa `jobs.access.<operation>` (jobs/spec R4): solo corre cuando la
 * operación recibe `overrideAccess: false` (default `true`, parity Local API).
 * Sin access fn declarada, el default exige usuario autenticado (parity con
 * Payload). `false` se traduce a un `forbiddenError` (403).
 */
export async function evaluateJobsAccess(args: {
	flexicms: FlexiCms;
	operation: JobsAccessOperation;
	req?: OperationRequest;
	overrideAccess?: boolean;
}): Promise<void> {
	// Default `overrideAccess: true`: las operaciones de jobs no evalúan
	// access (mismo contrato L5 del resto de la Local API).
	if (args.overrideAccess !== false) return;

	const access: JobsAccessConfig | undefined = args.flexicms.config.jobs?.access;
	const fn = access?.[args.operation];
	const req = buildJobsAccessRequest(args.flexicms, args.flexicms.config, args.req);

	if (fn) {
		const result = await fn({ req });
		if (result !== true) throw forbiddenError();
		return;
	}

	// Default autenticado (jobs/spec R4): parity con Payload — sin access fn,
	// solo usuarios autenticados pueden encolar/ejecutar/cancelar jobs.
	if (!req.user) throw forbiddenError();
}
