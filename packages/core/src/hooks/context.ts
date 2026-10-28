import type {
	BaseOperationArgs,
	Collection,
	FlexiCmsConfig,
	FlexiCmsRef,
	Global,
	HookContext,
	HookFunction,
	HookRequest,
} from '../flexi';

export type { HookFunction } from '../flexi';

/**
 * Crea un contexto aislado por operación (spec hooks/context R1–R2). Si el caller
 * provee un contexto explícito se reutiliza la misma referencia; si no, se crea uno
 * nuevo. Nunca se hereda implícitamente entre operaciones.
 */
export function createHookContext(external?: HookContext): HookContext {
	return external ?? {};
}

export interface BuildHookRequestArgs {
	user?: Record<string, unknown> | null;
	config: FlexiCmsConfig;
	collection?: Collection;
	global?: Global;
	context?: HookContext;
	flexicms?: FlexiCmsRef;
}

/**
 * Construye el `req` que reciben los hooks (spec hooks/context R3): expone
 * `req.user`, `req.flexicms` y `req.context` cuando están disponibles, sin
 * introducir nomenclatura `payload`. `flexicms` es la instancia de la Local API
 * (spec local-api L2); si no llega se expone una referencia mínima `{ config }`.
 */
export function buildHookRequest(args: BuildHookRequestArgs): HookRequest {
	const req: HookRequest = { flexicms: args.flexicms ?? ({ config: args.config } as FlexiCmsRef) };
	if (args.user !== undefined) req.user = args.user;
	if (args.context !== undefined) req.context = args.context;
	if (args.collection) req.collection = args.collection;
	if (args.global) req.global = args.global;
	return req;
}

/**
 * Ejecutor mínimo y secuencial de hooks (spec hooks/context, tasks Fase 2):
 * crea/garantiza un único contexto para la operación, mantiene `req.context`
 * apuntando a la misma referencia, espera hooks async en orden y propaga el
 * primer error sin continuar. La semántica de transformación por fase la fija
 * `specs/hooks/overview`.
 */
export async function runHooks<TArgs extends BaseOperationArgs = BaseOperationArgs>(
	hooks: readonly HookFunction<TArgs>[] | undefined,
	args: TArgs,
): Promise<TArgs> {
	if (!hooks || hooks.length === 0) return args;
	args.context = createHookContext(args.context);
	if (args.req) args.req.context = args.context;
	for (const hook of hooks) {
		await hook(args);
	}
	return args;
}

/**
 * Ejecutor de fases transformadoras (spec hooks/overview R2–R3): los hooks corren
 * en serie y en orden; cada hook recibe `args` con el valor acumulado de `field`
 * y, si devuelve un valor, este reemplaza `args[field]` para el siguiente hook y
 * para el caller. Hooks async son awaited y un error corta la fase sin continuar.
 * Se garantiza un único contexto por operación.
 */
export async function runTransformHooks<TArgs extends BaseOperationArgs, K extends keyof TArgs>(
	hooks: readonly HookFunction<TArgs>[] | undefined,
	args: TArgs,
	field: K,
): Promise<TArgs> {
	if (!hooks || hooks.length === 0) return args;
	args.context = createHookContext(args.context);
	if (args.req) args.req.context = args.context;
	for (const hook of hooks) {
		const result = await hook(args);
		if (result !== undefined) {
			(args as Record<string, unknown>)[field as string] = result;
		}
	}
	return args;
}