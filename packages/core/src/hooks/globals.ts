import type {
	FlexiCmsConfig,
	FlexiCmsRef,
	Global,
	GlobalHookArgs,
	HookContext,
	HookFunction,
	HookOperationName,
	HookRequest,
} from '../flexi';
import { buildHookRequest, createHookContext, runHooks, runTransformHooks } from './context';

/**
 * Contexto común de una operación de global: `req` y `context` compartidos entre
 * todos los hooks de la operación (spec hooks/collections R5, patrón global).
 */
export interface GlobalOpCtx {
	config: FlexiCmsConfig;
	global: Global;
	user?: Record<string, unknown> | null;
	context: HookContext;
	req: HookRequest;
}

/** Construye el contexto + req de una operación de global reutilizando un contexto externo si existe. */
export function createGlobalOpCtx(
	config: FlexiCmsConfig,
	global: Global,
	user: Record<string, unknown> | null | undefined,
	external?: HookContext,
	flexicms?: FlexiCmsRef,
	transactionID?: string,
): GlobalOpCtx {
	const context = createHookContext(external);
	const req = buildHookRequest({ config, user, global, context, flexicms });
	if (transactionID) req.transactionID = transactionID;
	return { config, global, user, context, req };
}

/** Campos por fase de los hooks de global (docs/hooks/globals.md). */
export interface GlobalPhaseExtra {
	operation: HookOperationName;
	query?: unknown;
	findMany?: boolean;
	args?: Record<string, unknown>;
	data?: Record<string, unknown>;
	doc?: Record<string, unknown>;
	originalDoc?: Record<string, unknown>;
	previousDoc?: Record<string, unknown>;
}

/** Construye los args de una fase de hook de global. */
export function globalHookArgs<T extends GlobalPhaseExtra>(
	ctx: GlobalOpCtx,
	extra: T,
): GlobalHookArgs & { data: T['data']; doc: T['doc'] } {
	return {
		global: ctx.global,
		context: ctx.context,
		req: ctx.req,
		operation: extra.operation,
		...(extra.query !== undefined ? { query: extra.query } : {}),
		...(extra.findMany !== undefined ? { findMany: extra.findMany } : {}),
		...(extra.args !== undefined ? { args: extra.args } : {}),
		...(extra.data !== undefined ? { data: extra.data } : {}),
		...(extra.doc !== undefined ? { doc: extra.doc } : {}),
		...(extra.originalDoc !== undefined ? { originalDoc: extra.originalDoc } : {}),
		...(extra.previousDoc !== undefined ? { previousDoc: extra.previousDoc } : {}),
	} as GlobalHookArgs & { data: T['data']; doc: T['doc'] };
}

/** Fase de efecto (beforeOperation). El retorno se ignora. */
export async function runGlobalEffect(
	hooks: readonly HookFunction<GlobalHookArgs>[] | undefined,
	args: GlobalHookArgs,
): Promise<void> {
	await runHooks(hooks, args);
}

/** Fase transformadora sobre un valor del args (`data` o `doc`). */
export async function runGlobalTransform<K extends keyof GlobalHookArgs>(
	hooks: readonly HookFunction<GlobalHookArgs>[] | undefined,
	args: GlobalHookArgs,
	field: K,
): Promise<void> {
	await runTransformHooks(hooks, args, field);
}

/**
 * Fase transformadora de read (`beforeRead`/`afterRead`): corre los hooks en
 * serie sobre el doc y reemplaza `doc` con el retorno de cada hook. Para globals
 * es siempre findOne, pero se acepta un array por homogeneidad con collections.
 */
export async function runGlobalReadTransform(
	ctx: GlobalOpCtx,
	hooks: readonly HookFunction<GlobalHookArgs>[] | undefined,
	docs: Record<string, unknown>[],
	extra: { query?: unknown; findMany?: boolean },
): Promise<Record<string, unknown>[]> {
	if (!hooks || hooks.length === 0) return docs;
	const out: Record<string, unknown>[] = [];
	for (const doc of docs) {
		const args = globalHookArgs(ctx, { operation: 'read', doc, query: extra.query, findMany: extra.findMany ?? false });
		await runTransformHooks(hooks, args, 'doc');
		out.push(args.doc!);
	}
	return out;
}