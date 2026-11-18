import type {
	AccessRequest,
	Collection,
	CollectionField,
	FlexiCmsConfig,
	Global,
	TabConfig,
} from '../flexi/types';
import { resolveAccess } from './resolve-access';
import { resolveBlocks } from '../flexi/blocks';
import { flattenContainerFields } from '../layout';

type FieldOwner = Collection | Global;

type WriteOperation = 'create' | 'update';

type AccessOperation = 'create' | 'read' | 'update';

/**
 * Path de un campo anidado en notación de puntos **sin índices**, p.ej.
 * `address.secret`, `rows.ssn`, `content.quote`. Al no llevar índice, el mismo
 * path sirve para todas las filas de un `array`/`blocks` y para el set de
 * exclusión de los field hooks (`spec access-control A6`).
 */
export type FieldAccessPath = string;

const isRecord = (value: unknown): value is Record<string, unknown> =>
	Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function joinPath(path: string, name: string): string {
	return path ? `${path}.${name}` : name;
}

function tabsOf(field: CollectionField): TabConfig[] {
	if (field.type !== 'tabs') return [];
	return ((field as CollectionField & { tabs?: TabConfig[] }).tabs ?? []) as TabConfig[];
}

function childrenOf(field: CollectionField): readonly CollectionField[] {
	return ((field as CollectionField & { fields?: CollectionField[] }).fields ?? []) as CollectionField[];
}

/**
 * ¿Declara `access[operation]` algún campo del subárbol, a cualquier profundidad?
 *
 * Es una comprobación **estática** (no lee valores), así que se puede cachear por
 * colección+operación. Permite conservar el fast-path actual: si un owner no
 * declara field access, no se clona ni se recorre ningún documento.
 */
function declaresFieldAccess(
	fields: readonly CollectionField[],
	operation: AccessOperation,
	config: FlexiCmsConfig,
): boolean {
	for (const field of fields) {
		if (field.access?.[operation]) return true;
		if (field.type === 'row' || field.type === 'collapsible') {
			if (declaresFieldAccess(childrenOf(field), operation, config)) return true;
		} else if (field.type === 'tabs') {
			for (const tab of tabsOf(field)) {
				if (declaresFieldAccess(tab.fields ?? [], operation, config)) return true;
			}
		} else if (field.type === 'group' || field.type === 'array') {
			if (declaresFieldAccess(childrenOf(field), operation, config)) return true;
		} else if (field.type === 'blocks') {
			for (const block of resolveBlocks(field, config)) {
				if (declaresFieldAccess(block.fields, operation, config)) return true;
			}
		}
	}
	return false;
}

/** Cache estático por array de campos + operación (los `fields` de la config son estables). */
const declaresCache = new WeakMap<readonly CollectionField[], Map<AccessOperation, boolean>>();

function declaresFieldAccessCached(
	fields: readonly CollectionField[],
	operation: AccessOperation,
	config: FlexiCmsConfig,
): boolean {
	let byOperation = declaresCache.get(fields);
	if (!byOperation) {
		byOperation = new Map();
		declaresCache.set(fields, byOperation);
	}
	const cached = byOperation.get(operation);
	if (cached !== undefined) return cached;
	const declared = declaresFieldAccess(fields, operation, config);
	byOperation.set(operation, declared);
	return declared;
}

interface CollectArgs {
	fields: readonly CollectionField[];
	operation: AccessOperation;
	req: AccessRequest;
	config: FlexiCmsConfig;
	/** Contenedor directo del nivel actual: es el `siblingData` de sus hijos (A6). */
	siblingData: Record<string, unknown> | undefined;
	/** Documento completo (`data` en create/update, `doc` en read). */
	data: Record<string, unknown> | undefined;
	doc: Record<string, unknown> | undefined;
	id?: string | number;
	path: string;
	out: Set<FieldAccessPath>;
}

async function fieldDenied(args: {
	field: CollectionField;
	operation: AccessOperation;
	req: AccessRequest;
	siblingData: Record<string, unknown> | undefined;
	data: Record<string, unknown> | undefined;
	doc: Record<string, unknown> | undefined;
	id?: string | number;
}): Promise<boolean> {
	if (!args.field.access?.[args.operation]) return false;
	const resolution = await resolveAccess({
		owner: args.field,
		operation: args.operation,
		req: args.req,
		id: args.id,
		data: args.data,
		doc: args.doc,
		siblingData: args.siblingData,
	});
	return resolution !== true;
}

/**
 * Recorre el árbol de campos (**incluidos `group`/`array`/`blocks`**) acumulando
 * los paths denegados. Un campo denegado corta el recorrido de su subárbol: si
 * se omite el `group`, sus hijos no se pueden leer de todos modos.
 */
async function collectDeniedPaths(args: CollectArgs): Promise<void> {
	const { fields, operation, req, config, siblingData, data, doc, id, path, out } = args;

	for (const field of fields) {
		if (field.type === 'ui') continue;

		if (field.type === 'row' || field.type === 'collapsible') {
			// Transparente: sus hijos comparten contenedor y path.
			await collectDeniedPaths({ ...args, fields: childrenOf(field) });
			continue;
		}
		if (field.type === 'tabs') {
			for (const tab of tabsOf(field)) {
				const tabName = typeof tab.name === 'string' && tab.name.trim() !== '' ? tab.name : undefined;
				if (tabName === undefined) {
					await collectDeniedPaths({ ...args, fields: tab.fields ?? [] });
					continue;
				}
				// Tab nombrada: se comporta como un `group` con ese nombre.
				const tabValue = siblingData?.[tabName];
				await collectDeniedPaths({
					...args,
					fields: tab.fields ?? [],
					siblingData: isRecord(tabValue) ? tabValue : undefined,
					path: joinPath(path, tabName),
				});
			}
			continue;
		}
		if (field.type === 'group' && !(field as { name?: string }).name) {
			if (await fieldDenied({ field, operation, req, siblingData, data, doc, id })) {
				for (const child of flattenContainerFields(childrenOf(field))) {
					out.add(joinPath(path, child.name));
				}
			} else {
				await collectDeniedPaths({ ...args, fields: childrenOf(field), siblingData, path });
			}
			continue;
		}

		const name = (field as { name?: string }).name ?? '';
		const fieldPath = joinPath(path, name);

		if (
			await fieldDenied({ field, operation, req, siblingData, data, doc, id })
		) {
			out.add(fieldPath);
			continue;
		}

		if (field.type === 'group') {
			const value = siblingData?.[name];
			if (isRecord(value)) {
				await collectDeniedPaths({ ...args, fields: childrenOf(field), siblingData: value, path: fieldPath });
			}
		} else if (field.type === 'array') {
			const rows = siblingData?.[name];
			if (Array.isArray(rows)) {
				for (const row of rows) {
					if (isRecord(row)) {
						await collectDeniedPaths({ ...args, fields: childrenOf(field), siblingData: row, path: fieldPath });
					}
				}
			}
		} else if (field.type === 'blocks') {
			const items = siblingData?.[name];
			if (Array.isArray(items)) {
				const resolved = resolveBlocks(field, config);
				for (const item of items) {
					if (!isRecord(item)) continue;
					const block = resolved.find((b) => b.slug === String(item.blockType ?? ''));
					if (!block) continue;
					await collectDeniedPaths({ ...args, fields: block.fields, siblingData: item, path: fieldPath });
				}
			}
		}
	}
}

export interface DeniedFieldAccessArgs {
	owner: FieldOwner;
	operation: AccessOperation;
	req: AccessRequest;
	id?: string | number;
	/** `data` de la escritura (create/update) o `doc` de la lectura. */
	data?: Record<string, unknown>;
	doc?: Record<string, unknown>;
}

/**
 * Paths (notación de puntos sin índices) de los campos cuyo `access[operation]`
 * no resuelve a `true`, a cualquier profundidad. Sustituye a la versión
 * top-level: los hijos de `group`/`array`/`blocks` también se evalúan (A6).
 */
export async function deniedFieldPaths(args: DeniedFieldAccessArgs): Promise<Set<FieldAccessPath>> {
	const config = args.req.config;
	if (!declaresFieldAccessCached(args.owner.fields, args.operation, config)) return new Set();

	const out = new Set<FieldAccessPath>();
	const container = args.data ?? args.doc;
	await collectDeniedPaths({
		fields: args.owner.fields,
		operation: args.operation,
		req: args.req,
		config,
		siblingData: container,
		data: args.data,
		doc: args.doc,
		id: args.id,
		path: '',
		out,
	});
	return out;
}

/**
 * Elimina de `container` los valores denegados por field access, recorriendo
 * el árbol de campos **junto con los datos** para que el `siblingData` de cada
 * nivel sea el real (una fila denegada no afecta a las demás, A6).
 *
 * `ctx` guarda la copia perezosa del nivel: solo se clona si algún campo de ese
 * nivel se ve afectado, y se comparte con los descendientes transparentes
 * (`row`/`collapsible`/tabs sin nombre) para que un borrado en un layout llegue
 * al contenedor real. Nunca muta la entrada.
 */
interface PruneArgs {
	fields: readonly CollectionField[];
	operation: AccessOperation;
	req: AccessRequest;
	config: FlexiCmsConfig;
	/** Contenedor directo del nivel actual: es el `siblingData` de sus hijos. */
	container: Record<string, unknown> | undefined;
	/** Documento completo (`data` en create/update, `doc` en read). */
	data: Record<string, unknown> | undefined;
	doc: Record<string, unknown> | undefined;
	id?: string | number;
}

interface PruneCtx {
	copy?: Record<string, unknown>;
}

async function pruneContainer(args: PruneArgs, ctx: PruneCtx): Promise<boolean> {
	const { fields, operation, req, config, container, data, doc, id } = args;
	if (!container) return false;

	const copy = (): Record<string, unknown> => (ctx.copy ??= { ...container });
	let changed = false;

	for (const field of fields) {
		if (field.type === 'ui') continue;

		if (field.type === 'row' || field.type === 'collapsible') {
			// Transparente: sus hijos comparten contenedor y ctx.
			if (await pruneContainer({ ...args, fields: childrenOf(field) }, ctx)) changed = true;
			continue;
		}

		if (field.type === 'tabs') {
			for (const tab of tabsOf(field)) {
				const tabName = typeof tab.name === 'string' && tab.name.trim() !== '' ? tab.name : undefined;
				if (tabName === undefined) {
					if (await pruneContainer({ ...args, fields: tab.fields ?? [] }, ctx)) changed = true;
					continue;
				}
				// Tab nombrada: se comporta como un `group` con ese nombre.
				const tabValue = container[tabName];
				if (!isRecord(tabValue)) continue;
				const tabCtx: PruneCtx = {};
				if (await pruneContainer({ ...args, fields: tab.fields ?? [], container: tabValue }, tabCtx)) {
					copy()[tabName] = tabCtx.copy;
					changed = true;
				}
			}
			continue;
		}
		if (field.type === 'group' && !(field as { name?: string }).name) {
			if (await fieldDenied({ field, operation, req, siblingData: container, data, doc, id })) {
				for (const child of flattenContainerFields(childrenOf(field))) {
					delete copy()[child.name];
				}
				changed = true;
			} else if (await pruneContainer({ ...args, fields: childrenOf(field) }, ctx)) {
				changed = true;
			}
			continue;
		}

		const name = (field as { name?: string }).name ?? '';

		// Un contenedor denegado corta su subárbol: si se omite, sus hijos tampoco
		// se pueden leer/escribir.
		if (await fieldDenied({ field, operation, req, siblingData: container, data, doc, id })) {
			delete copy()[name];
			changed = true;
			continue;
		}

		if (field.type === 'group') {
			const value = container[name];
			if (!isRecord(value)) continue;
			const groupCtx: PruneCtx = {};
			if (await pruneContainer({ ...args, fields: childrenOf(field), container: value }, groupCtx)) {
				copy()[name] = groupCtx.copy;
				changed = true;
			}
			continue;
		}

		if (field.type === 'array') {
			const rows = container[name];
			if (!Array.isArray(rows)) continue;
			const children = childrenOf(field);
			let prunedRows: unknown[] = rows;
			let rowsChanged = false;
			for (const [index, row] of rows.entries()) {
				if (!isRecord(row)) continue;
				const rowCtx: PruneCtx = {};
				if (!(await pruneContainer({ ...args, fields: children, container: row }, rowCtx))) continue;
				if (!rowsChanged) {
					prunedRows = [...rows];
					rowsChanged = true;
				}
				prunedRows[index] = rowCtx.copy;
			}
			if (rowsChanged) {
				copy()[name] = prunedRows;
				changed = true;
			}
			continue;
		}

		if (field.type === 'blocks') {
			const items = container[name];
			if (!Array.isArray(items)) continue;
			const resolved = resolveBlocks(field, config);
			let prunedItems: unknown[] = items;
			let itemsChanged = false;
			for (const [index, item] of items.entries()) {
				if (!isRecord(item)) continue;
				const block = resolved.find((b) => b.slug === String(item.blockType ?? ''));
				if (!block) continue;
				const itemCtx: PruneCtx = {};
				if (!(await pruneContainer({ ...args, fields: block.fields, container: item }, itemCtx))) continue;
				if (!itemsChanged) {
					prunedItems = [...items];
					itemsChanged = true;
				}
				prunedItems[index] = itemCtx.copy;
			}
			if (itemsChanged) {
				copy()[name] = prunedItems;
				changed = true;
			}
		}
	}

	return changed;
}

/**
 * Field create/update (E2–E3): descarta silenciosamente los valores de campos
 * cuyo `access.<operation>` no sea `true`, a cualquier profundidad. Se aplica
 * antes de `buildRecord`/`buildPatch`.
 */
export async function filterFieldsByAccess(args: {
	owner: FieldOwner;
	operation: WriteOperation;
	req: AccessRequest;
	body: Record<string, unknown>;
	id?: string | number;
}): Promise<Record<string, unknown>> {
	if (!declaresFieldAccessCached(args.owner.fields, args.operation, args.req.config)) return args.body;
	const ctx: PruneCtx = {};
	await pruneContainer(
		{
			fields: args.owner.fields,
			operation: args.operation,
			req: args.req,
			config: args.req.config,
			container: args.body,
			data: args.body,
			doc: undefined,
			id: args.id,
		},
		ctx,
	);
	return ctx.copy ?? args.body;
}

/**
 * Field read (E1): omite del documento las propiedades cuyo `access.read` no sea
 * `true`, a cualquier profundidad. Se aplica después de leer/poblar el doc y antes
 * de responder; complementa a `hidden`.
 */
export async function stripFieldAccess(args: {
	owner: FieldOwner;
	req: AccessRequest;
	docs: Record<string, unknown>[];
}): Promise<Record<string, unknown>[]> {
	if (args.docs.length === 0) return args.docs;
	if (!declaresFieldAccessCached(args.owner.fields, 'read', args.req.config)) return args.docs;

	const out: Record<string, unknown>[] = [];
	for (const doc of args.docs) {
		const ctx: PruneCtx = {};
		await pruneContainer(
			{
				fields: args.owner.fields,
				operation: 'read',
				req: args.req,
				config: args.req.config,
				container: doc,
				data: undefined,
				doc,
				id: doc.id as string | number | undefined,
			},
			ctx,
		);
		out.push(ctx.copy ?? doc);
	}
	return out;
}

/**
 * Nombres **top-level** de los campos denegados. Para consumers que solo tratan
 * con el nivel raíz (p.ej. filtrar columnas del listado); el enforcement de
 * datos usa `pruneContainer` y la exclusión de hooks usa `deniedFieldPaths`.
 */
export async function deniedFieldNames(args: DeniedFieldAccessArgs): Promise<Set<string>> {
	const paths = await deniedFieldPaths(args);
	return new Set([...paths].filter((path) => !path.includes('.')).map((path) => path.split('.')[0]!));
}
