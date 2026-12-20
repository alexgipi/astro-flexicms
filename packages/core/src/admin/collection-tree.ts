import type { Collection, CollectionField, FlexiCmsConfig } from '../flexi/types';
import type { FlexiCms } from '../local-api/types';
import { flattenFieldPaths, mapAtPath } from '../layout';

/** Marca visual por nivel en el listado (spec `admin-panel/collection-tree/`). */
export const TREE_LEVEL_MARKER = '— ';

/** Nodo de la ruta jerárquica de un documento (raíz → documento actual). */
export interface TreePathSegment {
	id: string;
	label: string;
}

/** Ruta jerárquica por id de documento. */
export type TreePaths = Record<string, TreePathSegment[]>;

type Row = Record<string, unknown>;

function referenceId(value: unknown): string | undefined {
	if (typeof value === 'string' || typeof value === 'number') return String(value);
	if (value && typeof value === 'object' && !Array.isArray(value)) {
		const ref = value as { id?: unknown; value?: unknown };
		const id = ref.id ?? ref.value;
		if (typeof id === 'string' || typeof id === 'number') return String(id);
	}
	return undefined;
}

/**
 * Nivel de cada documento según su cadena de `parent`. Determinista y seguro
 * con paginación: recibe TODOS los nodos (padres ausentes → nivel 0) y corta
 * ciclos sin bucle infinito.
 */
export function computeTreeLevels(nodes: readonly Row[], parentField: string): Record<string, number> {
	const parents = new Map<string, string>();
	const ids = new Set<string>();
	for (const node of nodes) {
		const id = referenceId(node.id);
		if (id === undefined) continue;
		ids.add(id);
		const parent = referenceId(node[parentField]);
		if (parent !== undefined && parent !== id) parents.set(id, parent);
	}

	const levels: Record<string, number> = {};
	for (const id of ids) {
		let level = 0;
		const seen = new Set<string>([id]);
		let cursor = parents.get(id);
		while (cursor !== undefined && ids.has(cursor) && !seen.has(cursor)) {
			seen.add(cursor);
			level++;
			cursor = parents.get(cursor);
		}
		levels[id] = cursor !== undefined && seen.has(cursor) ? 0 : level;
	}
	return levels;
}

/** Consulta ligera de ids + relación padre para alimentar `computeTreeLevels`. */
export async function loadTreeLevels(
	flexicms: FlexiCms,
	collection: Collection,
	options: { user?: Record<string, unknown> | null; req?: unknown } = {},
): Promise<Record<string, number>> {
	const parentField = collection.admin?.tree?.parentField;
	if (!parentField) return {};
	const result = await flexicms.find({
		collection: collection.slug,
		select: { id: true, [parentField]: true },
		limit: 0,
		pagination: false,
		depth: 0,
		joins: false,
		overrideAccess: false,
		user: options.user ?? null,
		req: options.req as never,
	});
	return computeTreeLevels(result.docs, parentField);
}

function treeNodeLabel(id: string, node: Row, labelField?: string): string {
	const candidates = labelField ? [labelField, 'title', 'name', 'label', 'email'] : ['title', 'name', 'label', 'email'];
	for (const key of candidates) {
		const value = node[key];
		if ((typeof value === 'string' || typeof value === 'number') && String(value).trim()) return String(value);
	}
	return id;
}

/**
 * Ruta completa (raíz → documento) de cada nodo según su cadena de `parent`.
 * Mismos criterios que `computeTreeLevels`: padres ausentes o ciclos dejan la
 * ruta en el propio nodo.
 */
export function computeTreePaths(
	nodes: readonly Row[],
	parentField: string,
	labelField?: string,
): TreePaths {
	const byId = new Map<string, Row>();
	const parents = new Map<string, string>();
	for (const node of nodes) {
		const id = referenceId(node.id);
		if (id === undefined) continue;
		byId.set(id, node);
		const parent = referenceId(node[parentField]);
		if (parent !== undefined && parent !== id) parents.set(id, parent);
	}

	const paths: TreePaths = {};
	for (const id of byId.keys()) {
		const chain = [id];
		const seen = new Set<string>([id]);
		let cursor = parents.get(id);
		let cyclic = false;
		while (cursor !== undefined && byId.has(cursor)) {
			if (seen.has(cursor)) {
				cyclic = true;
				break;
			}
			seen.add(cursor);
			chain.unshift(cursor);
			cursor = parents.get(cursor);
		}
		const ids = cyclic ? [id] : chain;
		paths[id] = ids.map((segmentId) => ({
			id: segmentId,
			label: treeNodeLabel(segmentId, byId.get(segmentId)!, labelField),
		}));
	}
	return paths;
}

/** Consulta ligera de ids + padre + título para construir las rutas del árbol. */
export async function loadTreePaths(
	flexicms: FlexiCms,
	collection: Collection,
	options: { user?: Record<string, unknown> | null; req?: unknown } = {},
): Promise<TreePaths> {
	const parentField = collection.admin?.tree?.parentField;
	if (!parentField) return {};
	const labelField = collection.admin?.useAsTitle ?? collection.admin?.tree?.field;
	const select: Record<string, boolean> = { id: true, [parentField]: true };
	if (labelField) select[labelField] = true;
	const result = await flexicms.find({
		collection: collection.slug,
		select,
		limit: 0,
		pagination: false,
		depth: 0,
		joins: false,
		overrideAccess: false,
		user: options.user ?? null,
		req: options.req as never,
	});
	return computeTreePaths(result.docs, parentField, labelField);
}

/**
 * Añade `__flexicmsTreePath` a las relaciones pobladas de un documento cuyo
 * destino tiene árbol activo, para que el Admin pueda pintar la ruta ya en SSR
 * (evita el salto de títulos planos → ruta tras hidratar / pedir opciones).
 */
export async function attachRelationshipTreePaths(
	flexicms: FlexiCms,
	config: FlexiCmsConfig,
	owner: { fields: readonly CollectionField[] },
	doc: Record<string, unknown>,
	options: { user?: Record<string, unknown> | null; req?: unknown } = {},
): Promise<Record<string, unknown>> {
	const relationshipPaths = flattenFieldPaths(owner.fields).filter(
		({ field }) => field.type === 'relationship',
	);
	if (relationshipPaths.length === 0) return doc;

	const targetSlugs = new Set<string>();
	for (const { field } of relationshipPaths) {
		const relationTo = (field as { relationTo?: unknown }).relationTo;
		if (typeof relationTo === 'string') {
			targetSlugs.add(relationTo);
		} else if (Array.isArray(relationTo)) {
			for (const slug of relationTo) {
				if (typeof slug === 'string') targetSlugs.add(slug);
			}
		}
	}

	const pathsByTarget = new Map<string, TreePaths>();
	await Promise.all([...targetSlugs].map(async (slug) => {
		const target = config.collections.find((collection) => collection.slug === slug);
		if (!target || !isTreeSortActive(target)) return;
		pathsByTarget.set(slug, await loadTreePaths(flexicms, target, options));
	}));
	if (pathsByTarget.size === 0) return doc;

	const withTreePath = (slug: string, value: unknown): unknown => {
		if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
		const paths = pathsByTarget.get(slug);
		if (!paths) return value;
		const record = value as Row;
		const id = referenceId(record.id);
		const path = id ? paths[id] : undefined;
		return path ? { ...record, __flexicmsTreePath: path } : value;
	};

	const decorate = (field: CollectionField, value: unknown): unknown => {
		const relationTo = (field as { relationTo?: unknown }).relationTo;
		if (Array.isArray(relationTo)) {
			const decorateRef = (raw: unknown): unknown => {
				if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
				const ref = raw as { relationTo?: unknown; value?: unknown };
				if (typeof ref.relationTo !== 'string') return raw;
				const nextValue = withTreePath(ref.relationTo, ref.value);
				return nextValue === ref.value ? raw : { ...ref, value: nextValue };
			};
			return Array.isArray(value) ? value.map(decorateRef) : decorateRef(value);
		}
		if (typeof relationTo !== 'string') return value;
		if (Array.isArray(value)) return value.map((item) => withTreePath(relationTo, item));
		return withTreePath(relationTo, value);
	};

	for (const { path, field } of relationshipPaths) {
		mapAtPath(doc, path, (value) => decorate(field, value));
	}
	return doc;
}

/**
 * El modo árbol solo aplica si el listado usa el orden jerárquico declarado:
 * sin sort explícito y con `defaultSort` empezando por `tree.sortField`.
 */
export function isTreeSortActive(
	collection: Collection | undefined,
	explicitSort?: readonly string[] | boolean,
): boolean {
	const tree = collection?.admin?.tree;
	if (!tree) return false;
	if (Array.isArray(explicitSort) ? explicitSort.some((key) => key.trim() !== '') : explicitSort === true) return false;
	const primary = collection?.defaultSort?.split(',')[0]?.replace(/^-/, '').trim();
	return Boolean(primary) && primary === tree.sortField;
}

/** Prefijo visual de una celda según su nivel (nivel 0 sin guiones). */
export function formatTreeCell(value: string, level: number, marker = TREE_LEVEL_MARKER): string {
	return level > 0 ? `${marker.repeat(level)}${value}` : value;
}

/** Columna donde se pintan los guiones: `field` → `useAsTitle` → primera visible. */
export function resolveTreeField(collection: Collection, defaultColumns: readonly string[] = []): string | undefined {
	if (!collection.admin?.tree) return undefined;
	return collection.admin.tree.field ?? collection.admin.useAsTitle ?? defaultColumns[0];
}
