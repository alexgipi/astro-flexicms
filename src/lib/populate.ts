import type { Collection, Global } from './flexi';
import { getCollection, getDb } from './collections';
import type { DatabaseAdapter, PopulateType, SelectType } from './db';
import { knownColumns, resolveSelectColumns } from './select';
import { hiddenFieldNames, stripHiddenFields } from './auth/fields';
import { flattenContainerFields, type FlattenedField } from './layout';

const refIds = (value: unknown): string[] => {
	if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string');
	if (value === null || value === undefined) return [];
	return [String(value)];
};

const HARD_MAX_DEPTH = 8;

function relationFields(collection: Collection | Global): FlattenedField[] {
	return flattenContainerFields(collection.fields).filter(
		(f) => f.type === 'relationship' && f.relationTo,
	);
}

async function resolveLevel(
	collection: Collection | Global,
	docs: Record<string, unknown>[],
	remainingDepth: number,
	populateOptions?: PopulateType,
	levelSelect?: string[],
	db: DatabaseAdapter = getDb(),
): Promise<Record<string, unknown>[]> {
	const fields = relationFields(collection);

	const effective = fields
		.filter((f) => f.maxDepth === undefined || f.maxDepth > 0)
		.map((f) => ({
			field: f,
			depth: Math.min(remainingDepth, f.maxDepth ?? remainingDepth),
		}))
		.filter((t) => t.depth > 0)
		.filter((t) => levelSelect === undefined || levelSelect.includes(t.field.name));

	if (effective.length === 0) return docs;

	const byId: Record<string, Record<string, Record<string, unknown>>> = {};
	await Promise.all(
		effective.map(async ({ field, depth }) => {
			const relationTo = field.relationTo!;
			const ids = new Set<string>();
			for (const doc of docs) {
				for (const id of refIds(doc[field.name])) ids.add(id);
			}
			if (ids.size === 0 || !getCollection(relationTo)) {
				byId[field.name] = {};
				return;
			}

			const relCollection = getCollection(relationTo)!;
			const raw = populateOptions?.[relationTo] ?? relCollection.defaultPopulate;
			const select = relateSelect(relCollection, raw);
			const rows = await db.list(relationTo, {
				where: { id: [...ids] },
				...(select ? { select } : {}),
			});

			const childDepth = depth - 1;
			const resolvedRows =
				childDepth > 0 && rows.length > 0
					? await resolveLevel(relCollection, rows, childDepth, populateOptions, select, db)
					: rows;
			// Los docs referenciados nunca exponen sus campos ocultos/internos de auth
			// al hydrate del populate (parity Payload: `hidden` no viaja en relaciones).
			const stripped = stripHiddenFields(resolvedRows, relCollection);

			byId[field.name] = Object.fromEntries(
				stripped.map((row) => [String(row.id), row]),
			);
		}),
	);

	return docs.map((doc) => {
		const hidden = new Set(hiddenFieldNames(collection));
		const out: Record<string, unknown> = {};
		for (const [key, value] of Object.entries(doc)) {
			if (!hidden.has(key)) out[key] = value;
		}
		for (const { field } of effective) {
			const map = byId[field.name];
			if (field.hasMany) {
				out[field.name] = refIds(doc[field.name])
					.map((id) => map[id])
					.filter((ref) => ref !== undefined);
			} else {
				const id = refIds(doc[field.name])[0];
				out[field.name] = id !== undefined ? (map[id] ?? null) : null;
			}
		}
		return out;
	});
}

function relateSelect(collection: Collection | Global, raw: SelectType | undefined): string[] | undefined {
	const force = 'forceSelect' in collection ? (collection as Collection).forceSelect ?? [] : [];
	const base = raw ?? collection.defaultPopulate;
	return resolveSelectColumns(knownColumns(collection), base, force);
}

export interface PopulateOptions {
	populate?: PopulateType;
	select?: string[];
}

export async function populate(
	collection: Collection | Global,
	docs: Record<string, unknown>[],
	depth: number,
	options: PopulateOptions = {},
	db: DatabaseAdapter = getDb(),
): Promise<Record<string, unknown>[]> {
	if (depth <= 0 || docs.length === 0) return docs;
	return resolveLevel(collection, docs, Math.min(depth, HARD_MAX_DEPTH), options.populate, options.select, db);
}