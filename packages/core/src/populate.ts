import type { Collection, CollectionField, FlexiCmsConfig, Global } from './flexi';
import { flexicmsConfig, getCollection, getDb } from './collections';
import type { DatabaseAdapter, PopulateType, SelectType, Where } from '@flexicms/db';
import { knownColumns, projectNestedDocs, resolveSelectColumns } from './select';
import { hiddenFieldNames, stripHiddenFields } from './auth/fields';
import { flattenContainerFields, type FlattenedField } from './layout';
import { addUploadURL, isUploadCollection } from './uploads/runtime';
import { resolveLocalizedDoc } from './localization/fields';
import type { LocaleResolution } from './localization/resolve';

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

/**
 * Proyección de la fila relacionada antes de incrustarla: sub-claves de
 * `group`/`array`/`blocks` del `populate`/`defaultPopulate` (select R8) y `url`/`sizes`
 * de las colecciones `upload` (select R14 — sin `url` materializada el doc poblado
 * no es utilizable). `storageKey`/`storageAdapter` se van en `stripHiddenFields`.
 *
 * localization/spec R7: los docs relacionados se resuelven al mismo locale que
 * la operación padre (antes de proyectar, para que la proyección anidada trabaje
 * sobre valores ya localizados).
 */
async function finalizeRelated(
	rows: Record<string, unknown>[],
	target: Collection | Global,
	raw: SelectType | undefined,
	force: readonly string[],
	config: FlexiCmsConfig,
	localization?: LocaleResolution | null,
): Promise<Record<string, unknown>[]> {
	const resolved = localization
		? rows.map((row) => resolveLocalizedDoc(target, row, localization, config))
		: rows;
	const projected = projectNestedDocs(resolved, raw, target.fields, force);
	const withUrls = isUploadCollection(target as Collection)
		? await Promise.all(projected.map((row) => addUploadURL(target as Collection, row, config)))
		: projected;
	return stripHiddenFields(withUrls, target);
}

async function resolveLevel(
	collection: Collection | Global,
	docs: Record<string, unknown>[],
	remainingDepth: number,
	populateOptions: PopulateType | undefined,
	levelSelect: string[] | undefined,
	db: DatabaseAdapter,
	canRead: ((target: Collection, id: string) => Promise<Where | false>) | undefined,
	config: FlexiCmsConfig,
	localization?: LocaleResolution | null,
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
				const relCollection = getCollection(relationTo, config);
				if (!relCollection) return;
				const raw = populateOptions?.[relationTo] ?? relCollection.defaultPopulate;
				const { select, force } = relateSelect(relCollection, raw);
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
					? await resolveLevel(relCollection, rows, childDepth, populateOptions, select, db, canRead, config, localization)
					: rows;
				for (const row of await finalizeRelated(resolvedRows, relCollection, raw, force, config, localization)) {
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
				const target = getCollection(slug, config);
				if (!target?.upload) return;
				const raw = populateOptions?.[slug] ?? target.defaultPopulate;
				const { select, force } = relateSelect(target, raw);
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
					? await resolveLevel(target, rows, childDepth, populateOptions, select, db, canRead, config, localization)
					: rows;
				byTarget[slug] = Object.fromEntries(
					(await finalizeRelated(resolved, target, raw, force, config, localization)).map((row) => [String(row.id), row]),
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

/**
 * Campos forzados al poblar una colección. En `upload` se añade `filename`
 * (select R14): la `url` se deriva de `storageKey` + `filename`, así que sin él el
 * doc poblado no puede materializar su URL.
 */
function relateForceSelect(collection: Collection | Global): string[] {
	const declared = 'forceSelect' in collection ? (collection as Collection).forceSelect ?? [] : [];
	if (!isUploadCollection(collection as Collection)) return declared;
	return [...new Set([...declared, 'filename'])];
}

/** Columnas del doc relacionado + lista de forzados (para la proyección anidada). */
function relateSelect(
	collection: Collection | Global,
	raw: SelectType | undefined,
): { select: string[] | undefined; force: string[] } {
	const force = relateForceSelect(collection);
	const base = raw ?? collection.defaultPopulate;
	return { select: resolveSelectColumns(knownColumns(collection), base, force), force };
}

export interface PopulateOptions {
	populate?: PopulateType;
	select?: string[];
	/** Target collection read access. `false` omits the referenced document. */
	canRead?: (collection: Collection, id: string) => Promise<Where | false>;
	/** Resolución de locale aplicada a los docs relacionados incrustados (localization/spec R7). */
	localization?: LocaleResolution | null;
}

export async function populate(
	collection: Collection | Global,
	docs: Record<string, unknown>[],
	depth: number,
	options: PopulateOptions,
	db: DatabaseAdapter | undefined,
	config: FlexiCmsConfig,
): Promise<Record<string, unknown>[]> {
	if (depth <= 0 || docs.length === 0) return docs;
	return resolveLevel(
		collection,
		docs,
		Math.min(depth, HARD_MAX_DEPTH),
		options.populate,
		options.select,
		db ?? config.db,
		options.canRead,
		config,
		options.localization,
	);
}
