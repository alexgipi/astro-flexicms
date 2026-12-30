import type { Collection, CollectionField, FlexiCmsConfig, Global } from './flexi';
import { getCollection, getFlexicmsConfig } from './collections';
import type { DatabaseAdapter, PopulateType, SelectType, Where } from '@flexicms/db';
import { collectRichTextBlocks, type RichTextDoc } from '@flexicms/richtext/server';
import { knownColumns, projectNestedDocs, resolveSelectColumns } from './select';
import { hiddenFieldNames, stripHiddenFields } from './auth/fields';
import { flattenContainerFields } from './layout';
import { addUploadURL, isUploadCollection } from './uploads/runtime';
import { resolveLocalizedDoc } from './localization/fields';
import type { LocaleResolution } from './localization/resolve';
import { resolveBlocks } from './flexi/blocks';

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

function populateFieldDepth(field: CollectionField, remainingDepth: number): number {
	if (field.type === 'relationship') {
		if (field.maxDepth === 0) return 0;
		return Math.min(remainingDepth, field.maxDepth ?? remainingDepth);
	}
	if (field.type === 'upload') {
		return Math.min(remainingDepth, field.maxDepth ?? HARD_DEFAULT_MAX_DEPTH);
	}
	return 0;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function childFields(field: CollectionField): CollectionField[] {
	return (field as CollectionField & { fields?: CollectionField[] }).fields ?? [];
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
	const resolvedByField = new Map<CollectionField, Record<string, Record<string, unknown>>>();
	const refsByField = new Map<CollectionField, Map<string, Set<string>>>();

	/**
	 * Recorre todo el árbol de fields (group, array, blocks y bloques embebidos
	 * de richText) para recoger las referencias de cada relationship/upload. El
	 * depth de la operación no se consume por entrar en un contenedor: solo al
	 * resolver el documento destino (`childDepth = depth - 1`).
	 */
	const walkFields = (
		fields: readonly CollectionField[],
		objects: Record<string, unknown>[],
		isRoot: boolean,
	): void => {
		for (const field of flattenContainerFields(fields)) {
			if (isRoot && levelSelect !== undefined && !levelSelect.includes(field.name)) continue;
			const depth = populateFieldDepth(field, remainingDepth);
			if (field.type === 'relationship' || field.type === 'upload') {
				if (depth <= 0 || !field.relationTo) continue;
				if (!resolvedByField.has(field)) resolvedByField.set(field, {});
				const fieldRefs = refsByField.get(field) ?? new Map<string, Set<string>>();
				for (const obj of objects) {
					const refs = field.type === 'relationship'
						? relationshipRefs(obj[field.name], field)
						: uploadRefs(obj[field.name], field);
					for (const ref of refs) {
						if (!fieldRefs.has(ref.relationTo)) fieldRefs.set(ref.relationTo, new Set());
						fieldRefs.get(ref.relationTo)!.add(ref.id);
					}
				}
				if (fieldRefs.size > 0) refsByField.set(field, fieldRefs);
				continue;
			}
			if (field.type === 'group') {
				const values: Record<string, unknown>[] = [];
				for (const obj of objects) {
					const value = obj[field.name];
					if (isPlainRecord(value)) values.push(value);
				}
				if (values.length > 0) walkFields(childFields(field), values, false);
				continue;
			}
			if (field.type === 'array') {
				const rows: Record<string, unknown>[] = [];
				for (const obj of objects) {
					const value = obj[field.name];
					if (!Array.isArray(value)) continue;
					for (const row of value) {
						if (isPlainRecord(row)) rows.push(row);
					}
				}
				if (rows.length > 0) walkFields(childFields(field), rows, false);
				continue;
			}
			if (field.type === 'blocks') {
				const blocks = resolveBlocks(field, config);
				const rowsByBlock = new Map<string, Record<string, unknown>[]>();
				for (const obj of objects) {
					const value = obj[field.name];
					if (!Array.isArray(value)) continue;
					for (const row of value) {
						if (!isPlainRecord(row)) continue;
						const slug = String(row.blockType ?? '');
						if (!blocks.some((block) => block.slug === slug)) continue;
						if (!rowsByBlock.has(slug)) rowsByBlock.set(slug, []);
						rowsByBlock.get(slug)!.push(row);
					}
				}
				for (const block of blocks) {
					const rows = rowsByBlock.get(block.slug);
					if (rows && rows.length > 0) walkFields(block.fields ?? [], rows, false);
				}
				continue;
			}
			if (field.type === 'richText') {
				const blocks = resolveBlocks(field, config);
				const bySlug = new Map(blocks.map((block) => [block.slug, block] as const));
				const attrsByBlock = new Map<string, Record<string, unknown>[]>();
				for (const obj of objects) {
					const value = obj[field.name];
					if (!isPlainRecord(value)) continue;
					for (const found of collectRichTextBlocks(value as unknown as RichTextDoc)) {
						const slug = String(found.attrs.blockType ?? '');
						if (!bySlug.has(slug)) continue;
						if (!attrsByBlock.has(slug)) attrsByBlock.set(slug, []);
						attrsByBlock.get(slug)!.push(found.attrs);
					}
				}
				for (const block of blocks) {
					const attrs = attrsByBlock.get(block.slug);
					if (attrs && attrs.length > 0) walkFields(block.fields ?? [], attrs, false);
				}
			}
		}
	};

	walkFields(collection.fields, docs, true);

	await Promise.all(
		[...resolvedByField].map(async ([field, resolvedByRef]) => {
			const fieldRefs = refsByField.get(field);
			const depth = populateFieldDepth(field, remainingDepth);
			if (!fieldRefs || depth <= 0) return;
			const params = { populateOptions, db, canRead, config, localization };

			if (field.type === 'relationship') {
				await Promise.all([...fieldRefs].map(async ([relationTo, ids]) => {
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
						? await resolveLevel(relCollection, rows, childDepth, params.populateOptions, select, params.db, params.canRead, params.config, params.localization)
						: rows;
					for (const row of await finalizeRelated(resolvedRows, relCollection, raw, force, config, localization)) {
						resolvedByRef[`${relationTo}:${String(row.id)}`] = row;
					}
				}));
				return;
			}

			if (field.type === 'upload') {
				await Promise.all([...fieldRefs].map(async ([slug, ids]) => {
					const allowedTargets: readonly string[] = Array.isArray(field.relationTo) ? field.relationTo : [field.relationTo];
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
						? await resolveLevel(target, rows, childDepth, params.populateOptions, select, params.db, params.canRead, params.config, params.localization)
						: rows;
					for (const row of await finalizeRelated(resolved, target, raw, force, config, localization)) {
						resolvedByRef[`${slug}:${String(row.id)}`] = row;
					}
				}));
			}
		}),
	);

	if (resolvedByField.size === 0) return docs;

	const transformRichText = (field: CollectionField, doc: Record<string, unknown>): Record<string, unknown> => {
		const bySlug = new Map(resolveBlocks(field, config).map((block) => [block.slug, block] as const));
		const visit = (value: unknown): unknown => {
			if (!isPlainRecord(value)) return value;
			const record = value;
			let next = record;
			let changed = false;
			if (Array.isArray(record.content)) {
				const original = record.content;
				const content = original.map(visit);
				if (content.some((item, index) => item !== original[index])) {
					next = { ...next, content };
					changed = true;
				}
			}
			if (record.type === 'flexiBlock' && isPlainRecord(record.attrs)) {
				const block = bySlug.get(String(record.attrs.blockType ?? ''));
				if (block) {
					next = { ...next, attrs: transformObject(block.fields ?? [], record.attrs, false) };
					changed = true;
				}
			}
			return changed ? next : record;
		};
		return visit(doc) as Record<string, unknown>;
	};

	const transformObject = (
		fields: readonly CollectionField[],
		obj: Record<string, unknown>,
		isRoot: boolean,
	): Record<string, unknown> => {
		const out: Record<string, unknown> = { ...obj };
		for (const field of flattenContainerFields(fields)) {
			if (isRoot && levelSelect !== undefined && !levelSelect.includes(field.name)) continue;
			const value = obj[field.name];
			if (field.type === 'relationship' || field.type === 'upload') {
				const map = resolvedByField.get(field);
				if (!map) continue;
				const polymorphic = Array.isArray(field.relationTo);
				const refs = field.type === 'relationship'
					? relationshipRefs(value, field)
					: uploadRefs(value, field);
				const resolved = refs.map(({ relationTo, id }) => {
					const targetDoc = map[`${relationTo}:${id}`];
					return targetDoc === undefined ? undefined : polymorphic ? { relationTo, value: targetDoc } : targetDoc;
				}).filter((ref) => ref !== undefined);
				if (field.hasMany) out[field.name] = resolved;
				else out[field.name] = resolved[0] ?? null;
				continue;
			}
			if (field.type === 'group') {
				if (isPlainRecord(value)) out[field.name] = transformObject(childFields(field), value, false);
				continue;
			}
			if (field.type === 'array') {
				if (Array.isArray(value)) {
					out[field.name] = value.map((row) => isPlainRecord(row)
						? transformObject(childFields(field), row, false)
						: row);
				}
				continue;
			}
			if (field.type === 'blocks') {
				if (Array.isArray(value)) {
					const bySlug = new Map(resolveBlocks(field, config).map((block) => [block.slug, block] as const));
					out[field.name] = value.map((row) => {
						if (!isPlainRecord(row)) return row;
						const block = bySlug.get(String(row.blockType ?? ''));
						return block ? transformObject(block.fields ?? [], row, false) : row;
					});
				}
				continue;
			}
			if (field.type === 'richText') {
				if (isPlainRecord(value)) out[field.name] = transformRichText(field, value);
			}
		}
		return out;
	};

	const hidden = new Set(hiddenFieldNames(collection));
	return docs.map((doc) => {
		const transformed = transformObject(collection.fields, doc, true);
		const out: Record<string, unknown> = {};
		for (const [key, value] of Object.entries(transformed)) if (!hidden.has(key)) out[key] = value;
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
	config: FlexiCmsConfig = getFlexicmsConfig(),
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
