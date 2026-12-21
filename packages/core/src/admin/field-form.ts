import { collectRichTextBlocks } from '@flexicms/richtext/server';
import type { CollectionField, ValidateContext } from '../flexi/types';
import { isSerializedFieldFunction, rehydrateFieldFunction } from '../flexi/field-functions';
import type { SerializedFieldFunction } from '../flexi/field-functions';
import { formatFieldLabel, resolveConfiguredLabel } from '../flexi/labels';
import { defaultValidateType } from '../validation';
import type { FormBlocksMeta, FormFieldMeta, FormTabsMeta } from './form-meta';
import { rowId, rowKey } from './path';
import { resolveBlocks } from '../flexi/blocks';

function isValidRowId(value: unknown): value is string {
	return typeof value === 'string' && value.trim() !== '';
}

function normalizedRowId(value: unknown): string {
	return isValidRowId(value) ? value : rowId();
}

/** Divide el árbol raíz en columnas visuales sin aplanar ni reordenar contenedores. */
export function partitionFormFieldsByPosition(fields: readonly FormFieldMeta[]): {
	mainFields: FormFieldMeta[];
	sidebarFields: FormFieldMeta[];
} {
	const mainFields: FormFieldMeta[] = [];
	const sidebarFields: FormFieldMeta[] = [];
	for (const field of fields) {
		if (field.position === 'sidebar') sidebarFields.push(field);
		else mainFields.push(field);
	}
	return { mainFields, sidebarFields };
}

/** Formateo de defaults compartido por los formularios del Admin. */
export interface DraftFmt {
	stringify(def: unknown): string;
	resolveDefault(def: unknown): string;
}

/** `name` de un campo del árbol; los contenedores visuales pueden no tenerlo. */
const fieldName = (f: CollectionField | FormFieldMeta): string => (f as { name?: string }).name ?? '';

export function isContainerMeta(f: FormFieldMeta): boolean {
	return f.type === 'row' || f.type === 'collapsible' || f.type === 'tabs' || (f.type === 'group' && !f.name);
}

/** Meta `group` sintética de una tab con `name` (tabs/spec R1.3): misma persistencia que `group`. */
function groupMetaFromTab(tab: FormTabsMeta): FormFieldMeta {
	return {
		name: tab.name as string,
		type: 'group',
		label: tab.label,
		fields: tab.fields ?? [],
		required: false,
		allowedCreate: true,
		allowedUpdate: true,
		allowedRead: true,
	};
}

/**
 * Expande los contenedores transparentes de un nivel (par espejo de
 * `flattenContainerFields` pero sobre metas de formulario):
 * - `row`/`collapsible`/`group` sin `name` → sus `fields` quedan planos en el mismo nivel;
 * - `tabs` → tab con `name` se emite como `group` sintético; sin `name`, sus hijos quedan planos.
 *
 * Los campos `ui` se descartan: son solo-presentación y no producen valor (ui/spec R1.1).
 *
 * Se usa en datos (draft/serialize/validate/blanks) para que los hijos de un layout
 * se traten como campos del contenedor padre. La UI (FieldRenderer) sigue usando los
 * contenedores como nodos de presentación.
 */
export function effectiveFields(fields: readonly (CollectionField | FormFieldMeta)[]): FormFieldMeta[] {
	const out: FormFieldMeta[] = [];
	for (const f of fields) {
		const meta = f as FormFieldMeta;
		if (meta.type === 'row' || meta.type === 'collapsible' || (meta.type === 'group' && !meta.name)) {
			out.push(...effectiveFields((meta as { fields?: (CollectionField | FormFieldMeta)[] }).fields ?? []));
		} else if (meta.type === 'tabs') {
			for (const tab of (meta as { tabs?: FormTabsMeta[] }).tabs ?? []) {
				if (tab.name) out.push(groupMetaFromTab(tab));
				else out.push(...effectiveFields(tab.fields ?? []));
			}
		} else if (meta.type === 'ui') {
			continue;
		} else {
			out.push(meta);
		}
	}
	return out;
}

/**
 * Datos que ve el `label` dinámico de un `collapsible`: solo el contenido del
 * collapsible (los campos declarados dentro de él, aplanando contenedores
 * transparentes), extraídos del objeto padre (`sibling`), nunca el documento
 * completo. Los grupos/tabs con `name` se incluyen como su clave en ese padre.
 */
export function collapsibleContentData(
	fields: readonly FormFieldMeta[] | undefined,
	holder: Record<string, unknown> | null | undefined,
): Record<string, unknown> {
	const source = holder ?? {};
	const content: Record<string, unknown> = {};
	for (const nested of effectiveFields(fields ?? [])) {
		if (!nested.name) continue;
		content[nested.name] = source[nested.name];
	}
	return content;
}

/** `true` si el campo es un contenedor visual sin valor propio. */
function isUnnamedLayout(f: CollectionField | FormFieldMeta): boolean {
	const field = f as { type?: string; name?: string };
	return field.type === 'row' || field.type === 'collapsible' || field.type === 'tabs' || (field.type === 'group' && !field.name);
}

export function formatDatetime(value: unknown): string {
	if (value === null || value === undefined) return '';
	const d = new Date(value as string | number);
	if (Number.isNaN(d.getTime())) return '';
	const s = d.toISOString();
	return s.length >= 16 ? s.slice(0, 16) : s;
}

function referenceId(value: unknown): string | null {
	if (value === null || value === undefined || value === '') return null;
	if (typeof value === 'object' && !Array.isArray(value)) {
		const id = (value as Record<string, unknown>).id;
		return id === null || id === undefined || id === '' ? null : String(id);
	}
	return String(value);
}

function formatRelationshipDraft(field: CollectionField | FormFieldMeta, value: unknown): unknown {
	const polymorphic = Array.isArray(field.relationTo);
	const normalize = (item: unknown): unknown => {
		if (polymorphic) {
			if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
			const ref = item as Record<string, unknown>;
			const id = referenceId(ref.value);
			return typeof ref.relationTo === 'string' && id ? { relationTo: ref.relationTo, value: id } : null;
		}
		return referenceId(item) ?? '';
	};
	if (field.hasMany) return Array.isArray(value) ? value.map(normalize).filter((item) => item !== null && item !== '') : [];
	if (value === null || value === undefined || value === '') return polymorphic ? null : '';
	return normalize(value);
}

function serializeRelationshipDraft(field: CollectionField | FormFieldMeta, value: unknown): unknown {
	const polymorphic = Array.isArray(field.relationTo);
	const normalize = (item: unknown): unknown => {
		if (polymorphic) {
			if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
			const ref = item as Record<string, unknown>;
			const id = referenceId(ref.value);
			return typeof ref.relationTo === 'string' && id ? { relationTo: ref.relationTo, value: id } : null;
		}
		return referenceId(item);
	};
	if (field.hasMany) return Array.isArray(value) ? value.map(normalize).filter((item) => item !== null) : [];
	if (value === null || value === undefined || value === '') return null;
	return normalize(value);
}

function uploadRefId(value: unknown): string | null {
	if (typeof value === 'string' && value !== '') return value;
	if (value && typeof value === 'object' && !Array.isArray(value)) {
		const id = (value as Record<string, unknown>).id;
		return id === null || id === undefined || id === '' ? null : String(id);
	}
	return null;
}

function formatUploadDraft(field: CollectionField | FormFieldMeta, value: unknown): unknown {
	const polymorphic = Array.isArray(field.relationTo);
	const normalize = (item: unknown): unknown => {
		if (polymorphic) {
			if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
			const ref = item as Record<string, unknown>;
			const relationTo = ref.relationTo;
			const id = uploadRefId(ref.value);
			return typeof relationTo === 'string' && id ? { relationTo, value: id } : null;
		}
		return uploadRefId(item) ?? '';
	};
	if (field.hasMany) return Array.isArray(value) ? value.map(normalize).filter((item) => item !== null && item !== '') : [];
	if (value === null || value === undefined || value === '') return polymorphic ? null : '';
	return normalize(value);
}

function serializeUploadDraft(field: CollectionField | FormFieldMeta, value: unknown): unknown {
	const polymorphic = Array.isArray(field.relationTo);
	const normalize = (item: unknown): unknown => {
		if (polymorphic) {
			if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
			const ref = item as Record<string, unknown>;
			const id = uploadRefId(ref.value);
			return typeof ref.relationTo === 'string' && id ? { relationTo: ref.relationTo, value: id } : null;
		}
		return uploadRefId(item);
	};
	if (field.hasMany) return Array.isArray(value) ? value.map(normalize).filter((item) => item !== null) : [];
	if (value === null || value === undefined || value === '') return null;
	return normalize(value);
}

interface RichTextBlockMeta {
	slug: string;
	fields?: (CollectionField | FormFieldMeta)[];
	disableBlockName?: boolean;
}

/**
 * Recorre el documento richText (también nodos anidados en `content`) y
 * transforma los `attrs` de cada `flexiBlock` según la meta de su bloque.
 * El editor persiste el bloque como atributos con el shape de una fila de
 * `blocks`; sus campos relationship/upload deben normalizarse igual que los de
 * una fila suelta (draft → IDs; save → IDs/refs, nunca el doc populado).
 */
function mapRichTextBlocks(
	field: CollectionField | FormFieldMeta,
	value: unknown,
	transformAttrs: (block: RichTextBlockMeta, attrs: Record<string, unknown>) => Record<string, unknown>,
): unknown {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
	const blocks = resolveBlocks(field as CollectionField) as unknown as RichTextBlockMeta[];
	if (blocks.length === 0) return value;
	const bySlug = new Map(blocks.map((block) => [block.slug, block] as const));
	const visit = (node: unknown): unknown => {
		if (!node || typeof node !== 'object' || Array.isArray(node)) return node;
		const record = node as Record<string, unknown>;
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
		if (record.type === 'flexiBlock' && record.attrs && typeof record.attrs === 'object' && !Array.isArray(record.attrs)) {
			const attrs = record.attrs as Record<string, unknown>;
			const block = bySlug.get(String(attrs.blockType ?? ''));
			if (block) {
				const nextAttrs = transformAttrs(block, attrs);
				if (nextAttrs !== attrs) {
					next = { ...next, attrs: nextAttrs };
					changed = true;
				}
			}
		}
		return changed ? next : record;
	};
	return visit(value);
}

export function jsonDraftValue(value: unknown): string {
	if (value === null || value === undefined || value === '') return '';
	if (typeof value === 'string') return value;
	try {
		return JSON.stringify(value, null, 2);
	} catch {
		return String(value);
	}
}

function resolveRawDefaultValue(value: unknown): unknown {
	if (isSerializedFieldFunction(value)) {
		return rehydrateFieldFunction<() => unknown>(value)?.() ?? undefined;
	}
	return value;
}

/** Normaliza un `defaultValue` de `point` ([lng,lat] o {lon,lat}) a `[lng, lat]`; `null` si no es válido. */
function normalizePointDefault(value: unknown): [number, number] | null {
	const raw = Array.isArray(value)
		? value
		: value !== null && typeof value === 'object'
			? [Number((value as Record<string, unknown>).lng ?? (value as Record<string, unknown>).lon), Number((value as Record<string, unknown>).lat)]
			: null;
	if (raw === null || raw.length !== 2) return null;
	const lng = Number(raw[0]);
	const lat = Number(raw[1]);
	return Number.isFinite(lng) && Number.isFinite(lat) ? [lng, lat] : null;
}

/** Valor draft formateado de un campo (`false`, `''`, datetime-local, comma IDs, …). */
export function formatDraftValue(
	field: CollectionField | FormFieldMeta,
	raw: unknown,
	mode: 'create' | 'edit',
	fmt: DraftFmt,
	applyDefaults: boolean = mode === 'create',
): unknown {
	if ((field as { kind?: 'password' }).kind === 'password') return '';
	switch (field.type) {
		case 'array': {
			const arrayField = field as { fields?: (CollectionField | FormFieldMeta)[] };
			const rows = Array.isArray(raw) ? raw : [];
			return rows
				.map((row) => formatArrayRow(arrayField, row, mode, fmt, applyDefaults))
				.filter((row) => row !== null);
		}
		case 'group': {
			if (!fieldName(field)) return undefined;
			const groupField = field as { fields?: (CollectionField | FormFieldMeta)[] };
			const obj =
				raw !== null && typeof raw === 'object' && !Array.isArray(raw)
					? (raw as Record<string, unknown>)
					: {};
			const out: Record<string, unknown> = {};
			for (const nested of effectiveFields(groupField.fields ?? [])) {
				const name = fieldName(nested);
				out[name] = formatDraftValue(nested, obj[name], mode, fmt, applyDefaults);
			}
			return out;
		}
		case 'blocks': {
			const blocksField = field as { blocks?: Array<{ slug: string; fields: (CollectionField | FormFieldMeta)[]; disableBlockName?: boolean; label?: string }> };
			const rows = Array.isArray(raw) ? raw : [];
			return rows
				.map((row) => formatBlockRow(blocksField, row, mode, fmt, applyDefaults))
				.filter((row) => row !== null);
		}
		case 'checkbox':
			return Boolean(raw);
		case 'point': {
			if (Array.isArray(raw) && raw.length === 2) {
				const lng = Number(raw[0]);
				const lat = Number(raw[1]);
				if (Number.isFinite(lng) && Number.isFinite(lat)) return [lng, lat];
			}
			if (raw !== null && typeof raw === 'object') {
				const obj = raw as Record<string, unknown>;
				const lng = Number(obj.lng ?? obj.lon);
				const lat = Number(obj.lat);
				if (Number.isFinite(lng) && Number.isFinite(lat)) return [lng, lat];
			}
			if (applyDefaults && field.defaultValue !== undefined && field.defaultValue !== null) {
				const def = normalizePointDefault(field.defaultValue);
				if (def) return def;
			}
			return null;
		}
		case 'date':
			return formatDatetime(raw);
		case 'relationship':
			return formatRelationshipDraft(field, raw);
		case 'upload':
			return formatUploadDraft(field, raw);
		case 'join':
			// fields/join admin R5: campo virtual read-only; el valor ya es
			// `{docs,hasNextPage,totalDocs?}` (Svelte no lo puede tocar).
			return raw === null || raw === undefined ? undefined : raw;
		case 'select': {
			const defaultValue =
				field.defaultValue !== undefined && field.defaultValue !== null
					? resolveRawDefaultValue(field.defaultValue)
					: undefined;
			if (field.hasMany === true) {
				if (Array.isArray(raw) && raw.length > 0) return raw.map((v) => String(v));
				if (raw === null || raw === undefined || raw === '' || (Array.isArray(raw) && raw.length === 0)) {
					if (Array.isArray(defaultValue)) return defaultValue.map((v) => String(v));
					if (defaultValue === null || defaultValue === undefined || defaultValue === '') return [];
					return [String(defaultValue)];
				}
				return [String(raw)];
			}
			if (raw === null || raw === undefined || raw === '') {
				return defaultValue === null || defaultValue === undefined || defaultValue === ''
					? ''
					: String(defaultValue);
			}
			return String(raw);
		}
		case 'json': {
			const value =
				raw === null || raw === undefined || raw === ''
					? applyDefaults && field.defaultValue !== undefined
						? fmt.resolveDefault(field.defaultValue)
						: ''
					: raw;
			return jsonDraftValue(value);
		}
		case 'richText':
			return raw === null || raw === undefined
				? raw ?? null
				: mapRichTextBlocks(field, raw, (block, attrs) => {
						const out: Record<string, unknown> = { ...attrs, id: normalizedRowId(attrs.id) };
						for (const nested of effectiveFields(block.fields ?? [])) {
							const name = fieldName(nested);
							if (name === '_key' || name === 'blockType' || name === 'blockName') continue;
							out[name] = formatDraftValue(nested, attrs[name], mode, fmt, applyDefaults);
						}
						return out;
					});
		default:
			if (raw === null || raw === undefined || raw === '') {
				return applyDefaults && field.defaultValue !== undefined
					? fmt.resolveDefault(field.defaultValue)
					: '';
			}
			return String(raw);
	}
}

/**
 * Preserves ephemeral Admin row keys while reconciling a formatted server
 * snapshot into the current draft. Autosave responses may contain values
 * transformed by hooks; keeping these keys prevents array/block inputs from
 * remounting when those values are applied to the active form.
 */
export function preserveDraftKeys(
	field: CollectionField | FormFieldMeta,
	previous: unknown,
	next: unknown,
): unknown {
	if (field.type === 'group') {
		if (!fieldName(field)) return undefined;
		if (!isDraftRecord(previous) || !isDraftRecord(next)) return next;
		const reconciled = { ...next };
		for (const nested of effectiveFields(field.fields ?? [])) {
			const name = fieldName(nested);
			reconciled[name] = preserveDraftKeys(nested, previous[name], next[name]);
		}
		return reconciled;
	}

	if (field.type === 'array') {
		if (!Array.isArray(next)) return next;
		const previousRows = Array.isArray(previous) ? previous : [];
		const nestedFields = effectiveFields(field.fields ?? []);
		return next.map((row, index) => reconcileDraftRow(previousRows[index], row, nestedFields));
	}

	if (field.type === 'blocks') {
		if (!Array.isArray(next)) return next;
		const previousRows = Array.isArray(previous) ? previous : [];
		const blocksField = field as FormFieldMeta & {
			blocks?: Array<{ slug: string; fields: (CollectionField | FormFieldMeta)[] }>;
		};
		return next.map((row, index) => {
			const previousRow = previousRows[index];
			if (!isDraftRecord(row)) return row;
			const previousBlock = isDraftRecord(previousRow) ? previousRow : undefined;
			const block = blocksField.blocks?.find((candidate) => candidate.slug === String(row.blockType ?? ''));
			const sameBlockType = previousBlock?.blockType === row.blockType;
			const reconciled: Record<string, unknown> = { ...row };
			if (sameBlockType && typeof previousBlock?._key === 'string') {
				reconciled._key = previousBlock._key;
			}
			if (!isValidRowId(reconciled.id) && isValidRowId(previousBlock?.id)) {
				reconciled.id = previousBlock.id;
			}
			for (const nested of effectiveFields(block?.fields ?? [])) {
				const name = fieldName(nested);
				reconciled[name] = preserveDraftKeys(
					nested,
					previousBlock?.[name],
					row[name],
				);
			}
			return reconciled;
		});
	}

	return next;
}

function reconcileDraftRow(
	previousRow: unknown,
	row: unknown,
	nestedFields: readonly FormFieldMeta[],
): unknown {
	if (!isDraftRecord(row)) return row;
	const previous = isDraftRecord(previousRow) ? previousRow : undefined;
	const reconciled: Record<string, unknown> = { ...row };
	if (typeof previous?._key === 'string') reconciled._key = previous._key;
	if (!isValidRowId(reconciled.id) && isValidRowId(previous?.id)) reconciled.id = previous.id;
	for (const nested of nestedFields) {
		const name = fieldName(nested);
		reconciled[name] = preserveDraftKeys(nested, previous?.[name], row[name]);
	}
	return reconciled;
}

function isDraftRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Regenera los `id` de todas las filas anidadas (array, blocks y bloques
 * embebidos de richText) dentro de `container`. Se usa al duplicar o pegar una
 * fila para que la copia no comparta IDs con el original.
 */
export function refreshNestedRowIds(
	fields: readonly (CollectionField | FormFieldMeta)[],
	container: Record<string, unknown>,
): void {
	for (const field of effectiveFields(fields)) {
		const name = fieldName(field);
		if (!name || !Object.hasOwn(container, name)) continue;
		const value = container[name];
		if (value === null || value === undefined) continue;
		if (field.type === 'array') {
			if (!Array.isArray(value)) continue;
			const nestedFields = (field as { fields?: (CollectionField | FormFieldMeta)[] }).fields ?? [];
			for (const row of value) {
				if (!isDraftRecord(row)) continue;
				row.id = rowId();
				refreshNestedRowIds(nestedFields, row);
			}
			continue;
		}
		if (field.type === 'blocks') {
			if (!Array.isArray(value)) continue;
			const blocks = (field as FormFieldMeta).blocks ?? [];
			for (const row of value) {
				if (!isDraftRecord(row)) continue;
				row.id = rowId();
				const block = blocks.find((candidate) => candidate.slug === String(row.blockType ?? ''));
				if (block) refreshNestedRowIds(block.fields ?? [], row);
			}
			continue;
		}
		if (field.type === 'richText') {
			refreshRichTextRowIds((field as FormFieldMeta).blocks ?? [], value);
			continue;
		}
		if (field.type === 'group' && isDraftRecord(value)) {
			refreshNestedRowIds((field as { fields?: (CollectionField | FormFieldMeta)[] }).fields ?? [], value);
		}
	}
}

function refreshRichTextRowIds(blocks: readonly FormBlocksMeta[], node: unknown): void {
	if (Array.isArray(node)) {
		for (const item of node) refreshRichTextRowIds(blocks, item);
		return;
	}
	if (!isDraftRecord(node)) return;
	if (node.type === 'flexiBlock' && isDraftRecord(node.attrs)) {
		const attrs = node.attrs;
		attrs.id = rowId();
		const block = blocks.find((candidate) => candidate.slug === String(attrs.blockType ?? ''));
		if (block) refreshNestedRowIds(block.fields, attrs);
	}
	if (Array.isArray(node.content)) {
		for (const child of node.content) refreshRichTextRowIds(blocks, child);
	}
}

function formatArrayRow(
	field: { fields?: (CollectionField | FormFieldMeta)[] },
	row: unknown,
	mode: 'create' | 'edit',
	fmt: DraftFmt,
	applyDefaults: boolean,
): Record<string, unknown> | null {
	if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
	const source = row as Record<string, unknown>;
	const out: Record<string, unknown> = { id: normalizedRowId(source.id), _key: (source._key as string) ?? rowKey() };
	for (const nested of effectiveFields(field.fields ?? [])) {
		const name = fieldName(nested);
		out[name] = formatDraftValue(nested, source[name], mode, fmt, applyDefaults);
	}
	return out;
}

function formatBlockRow(
	field: { blocks?: Array<{ slug: string; fields: (CollectionField | FormFieldMeta)[]; disableBlockName?: boolean; label?: string }> },
	row: unknown,
	mode: 'create' | 'edit',
	fmt: DraftFmt,
	applyDefaults: boolean,
): Record<string, unknown> | null {
	if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
	const source = row as Record<string, unknown>;
	const out: Record<string, unknown> = { id: normalizedRowId(source.id), _key: (source._key as string) ?? rowKey() };
	const blockType = source.blockType;
	const block = (field.blocks ?? []).find((b) => b.slug === String(blockType ?? ''));
	for (const nested of effectiveFields(block?.fields ?? [])) {
		const name = fieldName(nested);
		out[name] = formatDraftValue(nested, source[name], mode, fmt, applyDefaults);
	}
	out[blockType === undefined || blockType === null ? '' : 'blockType'] =
		blockType === undefined || blockType === null ? '' : String(blockType);
	if (!block?.disableBlockName) {
		out.blockName = source.blockName === undefined ? '' : String(source.blockName);
	}
	return out;
}

/** Serializa el valor draft hacia el body de API (espejo de `castField` server). */
export function serializeDraftValue(field: CollectionField | FormFieldMeta, raw: unknown): unknown {
	switch (field.type) {
		case 'array': {
			const arrayField = field as { fields?: (CollectionField | FormFieldMeta)[] };
			if (!Array.isArray(raw)) return [];
			return raw
				.map((row) => serializeArrayRow(arrayField, row))
				.filter((row) => row !== null);
		}
		case 'group': {
			if (!fieldName(field)) return undefined;
			const groupField = field as { fields?: (CollectionField | FormFieldMeta)[] };
			if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
			const source = raw as Record<string, unknown>;
const out: Record<string, unknown> = {};
			for (const nested of effectiveFields(groupField.fields ?? [])) {
				const name = fieldName(nested);
				if (name === '_key') continue;
				if (source[name] === undefined) continue;
				out[name] = serializeDraftValue(nested, source[name]);
			}
			return out;
		}
		case 'blocks': {
			const blocksField = field as { blocks?: Array<{ slug: string; fields: (CollectionField | FormFieldMeta)[]; disableBlockName?: boolean; label?: string }> };
			if (!Array.isArray(raw)) return [];
			return raw
				.map((row) => serializeBlockRow(blocksField, row))
				.filter((row) => row !== null);
		}
		case 'checkbox':
			return Boolean(raw);
		case 'number':
			return raw === '' || raw === null || raw === undefined ? null : Number(raw);
		case 'point': {
			if (raw === null || raw === undefined || raw === '') return null;
			const rawPoint = Array.isArray(raw)
				? raw
				: typeof raw === 'object'
					? [Number((raw as Record<string, unknown>).lng ?? (raw as Record<string, unknown>).lon), Number((raw as Record<string, unknown>).lat)]
					: null;
			if (rawPoint === null || rawPoint.length !== 2) return null;
			const lng = Number(rawPoint[0]);
			const lat = Number(rawPoint[1]);
			return Number.isFinite(lng) && Number.isFinite(lat) ? [lng, lat] : null;
		}
		case 'date': {
			if (raw === '' || raw === null || raw === undefined) return null;
			const date = new Date(String(raw));
			return Number.isNaN(date.getTime()) ? null : date.toISOString();
		}
		case 'relationship':
			return serializeRelationshipDraft(field, raw);
		case 'upload':
			return serializeUploadDraft(field, raw);
		case 'join':
			// fields/join admin R5: nunca se envía al servidor (campo virtual).
			return undefined;
		case 'select':
			if (field.hasMany === true) {
				return Array.isArray(raw)
					? raw.map((v) => String(v)).filter((s) => s.length > 0)
					: [];
			}
			return raw === '' || raw === null || raw === undefined ? null : String(raw);
		case 'json': {
			const text = String(raw ?? '').trim();
			if (text === '') return null;
			try {
				return JSON.parse(text);
			} catch {
				return text;
			}
		}
		case 'richText':
			if (raw === null || raw === undefined) return null;
			return mapRichTextBlocks(field, raw, (block, attrs) => {
				const out: Record<string, unknown> = { ...attrs, id: normalizedRowId(attrs.id) };
				for (const nested of effectiveFields(block.fields ?? [])) {
					const name = fieldName(nested);
					if (name === '_key' || name === 'blockType' || name === 'blockName') continue;
					if (attrs[name] === undefined) continue;
					out[name] = serializeDraftValue(nested, attrs[name]);
				}
				return out;
			});
		default:
			return String(raw ?? '');
	}
}

function serializeArrayRow(
	field: { fields?: (CollectionField | FormFieldMeta)[] },
	row: unknown,
): Record<string, unknown> | null {
	if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
	const source = row as Record<string, unknown>;
	const out: Record<string, unknown> = { id: normalizedRowId(source.id) };
	for (const nested of effectiveFields(field.fields ?? [])) {
		const name = fieldName(nested);
		if (name === '_key') continue;
		if (source[name] === undefined) continue;
		out[name] = serializeDraftValue(nested, source[name]);
	}
	return out;
}

function serializeBlockRow(
	field: { blocks?: Array<{ slug: string; fields: (CollectionField | FormFieldMeta)[]; disableBlockName?: boolean; label?: string }> },
	row: unknown,
): Record<string, unknown> | null {
	if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
	const source = row as Record<string, unknown>;
	const out: Record<string, unknown> = { id: normalizedRowId(source.id) };
	const blockType = String(source.blockType ?? '');
	const block = (field.blocks ?? []).find((b) => b.slug === blockType);
	if (blockType !== '') out.blockType = blockType;
	if (!block?.disableBlockName && source.blockName !== undefined && String(source.blockName) !== '') {
		out.blockName = String(source.blockName);
	}
	if (block) {
		for (const nested of effectiveFields(block.fields)) {
			const name = fieldName(nested);
			if (name === '_key' || name === 'blockType' || name === 'blockName') continue;
			if (source[name] === undefined) continue;
			out[name] = serializeDraftValue(nested, source[name]);
		}
	} else {
		for (const [key, value] of Object.entries(source)) {
			if (key === '_key' || key === 'blockType' || key === 'blockName') continue;
			out[key] = value;
		}
	}
	return out;
}

/** Evalúa `admin.condition` con `data`/`siblingData` (R4); `true` si no hay condición. */
export function evalFieldCondition(
	field: { condition?: SerializedFieldFunction | null },
	root: Record<string, unknown>,
	sibling: Record<string, unknown>,
	operation: 'create' | 'update',
	path: string,
): boolean {
	if (!field.condition) return true;
	const fn = rehydrateFieldFunction<
		(data: Record<string, unknown>, siblingData: Record<string, unknown>, options?: unknown) => boolean
	>(field.condition);
	if (!fn) return true;
	try {
		return Boolean(fn(root, sibling, { operation, path, user: null }));
	} catch {
		return true;
	}
}

export interface CollectErrorsArgs {
	mode: 'create' | 'edit';
	id?: unknown;
	root: Record<string, unknown>;
	event?: 'onChange' | 'submit';
}

/** Valida un campo (default de tipo + custom serializada) con `ctx` por path. */
export function validateFieldMeta(
	field: CollectionField | FormFieldMeta,
	value: unknown,
	path: string,
	args: CollectErrorsArgs,
	sibling: Record<string, unknown>,
): string | undefined {
	if (field.type === 'group' && !fieldName(field)) return undefined;
	const ctx: ValidateContext = {
		data: args.root,
		siblingData: sibling,
		operation: args.mode === 'create' ? 'create' : 'update',
		path,
		id: (args.id === null || args.id === undefined ? undefined : args.id) as string | number,
		event: args.event,
	};
	if (field.validate) {
		const fn = rehydrateFieldFunction<(
			value: unknown,
			ctx: ValidateContext,
		) => true | string>(field.validate);
		if (fn) {
			try {
				const result = fn(value, ctx);
				return result === true ? undefined : typeof result === 'string' ? result : undefined;
			} catch {
				return undefined;
			}
		}
	}
	const result = defaultValidateType(field as CollectionField, value);
	return result === true ? undefined : result;
}

/**
 * Valida los campos de los bloques embebidos (`flexiBlock`) de un `richText`
 * con las mismas reglas que una fila de `blocks`. El path de cada campo es
 * `<path>.block.<indicesNodo>.<campo>`, donde los índices (0-based en cada
 * nivel) son los del nodo dentro del `content` del richText: cuentan todos los
 * nodos (párrafos, listas, headings…), no solo bloques. Un bloque top-level en
 * el nodo 3 tiene path `...block.2.campo`; uno anidado en `...block.2.0.campo`.
 */
export function collectRichTextBlockErrors(
	field: CollectionField | FormFieldMeta,
	value: unknown,
	path: string,
	args: CollectErrorsArgs,
): Record<string, string> {
	const errors: Record<string, string> = {};
	if (!value || typeof value !== 'object' || Array.isArray(value)) return errors;
	const blocks = (field as FormFieldMeta).blocks ?? [];
	if (blocks.length === 0) return errors;
	const found = collectRichTextBlocks(value as { type: 'doc'; content?: unknown[] });
	for (const entry of found) {
		const block = blocks.find((b) => b.slug === String(entry.attrs.blockType ?? ''));
		if (!block) continue;
		walkFields(block.fields, entry.attrs, `${path}.block.${entry.nodePath.join('.')}`, args, errors);
	}
	return errors;
}

/**
 * Recorre el árbol de campos (arrays recursivamente) validando por path
 * (`gallery`, `gallery.0.url`). Devuelve `Record<path, mensaje>`.
 */
export function collectErrors(
	fields: readonly FormFieldMeta[],
	data: Record<string, unknown>,
	args: CollectErrorsArgs,
): Record<string, string> {
	const errors: Record<string, string> = {};
	walkFields(fields, data, '', args, errors);
	return errors;
}

/** Extract field-path validation errors returned by a REST write response. */
export function validationFieldErrorsFromResponse(value: unknown): Record<string, string> {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
	const rawErrors = (value as Record<string, unknown>).errors;
	if (!Array.isArray(rawErrors)) return {};
	const fieldErrors: Record<string, string> = {};
	for (const item of rawErrors) {
		if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
		const { field, message } = item as Record<string, unknown>;
		if (typeof field === 'string' && field !== '' && typeof message === 'string') {
			fieldErrors[field] = message;
		}
	}
	return fieldErrors;
}

function walkFields(
	fields: readonly FormFieldMeta[],
	holder: Record<string, unknown>,
	parentPath: string,
	args: CollectErrorsArgs,
	out: Record<string, string>,
): void {
	for (const field of fields) {
		// Contenedores de layout: transparentes a datos (sus hijos viven en el
		// mismo `holder` a menos que la tab tenga `name`). Paths del padre.
		if (field.type === 'row' || field.type === 'collapsible' || (field.type === 'group' && !field.name)) {
			walkFields(field.fields ?? [], holder, parentPath, args, out);
			continue;
		}
		if (field.type === 'tabs') {
			for (const tab of field.tabs ?? []) {
				if (tab.condition && !evalFieldCondition({ condition: tab.condition }, args.root, holder, args.mode === 'create' ? 'create' : 'update', parentPath)) {
					continue;
				}
				if (tab.name) {
					const tabValue = holder[tab.name];
					if (tabValue && typeof tabValue === 'object' && !Array.isArray(tabValue)) {
						const tabPath = parentPath ? `${parentPath}.${tab.name}` : tab.name;
						walkFields(tab.fields ?? [], tabValue as Record<string, unknown>, tabPath, args, out);
					}
				} else {
					walkFields(tab.fields ?? [], holder, parentPath, args, out);
				}
			}
			continue;
		}
		const path = parentPath ? `${parentPath}.${field.name}` : field.name;
		if (
			!evalFieldCondition(field, args.root, holder, args.mode === 'create' ? 'create' : 'update', path)
		) {
			continue;
		}
		const value = holder[field.name];
		const err = validateFieldMeta(field, value, path, args, holder);
		if (err) out[path] = err;
		if (field.type === 'array' && Array.isArray(value)) {
			value.forEach((row, index) => {
				if (!row || typeof row !== 'object' || Array.isArray(row)) return;
				walkFields(field.fields ?? [], row as Record<string, unknown>, `${path}.${index}`, args, out);
			});
		}
		if (field.type === 'group' && value && typeof value === 'object' && !Array.isArray(value)) {
			walkFields(field.fields ?? [], value as Record<string, unknown>, path, args, out);
		}
		if (field.type === 'blocks' && Array.isArray(value) && !out[path]) {
			if (field.filterOptions) {
				const fn = rehydrateFieldFunction<
					(args: { siblingData: Record<string, unknown> }) => string[] | true
				>(field.filterOptions);
				if (fn) {
					try {
						const allowed = fn({ siblingData: holder });
						if (allowed !== true && Array.isArray(allowed)) {
							const bad = value.some(
								(item) =>
									item &&
									typeof item === 'object' &&
									!Array.isArray(item) &&
									!allowed.includes(String((item as Record<string, unknown>).blockType ?? '')),
							);
							if (bad) out[path] = `El campo ${resolveConfiguredLabel(field.label, 'en', 'en', formatFieldLabel(field.name))} contiene un bloque no permitido según filterOptions`;
						}
					} catch {
						/* rehydration/ejecución fallan => se permite */
					}
				}
			}
			if (!out[path]) {
				value.forEach((item, index) => {
					if (!item || typeof item !== 'object' || Array.isArray(item)) return;
					const block = (field.blocks ?? []).find((b) => b.slug === String((item as Record<string, unknown>).blockType ?? ''));
					if (!block) return;
					walkFields(block.fields, item as Record<string, unknown>, `${path}.${index}`, args, out);
				});
			}
		}
		if (field.type === 'richText' && !out[path]) {
			Object.assign(out, collectRichTextBlockErrors(field, value, path, args));
		}
	}
}
