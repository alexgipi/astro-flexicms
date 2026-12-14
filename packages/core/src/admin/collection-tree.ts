import type { Collection } from '../flexi/types';
import type { FlexiCms } from '../local-api/types';

/** Marca visual por nivel en el listado (spec `admin-panel/collection-tree/`). */
export const TREE_LEVEL_MARKER = '— ';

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
