import type { Collection, CollectionField, FieldType, FlexiCmsConfig, Global } from './flexi';
import { resolveBlocks } from './flexi/blocks';
import { flattenContainerFields } from './layout';
import { isLocaleValueMap } from './localization/fields';

export function castValue(type: FieldType, value: unknown): unknown {
	if (value === null || value === undefined) return null;

	switch (type) {
		case 'text':
		case 'textarea':
		case 'slug':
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
			return value;
		case 'upload':
			return String(value);
		case 'point': {
			if (Array.isArray(value)) {
				if (value.length !== 2) return null;
				const [rawLng, rawLat] = value;
				if (
					rawLng === '' || rawLng === null || rawLng === undefined ||
					rawLat === '' || rawLat === null || rawLat === undefined
				) return null;
				const lng = Number(rawLng);
				const lat = Number(rawLat);
				return Number.isFinite(lng) && Number.isFinite(lat) ? [lng, lat] : null;
			}
			if (value !== null && typeof value === 'object') {
				const obj = value as Record<string, unknown>;
				const rawLng = obj.lng ?? obj.lon;
				const rawLat = obj.lat;
				if (
					rawLng === undefined || rawLng === '' || rawLng === null ||
					rawLat === undefined || rawLat === '' || rawLat === null
				) return null;
				const lng = Number(rawLng);
				const lat = Number(rawLat);
				return Number.isFinite(lng) && Number.isFinite(lat) ? [lng, lat] : null;
			}
			return null;
		}
		case 'array':
		case 'blocks':
		case 'richText':
			return value;
		default:
			throw new Error(`castValue: tipo de campo no implementado todavía: '${type}'`);
	}
}

/**
 * Códigos de locale activos, para que el casting reconozca escrituras de mapa
 * completo (`locale: 'all'`, restore de versión) en campos `localized`.
 */
export type LocaleCodes = ReadonlySet<string>;

export function buildRecord(
	collection: Collection | Global,
	body: Record<string, unknown>,
	codes?: LocaleCodes,
): Record<string, unknown> {
	const data: Record<string, unknown> = {};
	for (const field of flattenContainerFields(collection.fields)) {
		if (field.type === 'join' || field.type === 'ui') continue;
		if (field.name === 'deletedAt') continue;
		const value = body[field.name];
		if (value === undefined) continue;
		data[field.name] = castField(field, value as FieldValue, codes);
	}
	return data;
}

export function buildPatch(
	collection: Collection | Global,
	body: Record<string, unknown>,
	codes?: LocaleCodes,
): Record<string, unknown> {
	const data: Record<string, unknown> = {};
	for (const field of flattenContainerFields(collection.fields)) {
		if (field.type === 'join' || field.type === 'ui') continue;
		// `deletedAt` no se escribe desde el body público aunque se declare como
		// override: trashear y restaurar son operaciones (`delete` / `restore`)
		// con su propio access y hooks (trash R5.4, S18).
		if (field.name === 'deletedAt') continue;
		if (body[field.name] === undefined) continue;
		data[field.name] = castField(field, body[field.name] as FieldValue, codes);
	}
	return data;
}

type FieldValue = string | number | boolean | Date | null | undefined | (string | number)[] | Record<string, unknown> | Record<string, unknown>[];

export function emptyValue(field: CollectionField): unknown {
	switch (field.type) {
		case 'text':
		case 'textarea':
		case 'slug':
		case 'email':
		case 'code':
		case 'radio':
			return '';
		case 'upload':
			return field.hasMany ? [] : null;
		case 'checkbox':
			return false;
		case 'number':
			return null;
		case 'date':
			return new Date(0);
		case 'json':
			return null;
		case 'point':
			return null;
		case 'select':
			return field.hasMany ? [] : '';
		case 'relationship':
			return field.hasMany ? [] : null;
		case 'array':
			return [];
		case 'blocks':
			return [];
		case 'richText':
			return null;
		case 'group':
			return (field as { name?: string }).name ? {} : undefined;
		case 'row':
		case 'collapsible':
		case 'tabs':
		case 'join':
		case 'ui':
			return undefined;
		default:
			// Guarda de seguridad para tipos añadidos a `FieldType` sin cubrir aquí.
			throw new Error(`emptyValue: tipo de campo no implementado todavía: '${(field as { type: string }).type}'`);
	}
}

/**
 * Normaliza contenedores de filas para mantener su contrato de array, también
 * al leer documentos antiguos con `null` o `{}` (PostgreSQL interpretaba `[]`
 * ligado como array SQL en una columna JSONB como `{}`).
 *
 * Con `initializeMissing` se inicializan los campos ausentes al crear un doc;
 * las lecturas dejan intactos los campos omitidos por `select`.
 *
 * Localización (R5.3/R5.4): un contenedor `localized` persiste como mapa por
 * locale; cada valor del mapa es el contenedor de ese locale y se normaliza
 * igual. Los valores con shape no-map (legacy, R5.5) siguen el camino estándar.
 */
export function normalizeArrayFieldValues(
	fields: readonly CollectionField[],
	data: Record<string, unknown>,
	config?: FlexiCmsConfig,
	initializeMissing = false,
): void {
	for (const field of flattenContainerFields(fields)) {
		if (field.type === 'array' || field.type === 'blocks') {
			const present = Object.hasOwn(data, field.name);
			if (!present && !initializeMissing) continue;

			const raw = data[field.name];
			if (isLocaleContainerMap(field, raw)) {
				const map: Record<string, unknown> = {};
				for (const [code, entry] of Object.entries(raw)) {
					map[code] = containerRows(field, entry, config, initializeMissing);
				}
				data[field.name] = map;
				continue;
			}
			data[field.name] = containerRows(field, raw, config, initializeMissing);
		} else if (field.type === 'group') {
			const groupField = field as CollectionField & { fields?: CollectionField[]; name?: string };
			if (!groupField.name) {
				normalizeArrayFieldValues(groupField.fields ?? [], data, config, initializeMissing);
			} else {
				const value = data[field.name];
				if (isLocaleContainerMap(field, value)) {
					for (const entry of Object.values(value)) {
						if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
							normalizeArrayFieldValues(groupField.fields ?? [], entry as Record<string, unknown>, config, initializeMissing);
						}
					}
				} else if (value && typeof value === 'object' && !Array.isArray(value)) {
					normalizeArrayFieldValues(
						groupField.fields ?? [],
						value as Record<string, unknown>,
						config,
						initializeMissing,
					);
				}
			}
		}
	}
}

/** ¿Valor de un contenedor `localized` con shape de mapa por locale (no vacío)? */
function isLocaleContainerMap(field: CollectionField, value: unknown): value is Record<string, unknown> {
	return (field as CollectionField & { localized?: boolean }).localized === true &&
		typeof value === 'object' && value !== null && !Array.isArray(value) &&
		Object.keys(value as Record<string, unknown>).length > 0;
}

/** Normaliza el valor de un contenedor de filas (array/blocks) a su contrato de array. */
function containerRows(
	field: CollectionField & { fields?: CollectionField[] },
	raw: unknown,
	config: FlexiCmsConfig | undefined,
	initializeMissing: boolean,
): unknown[] {
	const rows = Array.isArray(raw)
		? raw
		: raw !== null && typeof raw === 'object' && !Array.isArray(raw) && Object.keys(raw).length > 0
			? [raw]
			: [];
	if (field.type === 'array') {
		const rowFields = field.fields ?? [];
		for (const row of rows) {
			if (row && typeof row === 'object' && !Array.isArray(row)) {
				normalizeArrayFieldValues(rowFields, row as Record<string, unknown>, config, initializeMissing);
			}
		}
	} else {
		const blocks = resolveBlocks(field, config);
		for (const row of rows) {
			if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
			const blockType = String((row as Record<string, unknown>).blockType ?? '');
			const block = blocks.find((candidate) => candidate.slug === blockType);
			if (block) {
				normalizeArrayFieldValues(block.fields, row as Record<string, unknown>, config, initializeMissing);
			}
		}
	}
	return rows;
}

function castField(field: CollectionField, value: FieldValue, codes?: LocaleCodes): unknown {
	if (field.type === 'join' || field.type === 'ui') return undefined;
	// localization/spec R7.3/R5.4: escritura de mapa completo en un campo
	// `localized` (locale 'all' / restore de versión). Cada valor por locale se
	// castea con el mismo campo; sin `codes` el valor se trata como plano.
	if (codes && (field as CollectionField & { localized?: boolean }).localized === true && isLocaleValueMap(value, codes)) {
		const out: Record<string, unknown> = {};
		for (const [code, entry] of Object.entries(value as Record<string, unknown>)) {
			out[code] = castField(field, entry as FieldValue, codes);
		}
		return out;
	}
	if (field.type === 'row' || field.type === 'collapsible' || field.type === 'tabs') return undefined;
	if (field.type === 'array' || field.type === 'blocks') {
		if (value === null || value === undefined) return [];
		const items = Array.isArray(value) ? value : [value];
		return items
			.filter(
				(item): item is Record<string, unknown> =>
					Boolean(item) && typeof item === 'object' && !Array.isArray(item),
			)
			.map((item) => castRow(field, item, codes));
	}
	if (field.type === 'group' && (field as { name?: string }).name) {
		if (value === null || value === undefined) return null;
		if (typeof value !== 'object' || Array.isArray(value)) return value;
		return castGroup(field, value as Record<string, unknown>, codes);
	}
	if (field.type === 'group') {
		return undefined;
	}
	if (field.type === 'upload') return castUploadValue(field, value);
	if (field.type === 'relationship') return castRelationshipValue(field, value);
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

function castRelationshipValue(field: CollectionField, value: FieldValue): unknown {
	if (value === null || value === undefined) return null;
	const polymorphic = Array.isArray(field.relationTo);
	const castItem = (item: unknown): unknown => {
		if (!polymorphic) return item;
		if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
		const reference = item as Record<string, unknown>;
		if (typeof reference.relationTo !== 'string' || typeof reference.value !== 'string') return item;
		return { relationTo: reference.relationTo, value: reference.value };
	};
	if (field.hasMany) return Array.isArray(value) ? value.map(castItem) : value;
	if (Array.isArray(value)) return value;
	return castItem(value);
}

function castUploadValue(field: CollectionField, value: FieldValue): unknown {
	if (value === null || value === undefined || value === '') return field.hasMany ? [] : null;
	const polymorphic = Array.isArray(field.relationTo);
	const castItem = (item: unknown): unknown => {
		if (!polymorphic || item === null || typeof item !== 'object' || Array.isArray(item)) return item;
		const reference = item as Record<string, unknown>;
		if (!('relationTo' in reference) || !('value' in reference)) return item;
		return { relationTo: reference.relationTo, value: reference.value };
	};
	if (field.hasMany) return Array.isArray(value) ? value.map(castItem) : value;
	return castItem(value);
}

/**
 * Castea una fila de `array` (todos los `fields` declarados) o un ítem de
 * `blocks` (solo los `fields` de su bloque, preservando `id`, `blockType`/
 * `blockName` y filtrando extras como `_key`). Un `blockType` desconocido deja
 * el ítem con solo su `id`/`blockType`/`blockName` para que la validación lo rechace (R1.3/R4.3).
 */
function castRow(field: CollectionField, item: Record<string, unknown>, codes?: LocaleCodes): Record<string, unknown> {
	const row: Record<string, unknown> = {};
	if (typeof item.id === 'string' && item.id.trim() !== '') {
		row.id = item.id;
	}
	if (field.type === 'array') {
		const rowFields = flattenContainerFields((field as CollectionField & { fields?: CollectionField[] }).fields ?? []);
		for (const rowField of rowFields) {
			const raw = item[rowField.name];
			if (raw === undefined) continue;
			row[rowField.name] = castField(rowField, raw as FieldValue, codes);
		}
		return row;
	}
	const blockType = item.blockType;
	if (blockType !== undefined) row.blockType = blockType;
	if (item.blockName !== undefined) row.blockName = item.blockName;
	const block = resolveBlocks(field).find((b) => b.slug === String(blockType ?? ''));
	for (const blockField of flattenContainerFields(block?.fields ?? [])) {
		const raw = item[blockField.name];
		if (raw === undefined) continue;
		row[blockField.name] = castField(blockField, raw as FieldValue, codes);
	}
	return row;
}

/**
 * Castea un objeto de `group` (todos los `fields` declarados tras expandir los
 * contenedores de layout), descartando claves efímeras (`_key`) y props extra no
 * declaradas (group/spec R4).
 */
function castGroup(field: CollectionField, item: Record<string, unknown>, codes?: LocaleCodes): Record<string, unknown> {
	const group = flattenContainerFields((field as CollectionField & { fields?: CollectionField[] }).fields ?? []);
	const out: Record<string, unknown> = {};
	for (const nested of group) {
		const raw = item[nested.name];
		if (raw === undefined) continue;
		out[nested.name] = castField(nested, raw as FieldValue, codes);
	}
	return out;
}
