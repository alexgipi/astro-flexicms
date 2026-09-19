import type { Collection, CollectionField, FieldType } from './flexi';
import { resolveBlocks } from './flexi/blocks';

export function castValue(type: FieldType, value: unknown): unknown {
	if (value === null || value === undefined) return null;

	switch (type) {
		case 'text':
		case 'textarea':
		case 'slug':
		case 'upload':
		case 'email':
		case 'code':
		case 'radio':
			return String(value);
		case 'select':
			if (Array.isArray(value)) return value.length ? String(value[0]) : null;
			return String(value);
		case 'json': {
			if (typeof value !== 'string') return value;
			const trimmed = value.trim();
			if (trimmed === '') return null;
			try {
				return JSON.parse(trimmed);
			} catch {
				// JSON inválido: se devuelve el string tal cual para que la validación lo rechace.
				return value;
			}
		}
		case 'checkbox':
			if (typeof value === 'boolean') return value;
			if (value === 'true' || value === 1) return true;
			if (value === 'false' || value === 0) return false;
			return Boolean(value);
		case 'number': {
			const n = Number(value);
			return Number.isNaN(n) ? null : n;
		}
		case 'date': {
			const date = value instanceof Date ? value : new Date(String(value));
			return Number.isNaN(date.getTime()) ? null : date;
		}
		case 'relationship':
			if (Array.isArray(value)) return value.map((v) => String(v));
			return String(value);
		case 'array':
		case 'blocks':
			return value;
		default:
			throw new Error(`castValue: tipo de campo no implementado todavía: '${type}'`);
	}
}

export function buildRecord(collection: Collection, body: Record<string, unknown>): Record<string, unknown> {
	const data: Record<string, unknown> = {};
	for (const field of collection.fields) {
		const value = body[field.name];
		if (value === undefined) continue;
		data[field.name] = castField(field, value as FieldValue);
	}
	return data;
}

export function buildPatch(collection: Collection, body: Record<string, unknown>): Record<string, unknown> {
	const data: Record<string, unknown> = {};
	for (const field of collection.fields) {
		if (body[field.name] === undefined) continue;
		data[field.name] = castField(field, body[field.name] as FieldValue);
	}
	return data;
}

type FieldValue = string | number | boolean | Date | null | undefined | (string | number)[] | Record<string, unknown> | Record<string, unknown>[];

export function emptyValue(field: CollectionField): unknown {
	switch (field.type) {
		case 'text':
		case 'textarea':
		case 'slug':
		case 'upload':
		case 'email':
		case 'code':
		case 'radio':
			return '';
		case 'checkbox':
			return false;
		case 'number':
			return null;
		case 'date':
			return new Date(0);
		case 'json':
			return null;
		case 'select':
			return field.hasMany ? [] : '';
		case 'relationship':
			return field.hasMany ? [] : '';
		case 'array':
			return [];
		case 'blocks':
			return [];
		case 'group':
			return {};
		default:
			throw new Error(`emptyValue: tipo de campo no implementado todavía: '${field.type}'`);
	}
}

function castField(field: CollectionField, value: FieldValue): unknown {
	if (field.type === 'array' || field.type === 'blocks') {
		if (value === null || value === undefined) return null;
		const items = Array.isArray(value) ? value : [value];
		return items
			.filter(
				(item): item is Record<string, unknown> =>
					Boolean(item) && typeof item === 'object' && !Array.isArray(item),
			)
			.map((item) => castRow(field, item));
	}
	if (field.type === 'group') {
		if (value === null || value === undefined) return null;
		if (typeof value !== 'object' || Array.isArray(value)) return value;
		return castGroup(field, value as Record<string, unknown>);
	}
	const hasManyFieldTypes = ['relationship', 'select', 'number'] as const;
	if (!hasManyFieldTypes.includes(field.type as (typeof hasManyFieldTypes)[number]) || !field.hasMany) {
		return castValue(field.type, value);
	}

	if (value === null || value === undefined) return null;
	const items = Array.isArray(value) ? value : [value];
	if (field.type === 'number') {
		return items.map((v) => castValue('number', v)).filter((v) => v !== null);
	}
	const strings = items.map((v) => String(v));
	return strings.filter((v) => v.length > 0);
}

/**
 * Castea una fila de `array` (todos los `fields` declarados) o un ítem de
 * `blocks` (solo los `fields` de su bloque, preservando `blockType`/`blockName`
 * y filtrando extras como `_key`). Un `blockType` desconocido deja el ítem con
 * solo su `blockType`/`blockName` para que la validación lo rechace (R1.3/R4.3).
 */
function castRow(field: CollectionField, item: Record<string, unknown>): Record<string, unknown> {
	const row: Record<string, unknown> = {};
	if (field.type === 'array') {
		const rowFields = (field as CollectionField & { fields?: CollectionField[] }).fields ?? [];
		for (const rowField of rowFields) {
			const raw = item[rowField.name];
			if (raw === undefined) continue;
			row[rowField.name] = castField(rowField, raw as FieldValue);
		}
		return row;
	}
	const blockType = item.blockType;
	if (blockType !== undefined) row.blockType = blockType;
	if (item.blockName !== undefined) row.blockName = item.blockName;
	const block = resolveBlocks(field).find((b) => b.slug === String(blockType ?? ''));
	for (const blockField of block?.fields ?? []) {
		const raw = item[blockField.name];
		if (raw === undefined) continue;
		row[blockField.name] = castField(blockField, raw as FieldValue);
	}
	return row;
}

/**
 * Castea un objeto de `group` (todos los `fields` declarados), descartando
 * claves efímeras (`_key`) y props extra no declaradas (group/spec R4).
 */
function castGroup(field: CollectionField, item: Record<string, unknown>): Record<string, unknown> {
	const group = (field as CollectionField & { fields?: CollectionField[] }).fields ?? [];
	const out: Record<string, unknown> = {};
	for (const nested of group) {
		const raw = item[nested.name];
		if (raw === undefined) continue;
		out[nested.name] = castField(nested, raw as FieldValue);
	}
	return out;
}