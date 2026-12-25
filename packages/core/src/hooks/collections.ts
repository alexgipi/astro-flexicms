import type {
	AccessRequest,
	Collection,
	CollectionHookArgs,
	FlexiCmsConfig,
	FlexiCmsRef,
	HookContext,
	HookFunction,
	HookOperationName,
	HookRequest,
} from '../flexi';
import { buildHookRequest, createHookContext, runHooks, runTransformHooks } from './context';
import { deniedFieldPaths } from '../access/fields';
import { runFieldHooks } from './fields';

/**
 * Contexto común de una operación de colección: `req` y `context` compartidos
 * entre todos los hooks de la operación (spec hooks/collections R5).
 */
export interface CollectionOpCtx {
	config: FlexiCmsConfig;
	collection: Collection;
	user?: Record<string, unknown> | null;
	context: HookContext;
	req: HookRequest;
}

/** Construye el contexto + req de una operación de colección reutilizando un contexto externo si existe. */
export function createCollectionOpCtx(
	config: FlexiCmsConfig,
	collection: Collection,
	user: Record<string, unknown> | null | undefined,
	external?: HookContext,
	flexicms?: FlexiCmsRef,
	transactionID?: string,
): CollectionOpCtx {
	const context = createHookContext(external);
	const req = buildHookRequest({ config, user, collection, context, flexicms });
	// transactions R2.2: una operación anidada en una transacción exterior
	// comparte su ID con los hooks (también beforeValidate) para que las
	// lecturas/writes anidados corran dentro de la misma ventana.
	if (transactionID) req.transactionID = transactionID;
	return { config, collection, user, context, req };
}

/** Campos por fase de los hooks de colección (docs/hooks/collections.md R9). */
export interface CollectionPhaseExtra {
	operation: HookOperationName;
	query?: unknown;
	args?: Record<string, unknown>;
	result?: unknown;
	data?: Record<string, unknown>;
	doc?: Record<string, unknown>;
	originalDoc?: Record<string, unknown>;
	previousDoc?: Record<string, unknown>;
	id?: string | number;
}

/** Construye los args de una fase de hook de colección. */
export function collectionHookArgs<T extends CollectionPhaseExtra>(
	ctx: CollectionOpCtx,
	extra: T,
): CollectionHookArgs & { data: T['data']; doc: T['doc'] } {
	return {
		collection: ctx.collection,
		context: ctx.context,
		req: ctx.req,
		operation: extra.operation,
		...(extra.query !== undefined ? { query: extra.query } : {}),
		...(extra.args !== undefined ? { args: extra.args } : {}),
		...(extra.result !== undefined ? { result: extra.result } : {}),
		...(extra.data !== undefined ? { data: extra.data } : {}),
		...(extra.doc !== undefined ? { doc: extra.doc } : {}),
		...(extra.originalDoc !== undefined ? { originalDoc: extra.originalDoc } : {}),
		...(extra.previousDoc !== undefined ? { previousDoc: extra.previousDoc } : {}),
		...(extra.id !== undefined ? { id: extra.id } : {}),
	} as CollectionHookArgs & { data: T['data']; doc: T['doc'] };
}

/** Fase de efecto (beforeOperation, beforeDelete, afterDelete, afterOperation…). El retorno se ignora. */
export async function runCollectionEffect(
	hooks: readonly HookFunction<CollectionHookArgs>[] | undefined,
	args: CollectionHookArgs,
): Promise<void> {
	await runHooks(hooks, args);
}

/** Fase transformadora sobre un valor del args (`data` o `doc`). */
export async function runCollectionTransform<K extends keyof CollectionHookArgs>(
	hooks: readonly HookFunction<CollectionHookArgs>[] | undefined,
	args: CollectionHookArgs,
	field: K,
): Promise<void> {
	await runTransformHooks(hooks, args, field);
}

/**
 * Fase transformadora por documento (`beforeRead`/`afterRead`): corre los hooks
 * en serie por cada doc y reemplaza `doc` con el retorno de cada hook.
 */
export async function runCollectionReadTransform(
	ctx: CollectionOpCtx,
	hooks: readonly HookFunction<CollectionHookArgs>[] | undefined,
	docs: Record<string, unknown>[],
	extra: { query?: unknown },
): Promise<Record<string, unknown>[]> {
	if (!hooks || hooks.length === 0) return docs;
	const out: Record<string, unknown>[] = [];
	for (const doc of docs) {
		const args = collectionHookArgs(ctx, { operation: 'read', doc, query: extra.query });
		await runTransformHooks(hooks, args, 'doc');
		out.push(args.doc!);
	}
	return out;
}

/**
 * Fase `afterRead` de field hooks sobre los docs de salida (spec hooks/fields R4):
 * corre tras el `afterRead` de colección. Los campos denegados por access (ya
 * eliminados por `stripFieldAccess`) quedan `excluded` y sus hooks no corren.
 * Compartido por las rutas REST y la Local API (spec local-api L31–L32).
 */
export async function runCollectionFieldReadPhase(
	owner: Collection,
	req: AccessRequest,
	ctx: CollectionOpCtx,
	docs: Record<string, unknown>[],
	findMany: boolean,
): Promise<void> {
	for (const doc of docs) {
		const excluded = await deniedFieldPaths({
			owner,
			operation: 'read',
			req,
			id: doc.id as string | number | undefined,
			doc,
		});
		await runFieldHooks('afterRead', {
			fields: owner.fields,
			data: doc,
			config: ctx.config,
			context: ctx.context,
			operation: 'read',
			collection: owner,
			findMany,
			excluded,
			flexicms: req.flexicms,
		});
	}
}