import { errorBody, APIError, type ApiErrorBody } from './errors';
import { dbErrorInfo } from '@flexicms/db/errors';
import type {
	AfterErrorHookArgs,
	Collection,
	FlexiCmsConfig,
	FlexiCmsRef,
	Global,
	HookContext,
	HookRequest,
} from '../flexi/types';
import { createHookContext, buildHookRequest } from '../hooks/context';

/** Args para formatear un error REST (spec hooks/overview, R7). */
export interface RestErrorArgs {
	error: unknown;
	config: FlexiCmsConfig;
	collection?: Collection;
	global?: Global;
	user?: Record<string, unknown> | null;
	/** Contexto de la operación que falló; se reutiliza para `afterError`. */
	context?: HookContext;
	/** Instancia de la Local API expuesta como `req.flexicms` a los hooks `afterError`. */
	flexicms?: FlexiCmsRef;
}

/** Valor que puede devolver un hook `afterError` para transformar resultado/status. */
export interface AfterErrorResultTransform {
	response?: unknown;
	result?: unknown;
	status?: number;
}

function isTransform(value: unknown): value is AfterErrorResultTransform {
	return Boolean(value && typeof value === 'object');
}

/** Error normalizado a `Error` siempre que sea posible. */
function toError(error: unknown): Error {
	return error instanceof Error ? error : new Error(String(error));
}

/**
 * Status HTTP del error: APIError → su status; APIError/ValidationError con
 * `status` numérico cruzando grafos de Vite SSR (donde `instanceof` falla entre
 * la config con hooks y la capa REST) → su status; violación de BD → su status;
 * resto 500.
 */
function statusFromError(error: unknown): number {
	if (error instanceof APIError) return error.status;
	const typedStatus = (error as { status?: unknown } | null)?.status;
	if (error instanceof Error && typeof typedStatus === 'number' && Number.isInteger(typedStatus)) {
		return typedStatus;
	}
	const info = dbErrorInfo(error);
	if (info) return info.status;
	return 500;
}

/**
 * Ejecuta un array de hooks `afterError` en serie y acumula transformaciones de
 * body (`{ errors }`) y status. Devuelve el primer valor no-`undefined`.
 */
async function applyAfterErrorHooks(
	hooks: readonly ((args: AfterErrorHookArgs) => unknown)[] | undefined,
	args: AfterErrorHookArgs,
	result: ApiErrorBody,
	status: number,
): Promise<{ result: ApiErrorBody; status: number }> {
	let currentResult = result;
	let currentStatus = status;
	if (!hooks || hooks.length === 0) return { result: currentResult, status: currentStatus };
	for (const hook of hooks) {
		const maybe = await hook(args);
		if (!isTransform(maybe)) continue;
		const patch = maybe.response ?? maybe.result;
		if (patch && typeof patch === 'object') {
			currentResult = { ...currentResult, ...(patch as Record<string, unknown>) };
		}
		if (typeof maybe.status === 'number') currentStatus = maybe.status;
	}
	return { result: currentResult, status: currentStatus };
}

/**
 * Formatea un error REST en `{ errors: [{ message }] }` tras pasar por los hooks
 * `afterError` (spec hooks/overview R7): el de colección (si la operación lo
 * declaró) y el root de la config. Un hook puede devolver `{ status }` y/o
 * `{ response }`/`{ result }` para transformar el body y el status finales.
 */
export async function handleRestError(args: RestErrorArgs): Promise<Response> {
	const error = toError(args.error);
	const info = dbErrorInfo(args.error);
	const status = statusFromError(args.error);

	const context = createHookContext(args.context);
	const req: HookRequest = buildHookRequest({
		config: args.config,
		user: args.user,
		collection: args.collection,
		global: args.global,
		context,
		flexicms: args.flexicms,
	});

	let currentResult: ApiErrorBody = errorBody(info?.message ?? error.message);

	const hookArgs: AfterErrorHookArgs = {
		error,
		context,
		req,
		collection: args.collection,
		result: currentResult,
	};

	const collectionResult = await applyAfterErrorHooks(
		args.collection?.hooks?.afterError,
		hookArgs,
		currentResult,
		status,
	);
	currentResult = collectionResult.result;
	hookArgs.result = currentResult;
	const rootResult = await applyAfterErrorHooks(
		args.config.hooks?.afterError,
		hookArgs,
		currentResult,
		collectionResult.status,
	);

	return new Response(JSON.stringify(rootResult.result), {
		status: rootResult.status,
		headers: { 'Content-Type': 'application/json' },
	});
}
