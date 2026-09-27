import type { Collection, CollectionField, Global } from './flexi';
import { getCollection, getDb } from './collections';
import type { DatabaseAdapter, PopulateType, SelectType, Where } from './db';
import { knownColumns, resolveSelectColumns } from './select';
import { hiddenFieldNames, stripHiddenFields } from './auth/fields';
import { flattenContainerFields, type FlattenedField } from './layout';

function relationshipRefs(value: unknown, field: CollectionField): { relationTo: string; id: string }[] {
	const values = Array.isArray(value) ? value : value === null || value === undefined ? [] : [value];
	const allowedTargets = Array.isArray(field.relationTo) ? field.relationTo : [field.relationTo];
	const refs: { relationTo: string; id: string }[] = [];
	for (const item of values) {
		let relationTo: unknown = field.relationTo;
		let id: unknown = item;
		if (Array.isArray(field.relationTo)) {
			if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
			const reference = item as Record<string, unknown>;
			relationTo = reference.relationTo;
			id = reference.value;
		}
		if (typeof relationTo === 'string' && allowedTargets.includes(relationTo) && typeof id === 'string') {
			refs.push({ relationTo, id });
		}
	}
	return refs;
}

const HARD_MAX_DEPTH = 8;

function relationFields(collection: Collection | Global): FlattenedField[] {
	return flattenContainerFields(collection.fields).filter(
		(f) => f.type === 'relationship' && f.relationTo,
	);
}

function uploadFields(collection: Collection | Global): FlattenedField[] {
	return flattenContainerFields(collection.fields).filter(
		(f) => f.type === 'upload' && f.relationTo,
	);
}

function uploadRefs(value: unknown, field: CollectionField): { relationTo: string; id: string }[] {
	const values = Array.isArray(value) ? value : value === null || value === undefined ? [] : [value];
	const polymorphic = Array.isArray(field.relationTo);
	const refs: { relationTo: string; id: string }[] = [];
	for (const item of values) {
		if (polymorphic) {
			if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
			const reference = item as Record<string, unknown>;
			if (typeof reference.relationTo !== 'string' || typeof reference.value !== 'string') continue;
			refs.push({ relationTo: reference.relationTo, id: reference.value });
		} else if (typeof field.relationTo === 'string' && typeof item === 'string') {
			refs.push({ relationTo: field.relationTo, id: item });
		}
	}
	return refs;
}

const HARD_DEFAULT_MAX_DEPTH = 0;

async function resolveLevel(
	collection: Collection | Global,
	docs: Record<string, unknown>[],
	remainingDepth: number,
	populateOptions?: PopulateType,
	levelSelect?: string[],
	db: DatabaseAdapter = getDb(),
	canRead?: (target: Collection, id: string) => Promise<Where | false>,
): Promise<Record<string, unknown>[]> {
	const relationships = relationFields(collection);
	const effective = relationships
		.filter((f) => f.maxDepth === undefined || f.maxDepth > 0)
		.map((f) => ({ field: f, depth: Math.min(remainingDepth, f.maxDepth ?? remainingDepth) }))
		.filter((t) => t.depth > 0)
		.filter((t) => levelSelect === undefined || levelSelect.includes(t.field.name));

	const relationById: Record<string, Record<string, Record<string, unknown>>> = {};
	await Promise.all(
		effective.map(async ({ field, depth }) => {
			const grouped = new Map<string, Set<string>>();
			for (const doc of docs) {
				for (const ref of relationshipRefs(doc[field.name], field)) {
					if (!grouped.has(ref.relationTo)) grouped.set(ref.relationTo, new Set());
					grouped.get(ref.relationTo)!.add(ref.id);
				}
			}
			const resolvedByRef: Record<string, Record<string, unknown>> = {};
			await Promise.all([...grouped].map(async ([relationTo, ids]) => {
				const relCollection = getCollection(relationTo);
				if (!relCollection) return;
				const raw = populateOptions?.[relationTo] ?? relCollection.defaultPopulate;
				const select = relateSelect(relCollection, raw);
				let rows: Record<string, unknown>[];
				if (canRead) {
					rows = [];
					for (const id of ids) {
						const accessWhere = await canRead(relCollection, id);
						if (accessWhere === false) continue;
						const found = await db.list(relationTo, {
							where: { and: [{ id: { equals: id } }, accessWhere] },
							limit: 1,
							...(select ? { select } : {}),
						});
						rows.push(...found);
					}
				} else {
					rows = await db.list(relationTo, { where: { id: [...ids] }, ...(select ? { select } : {}) });
				}
				const childDepth = depth - 1;
				const resolvedRows = childDepth > 0 && rows.length > 0
					? await resolveLevel(relCollection, rows, childDepth, populateOptions, select, db, canRead)
					: rows;
				for (const row of stripHiddenFields(resolvedRows, relCollection)) {
					resolvedByRef[`${relationTo}:${String(row.id)}`] = row;
				}
			}));
			relationById[field.name] = resolvedByRef;
		}),
	);

	const uploadEffective = uploadFields(collection)
		.map((field) => ({
			field,
			depth: Math.min(remainingDepth, field.maxDepth ?? HARD_DEFAULT_MAX_DEPTH),
		}))
		.filter(({ depth }) => depth > 0)
		.filter(({ field }) => levelSelect === undefined || levelSelect.includes(field.name));

	const uploadById: Record<string, Record<string, Record<string, unknown>>> = {};
	await Promise.all(
		uploadEffective.map(async ({ field, depth }) => {
			const refs = docs.flatMap((doc) => uploadRefs(doc[field.name], field));
			const grouped = new Map<string, Set<string>>();
			for (const ref of refs) {
				if (!grouped.has(ref.relationTo)) grouped.set(ref.relationTo, new Set());
				grouped.get(ref.relationTo)!.add(ref.id);
			}
			const byTarget: Record<string, Record<string, Record<string, unknown>>> = {};
			await Promise.all([...grouped].map(async ([slug, ids]) => {
				const allowedTargets = Array.isArray(field.relationTo) ? field.relationTo : [field.relationTo];
				if (!allowedTargets.includes(slug)) return;
				const target = getCollection(slug);
				if (!target?.upload) return;
				const raw = populateOptions?.[slug] ?? target.defaultPopulate;
				const select = relateSelect(target, raw);
				const rows: Record<string, unknown>[] = [];
				if (canRead) {
					for (const id of ids) {
						const accessWhere = await canRead(target, id);
						if (accessWhere === false) continue;
						const access: Where = accessWhere;
						const found = await db.list(slug, {
							where: { and: [{ id: { equals: id } }, access] },
							limit: 1,
							...(select ? { select } : {}),
						});
						rows.push(...found);
					}
				} else {
					rows.push(...await db.list(slug, {
						where: { id: [...ids] },
						...(select ? { select } : {}),
					}));
				}
				const childDepth = depth - 1;
				const resolved = childDepth > 0 && rows.length > 0
					? await resolveLevel(target, rows, childDepth, populateOptions, select, db, canRead)
					: rows;
				byTarget[slug] = Object.fromEntries(
					stripHiddenFields(resolved, target).map((row) => [String(row.id), row]),
				);
			}));
			uploadById[field.name] = Object.fromEntries(
				Object.entries(byTarget).flatMap(([slug, values]) =>
					Object.entries(values).map(([id, doc]) => [`${slug}:${id}`, doc])),
			);
		}),
	);

	if (effective.length === 0 && uploadEffective.length === 0) return docs;
	return docs.map((doc) => {
		const hidden = new Set(hiddenFieldNames(collection));
		const out: Record<string, unknown> = {};
		for (const [key, value] of Object.entries(doc)) if (!hidden.has(key)) out[key] = value;
		for (const { field } of effective) {
			const map = relationById[field.name];
			const polymorphic = Array.isArray(field.relationTo);
			const resolved = relationshipRefs(doc[field.name], field).map(({ relationTo, id }) => {
				const targetDoc = map[`${relationTo}:${id}`];
				return targetDoc === undefined ? undefined : polymorphic ? { relationTo, value: targetDoc } : targetDoc;
			}).filter((ref) => ref !== undefined);
			if (field.hasMany) out[field.name] = resolved;
			else out[field.name] = resolved[0] ?? null;
		}
		for (const { field } of uploadEffective) {
			const map = uploadById[field.name] ?? {};
			const polymorphic = Array.isArray(field.relationTo);
			const resolved = uploadRefs(doc[field.name], field).map(({ relationTo, id }) => {
				const targetDoc = map[`${relationTo}:${id}`];
				return targetDoc === undefined ? undefined : polymorphic ? { relationTo, value: targetDoc } : targetDoc;
			}).filter((ref) => ref !== undefined);
			if (field.hasMany) out[field.name] = resolved;
			else out[field.name] = resolved[0] ?? null;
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
	/** Target collection read access. `false` omits the referenced document. */
	canRead?: (collection: Collection, id: string) => Promise<Where | false>;
}

export async function populate(
	collection: Collection | Global,
	docs: Record<string, unknown>[],
	depth: number,
	options: PopulateOptions = {},
	db: DatabaseAdapter = getDb(),
): Promise<Record<string, unknown>[]> {
	if (depth <= 0 || docs.length === 0) return docs;
	return resolveLevel(collection, docs, Math.min(depth, HARD_MAX_DEPTH), options.populate, options.select, db, options.canRead);
}
