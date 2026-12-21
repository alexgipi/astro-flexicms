import qs from 'qs';
import type { PopulateType, SelectType } from '@flexicms/db';
import type { CollectionField } from './flexi/types';
import { resolveBlocks } from './flexi/blocks';
import { flattenContainerFields, type FlattenedField } from './layout';

const BUILTIN_COLUMNS = ['id', 'createdAt', 'updatedAt', 'globalType'];

/** Techo de anidación de `select` (mismo límite que el `depth` de `qs`). */
const MAX_SELECT_DEPTH = 20;

export function knownColumns(collection: { fields: readonly CollectionField[] }): string[] {
	return [
		...BUILTIN_COLUMNS,
		...flattenContainerFields(collection.fields)
			.filter((f) => !['join', 'ui'].includes(f.type))
			.map((f) => f.name),
	];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

/** Valor de `select` que proyecta sub-claves de un contenedor (select R8). */
const isNestedSelect = (value: boolean | SelectType | undefined): value is SelectType =>
	isRecord(value);

/** Claves estructurales de un item de `blocks` (id persistido + tipo del bloque). */
const BLOCK_STRUCTURAL_KEYS = new Set(['id', 'blockType', 'blockName']);
const ARRAY_STRUCTURAL_KEYS = new Set(['id']);

/**
 * ¿El `select` (de este nivel) está en modo include? Basta una hoja `true`, esté
 * anidada o no: `select[address][city]=true` selecciona la columna `address` y
 * solo `city` dentro de ella (parity Payload, `docs/queries/select.mdx`).
 */
export function isIncludeSelect(raw: SelectType | undefined): boolean {
	if (!raw) return false;
	for (const value of Object.values(raw)) {
		if (value === true) return true;
		if (isNestedSelect(value) && isIncludeSelect(value)) return true;
	}
	return false;
}

const hasNestedSelect = (raw: SelectType | undefined): boolean => {
	if (!raw) return false;
	for (const value of Object.values(raw)) if (isNestedSelect(value)) return true;
	return false;
};

function coerceSelect(obj: Record<string, unknown>, prefix = '', depth = 0): SelectType {
	if (depth > MAX_SELECT_DEPTH) throw new Error('select anidado demasiado profundo');
	const out: SelectType = {};
	for (const [key, value] of Object.entries(obj)) {
		if (key === '__proto__') continue;
		const path = prefix ? `${prefix}.${key}` : key;
		if (typeof value === 'boolean') {
			out[key] = value;
		} else if (value === 'true') {
			out[key] = true;
		} else if (value === 'false') {
			out[key] = false;
		} else if (isRecord(value)) {
			out[key] = coerceSelect(value, path, depth + 1);
		} else if (value === null || (Array.isArray(value) && value.length === 0)) {
			continue;
		} else {
			throw new Error(`select inválido en '${path}'`);
		}
	}
	return out;
}

function bracketQuery(params: URLSearchParams, prefix: string): string {
	return [...params.entries()]
		.filter(([k]) => k.startsWith(`${prefix}[`))
		.map(([k, v]) => `${decodeURIComponent(k)}=${decodeURIComponent(v)}`)
		.join('&');
}

export function parseSelect(params: URLSearchParams): { select: SelectType | undefined } | { error: string } {
	if ([...params.keys()].some((k) => k.startsWith('select['))) {
		const parsed = qs.parse(bracketQuery(params, 'select'), { depth: 20 });
		const obj = (parsed.select ?? parsed) as Record<string, unknown>;
		try {
			return { select: coerceSelect(obj) };
		} catch (error) {
			return { error: String(error) };
		}
	}

	const selectRaw = params.get('select');
	if (selectRaw === null) return { select: undefined };
	if (selectRaw.trim() === '') return { select: {} };
	return { error: 'select inválido' };
}

export function parsePopulate(params: URLSearchParams): { populate: PopulateType | undefined } | { error: string } {
	if ([...params.keys()].some((k) => k.startsWith('populate['))) {
		const parsed = qs.parse(bracketQuery(params, 'populate'), { depth: 20 });
		const obj = (parsed.populate ?? parsed) as Record<string, unknown>;
		const out: PopulateType = {};
		try {
			for (const [collection, sel] of Object.entries(obj)) {
				if (collection === '__proto__') continue;
				if (typeof sel !== 'object' || sel === null || Array.isArray(sel)) {
					return { error: 'populate inválido' };
				}
				out[collection] = coerceSelect(sel as Record<string, unknown>);
			}
			return { populate: out };
		} catch (error) {
			return { error: String(error) };
		}
	}

	const populateRaw = params.get('populate');
	if (populateRaw === null) return { populate: undefined };
	if (populateRaw.trim() === '') return { populate: {} };
	return { error: 'populate inválido' };
}

export function resolveSelectColumns(
	known: string[],
	raw: SelectType | undefined,
	force: readonly string[] = [],
): string[] | undefined {
	if (raw === undefined) return undefined;

	const keys = Object.keys(raw).filter((k) => k !== '__proto__');
	let cols: string[];
	if (keys.length === 0) {
		cols = ['id'];
	} else if (isIncludeSelect(raw)) {
		// Un objeto anidado (`select[address][city]=true`) también trae su columna.
		cols = known.filter((k) => raw[k] === true || isNestedSelect(raw[k]));
		if (!cols.includes('id')) cols.unshift('id');
	} else {
		cols = known.filter((k) => raw[k] !== false);
		if (!cols.includes('id')) cols.unshift('id');
	}

	for (const f of force) if (known.includes(f) && !cols.includes(f)) cols.push(f);
	return cols;
}

/** Campo de datos efectivo con layout (row/collapsible/tabs) expandido. */
const childField = (fields: readonly CollectionField[], name: string): FlattenedField | undefined =>
	flattenContainerFields(fields).find((f) => f.name === name);

/**
 * Proyecta un nivel de contenedor según `nested` (include/exclude decididos en ese
 * nivel). `keep` son claves estructurales que nunca se recortan (`blockType`).
 */
function projectRecord(
	obj: Record<string, unknown>,
	nested: SelectType,
	fields: readonly CollectionField[],
	keep?: ReadonlySet<string>,
): Record<string, unknown> {
	const include = isIncludeSelect(nested);
	const out: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(obj)) {
		if (keep?.has(key)) {
			out[key] = value;
			continue;
		}
		const rule = nested[key];
		if (isNestedSelect(rule)) {
			const field = childField(fields, key);
			// Regla anidada sobre un subcampo que no existe: se omite.
			if (!field) continue;
			out[key] = projectValue(value, rule, field);
			continue;
		}
		if (include) {
			if (rule === true) out[key] = value;
		} else if (rule !== false) {
			out[key] = value;
		}
	}
	return out;
}

/**
 * Proyecta el valor de un contenedor (`group`/`array`/`blocks`). Cualquier otro
 * tipo —incluido `json`— es una hoja: su shape no es schema, así que no se recorta.
 */
function projectValue(value: unknown, nested: SelectType, field: FlattenedField): unknown {
	if (field.type === 'group') {
		const obj = isRecord(value) ? value : undefined;
		if (!obj) return value;
		return projectRecord(obj, nested, (field as { fields?: CollectionField[] }).fields ?? []);
	}
	if (field.type === 'array') {
		if (!Array.isArray(value)) return value;
		const sub = (field as { fields?: CollectionField[] }).fields ?? [];
		// Cada fila conserva su posición aunque quede vacía (índices del Admin).
		return value.map((item) => (isRecord(item) ? projectRecord(item, nested, sub, ARRAY_STRUCTURAL_KEYS) : item));
	}
	if (field.type === 'blocks') {
		if (!Array.isArray(value)) return value;
		const blocks = resolveBlocks(field);
		return value.map((item) => {
			const obj = isRecord(item) ? item : undefined;
			if (!obj) return item;
			const slug = typeof obj.blockType === 'string' ? obj.blockType : undefined;
			const block = slug ? blocks.find((b) => b.slug === slug) : undefined;
			// Bloque no resoluble: no se recorta (no se conoce su schema).
			if (!block) return item;
			return projectRecord(obj, nested, block.fields ?? [], BLOCK_STRUCTURAL_KEYS);
		});
	}
	return value;
}

/**
 * Proyección de las sub-claves de `group`/`array`/`blocks` (select R8). Es la
 * contrapartida en JS de la proyección SQL de columnas: `group`/`array`/`blocks`
 * son una única columna JSONB (postgres.ts), así que el recorte fino ocurre en la
 * capa de lectura, igual que el fetch de candidatos de geo-nested R5.
 *
 * - No muta el doc; devuelve el original si no hay nada que recortar.
 * - Una columna en `forceSelect` nunca se recorta (llega entera a hooks/access).
 * - Si todas las sub-claves de una columna `group` quedan fuera, la columna se
 *   omite del resultado.
 */
export function projectNested(
	doc: Record<string, unknown>,
	raw: SelectType | undefined,
	fields: readonly CollectionField[],
	force: readonly string[] = [],
): Record<string, unknown> {
	if (!hasNestedSelect(raw)) return doc;
	const forced = new Set(force);
	const out: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(doc)) {
		const nested = raw?.[key];
		if (!isNestedSelect(nested) || forced.has(key)) {
			out[key] = value;
			continue;
		}
		const field = childField(fields, key);
		// Columna sin field declarado (p.ej. añadida por un hook): sin schema que
		// recortar, se devuelve tal cual.
		if (!field) {
			out[key] = value;
			continue;
		}
		const projected = projectValue(value, nested, field);
		if (field.type === 'group' && isRecord(projected) && Object.keys(projected).length === 0) continue;
		out[key] = projected;
	}
	return out;
}

/** `projectNested` sobre una lista de docs. */
export function projectNestedDocs(
	docs: Record<string, unknown>[],
	raw: SelectType | undefined,
	fields: readonly CollectionField[],
	force: readonly string[] = [],
): Record<string, unknown>[] {
	if (!hasNestedSelect(raw)) return docs;
	return docs.map((doc) => projectNested(doc, raw, fields, force));
}
