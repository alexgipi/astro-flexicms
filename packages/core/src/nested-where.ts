import { getCollection } from './collections';
import type { Collection, CollectionField, FlexiCmsConfig } from './flexi/types';
import type { Where, DatabaseAdapter } from '@flexicms/db';
import { flattenContainerFields, type FlattenedField } from './layout';
import { findFieldByPath } from './flexi/config-helpers';

export type NestedWhereResult = { where: Where } | { error: string };

const MAX_RELATION_DEPTH = 5;

interface RelatedGroup {
	field: FlattenedField;
	where: Where;
}

/** Contenedores de datos con schema anidado (path dotted reachable). */
const CONTAINER_TYPES = new Set(['group', 'array', 'blocks']);

function findRelation(collection: Collection, name: string): FlattenedField | undefined {
	return flattenContainerFields(collection.fields).find(
		(f) => f.name === name && f.type === 'relationship' && typeof f.relationTo === 'string' && (f.relationTo as string) !== '',
	);
}

const isNestedKey = (key: string): boolean => key.includes('.');

/** Primer segmento de una key dotted como field top-level (si existe). */
function findTopLevelField(collection: Collection, name: string): FlattenedField | undefined {
	return flattenContainerFields(collection.fields).find((f) => f.name === name);
}

async function resolveNode(
	collection: Collection,
	node: Where,
	depth: number,
	config: FlexiCmsConfig,
	db: DatabaseAdapter = config.db,
): Promise<{ node: Where } | { error: string }> {
	if (depth > MAX_RELATION_DEPTH) {
		return { error: `Profundidad máxima de relaciones excedida (${MAX_RELATION_DEPTH})` };
	}

	const next: Record<string, unknown> = {};
	const groups = new Map<string, RelatedGroup>();
	const ands: Where[] = [];
	const ors: Where[] = [];

	for (const [key, value] of Object.entries(node)) {
		if (key === 'and' || key === 'or') continue;
		if (!isNestedKey(key)) {
			next[key] = value;
			continue;
		}

		const relationName = key.slice(0, key.indexOf('.'));
		const subKey = key.slice(key.indexOf('.') + 1);
		const relation = findRelation(collection, relationName);
		if (!relation) {
			const container = findTopLevelField(collection, relationName);
			if (container && CONTAINER_TYPES.has(container.type)) {
				const leaf = findFieldByPath(collection.fields, key.split('.'));
				if (leaf?.type === 'point') {
					// Path a un point dentro de contenedor: se conserva intacto;
					// la resolución geo la hace `resolveGeoWhere` (geo-nested/spec R2).
					next[key] = value;
					continue;
				}
				if (leaf) {
					return {
						error: `El path '${key}' no apunta a un campo point; geo solo aplica a campos point anidados`,
					};
				}
				return { error: `Campo no existe en el path '${key}'` };
			}
			return { error: `Campo no relacional para nested property: ${relationName}` };
		}

		let group = groups.get(relationName);
		if (!group) {
			group = { field: relation, where: {} };
			groups.set(relationName, group);
		}
		(group.where as Record<string, unknown>)[subKey] = value;
	}

		for (const group of groups.values()) {
			const relationTo = group.field.relationTo;
			if (typeof relationTo !== 'string' || relationTo === '') {
				return { error: `Colección relacionada desconocida: ${String(relationTo ?? '')}` };
			}
			const related = getCollection(relationTo, config);
			if (!related) {
				return { error: `Colección relacionada desconocida: ${relationTo}` };
			}

			const resolved = await resolveNode(related, group.where, depth + 1, config, db);
			if ('error' in resolved) return resolved;

			const rows = await db.list(related.slug, { where: resolved.node });
			const ids = rows.map((r) => String(r.id));
			next[group.field.name] = { in: ids };
		}

	for (const sub of node.and ?? []) {
		const resolved = await resolveNode(collection, sub, depth, config, db);
		if ('error' in resolved) return resolved;
		ands.push(resolved.node);
	}

	for (const sub of node.or ?? []) {
		const resolved = await resolveNode(collection, sub, depth, config, db);
		if ('error' in resolved) return resolved;
		ors.push(resolved.node);
	}

	if (ands.length > 0) next.and = ands;
	if (ors.length > 0) next.or = ors;

	return { node: next as Where };
}

export async function resolveNestedWhere(
	col: string,
	where: Where | undefined,
	config: FlexiCmsConfig,
	db: DatabaseAdapter = config.db,
): Promise<NestedWhereResult> {
	const collection = getCollection(col, config);
	if (!collection) return { error: `Unknown collection: ${col}` };
	const resolved = await resolveNode(collection, where ?? {}, 0, config, db);
	return 'error' in resolved ? resolved : { where: resolved.node };
}