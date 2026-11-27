import type { Collection, CollectionField, FlexiCmsConfig, Global } from '../flexi/types';
import { resolveBlocks } from '../flexi/blocks';
import { flattenContainerFields } from '../layout';
import { localeCodes, resolveLocalizedValue, type LocaleResolution } from './resolve';
import { APIError } from '../local-api/errors';

/**
 * Localización de valores por campo (localization/spec R5, fase 2).
 *
 * - Lectura: `resolveLocalizedDoc` resuelve los objetos por locale del raw de BD
 *   según la cadena de fallback; con `locale: 'all'`/`'*'` se devuelven tal cual.
 * - Escritura: `mergeLocalizedWrite` envuelve cada valor `localized` del patch
 *   bajo el locale activo sin pisar los demás (R7.5). Un valor que ya es un
 *   objeto por locale se escribe completo (semántica de `locale: 'all'` y del
 *   restore de versiones, que preserva todos los locales del snapshot).
 * - R5.4: localizar un contenedor (`array`/`blocks`/`group`) localiza el set
 *   completo; los subcampos `localized` dentro de contenedores NO localizados
 *   se resuelven por fila.
 *
 * Los walkers son copy-on-write: nunca mutan el documento raw (que se conserva
 * para merges de escritura y snapshots de versión).
 */

type Owner = Collection | Global;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * ¿Es `value` un objeto claveado por locale? Regla transicional de R5.5: un
 * objeto cuyas claves son TODAS códigos de locale configurados se trata como
 * mapa por locale; cualquier otro objeto es un valor plano (legacy o propio del
 * campo, p. ej. un `group` sin localizar).
 */
export function isLocaleValueMap(value: unknown, codes: ReadonlySet<string>): boolean {
	if (!isPlainObject(value)) return false;
	const keys = Object.keys(value);
	if (keys.length === 0) return false;
	return keys.every((key) => codes.has(key));
}

/** Campos del bloque de una fila de `blocks` según su `blockType`. */
function blockRowFields(field: CollectionField, row: Record<string, unknown>, config: FlexiCmsConfig): readonly CollectionField[] {
	const blockType = String(row.blockType ?? '');
	const block = resolveBlocks(field, config).find((candidate) => candidate.slug === blockType);
	return block?.fields ?? [];
}

function resolveContainerRead(
	fields: readonly CollectionField[],
	raw: Record<string, unknown>,
	out: Record<string, unknown>,
	resolution: LocaleResolution,
	codes: ReadonlySet<string>,
	config: FlexiCmsConfig,
): void {
	for (const field of flattenContainerFields(fields)) {
		if (!Object.hasOwn(raw, field.name)) continue;
		const value = raw[field.name];
		if ((field as CollectionField & { localized?: boolean }).localized === true) {
			// returnAllLocales: el mapa por locale se devuelve completo (R7.3).
			out[field.name] = resolution.returnAllLocales || !isLocaleValueMap(value, codes)
				? value
				: resolveLocalizedValue(value, resolution);
			continue;
		}
		if (field.type === 'group' && isPlainObject(value)) {
			const nestedOut = { ...value };
			resolveContainerRead(field.fields ?? [], value, nestedOut, resolution, codes, config);
			out[field.name] = nestedOut;
			continue;
		}
		if (field.type === 'array' && Array.isArray(value)) {
			const rowFields = field.fields ?? [];
			out[field.name] = value.map((row) => {
				if (!isPlainObject(row)) return row;
				const rowOut = { ...row };
				resolveContainerRead(rowFields, row, rowOut, resolution, codes, config);
				return rowOut;
			});
			continue;
		}
		if (field.type === 'blocks' && Array.isArray(value)) {
			out[field.name] = value.map((row) => {
				if (!isPlainObject(row)) return row;
				const rowOut = { ...row };
				resolveContainerRead(blockRowFields(field, row, config), row, rowOut, resolution, codes, config);
				return rowOut;
			});
		}
	}
}

/**
 * Doc con los campos `localized` resueltos para el locale activo (lectura,
 * R7.1–R7.3). Copia el contenedor raíz; el raw de BD permanece intacto.
 * `resolution === null` (sin localization) devuelve el doc tal cual.
 */
export function resolveLocalizedDoc(
	owner: Owner,
	doc: Record<string, unknown>,
	resolution: LocaleResolution | null,
	config: FlexiCmsConfig,
): Record<string, unknown> {
	if (!resolution) return doc;
	const out = { ...doc };
	resolveContainerRead(owner.fields, doc, out, resolution, localeCodes(config), config);
	return out;
}

function mergeContainerWrite(
	fields: readonly CollectionField[],
	raw: Record<string, unknown> | undefined,
	data: Record<string, unknown>,
	out: Record<string, unknown>,
	resolution: LocaleResolution,
	codes: ReadonlySet<string>,
	config: FlexiCmsConfig,
): void {
	for (const field of flattenContainerFields(fields)) {
		if (!Object.hasOwn(data, field.name)) continue;
		const value = data[field.name];
		if ((field as CollectionField & { localized?: boolean }).localized === true) {
			if (isLocaleValueMap(value, codes)) {
				// Escritura de mapa completo (`locale: 'all'` / restore de versión):
				// se persiste tal cual, sin pisar claves ajenas al mapa entregado.
				out[field.name] = value;
				continue;
			}
			if (resolution.returnAllLocales) {
				throw new APIError(
					`locale 'all' en escrituras requiere objetos por locale en los campos localized ('${field.name}')`,
					400,
				);
			}
			const previous = raw?.[field.name];
			out[field.name] = {
				...(isPlainObject(previous) ? previous : {}),
				[resolution.activeLocale]: value,
			};
			continue;
		}
		if (field.type === 'group' && isPlainObject(value)) {
			const nestedRaw = raw?.[field.name];
			const nestedOut: Record<string, unknown> = { ...value };
			mergeContainerWrite(
				field.fields ?? [],
				isPlainObject(nestedRaw) ? nestedRaw : undefined,
				value,
				nestedOut,
				resolution,
				codes,
				config,
			);
			out[field.name] = nestedOut;
			continue;
		}
		if (field.type === 'array' && Array.isArray(value)) {
			// Merge posicional por fila (limitación documentada en plan.md: las
			// filas no tienen id estable; reordenar mezcla los mapas por posición).
			const rawRows = Array.isArray(raw?.[field.name]) ? (raw?.[field.name] as unknown[]) : [];
			const rowFields = field.fields ?? [];
			out[field.name] = value.map((row, index) => {
				if (!isPlainObject(row)) return row;
				const rawRow = rawRows[index];
				const rowOut: Record<string, unknown> = { ...row };
				mergeContainerWrite(
					rowFields,
					isPlainObject(rawRow) ? rawRow : undefined,
					row,
					rowOut,
					resolution,
					codes,
					config,
				);
				return rowOut;
			});
			continue;
		}
		if (field.type === 'blocks' && Array.isArray(value)) {
			const rawRows = Array.isArray(raw?.[field.name]) ? (raw?.[field.name] as unknown[]) : [];
			out[field.name] = value.map((row, index) => {
				if (!isPlainObject(row)) return row;
				const rawRow = rawRows[index];
				const rowOut: Record<string, unknown> = { ...row };
				mergeContainerWrite(
					blockRowFields(field, row, config),
					isPlainObject(rawRow) ? rawRow : undefined,
					row,
					rowOut,
					resolution,
					codes,
					config,
				);
				return rowOut;
			});
		}
	}
}

/**
 * Datos de persistencia para una escritura (create/update, R7.5): los campos
 * `localized` del patch quedan como objetos por locale con el valor bajo el
 * locale activo, preservando los demás locales del raw existente. El resto de
 * claves pasa sin tocar. `rawExisting` puede ser `undefined` (create sin
 * duplicateFromID). No muta `data` ni `rawExisting`.
 */
export function mergeLocalizedWrite(
	owner: Owner,
	rawExisting: Record<string, unknown> | undefined,
	data: Record<string, unknown>,
	resolution: LocaleResolution | null,
	config: FlexiCmsConfig,
): Record<string, unknown> {
	if (!resolution) return data;
	const out = { ...data };
	mergeContainerWrite(owner.fields, rawExisting, data, out, resolution, localeCodes(config), config);
	return out;
}

/**
 * Defaults crudos para el bootstrap de globals (ensureSchema/primera lectura):
 * los campos `localized` quedan como mapas bajo el `defaultLocale` para que la
 * fila persistida tenga el shape por locale desde el inicio.
 */
export function wrapLocalizedDefaults(
	owner: Owner,
	defaults: Record<string, unknown>,
	config: FlexiCmsConfig,
): Record<string, unknown> {
	if (!config.localization) return defaults;
	const out = { ...defaults };
	for (const field of flattenContainerFields(owner.fields)) {
		if ((field as CollectionField & { localized?: boolean }).localized !== true) continue;
		if (!Object.hasOwn(out, field.name)) continue;
		out[field.name] = { [config.localization.defaultLocale]: out[field.name] };
	}
	return out;
}

/**
 * Vista de validación de un patch: los mapas completos (`locale: 'all'`,
 * restore de versión) se resuelven al locale activo para que la validación de
 * campos trabaje sobre valores planos, como en cualquier escritura por locale.
 */
export function validationLocaleView(resolution: LocaleResolution): LocaleResolution {
	return resolution.returnAllLocales ? { ...resolution, returnAllLocales: false } : resolution;
}

/**
 * ¿Declara algún campo `localized` (incluidos subcampos de contenedores)?
 * F4 lo usa para localizar automáticamente el `_status`; duplicado lo usa para
 * saltar el sufijado de unicidad (los valores por locale no se comparan como
 * escalares).
 */
export function hasLocalizedFields(owner: Owner): boolean {
	const walk = (fields: readonly CollectionField[]): boolean => {
		for (const field of flattenContainerFields(fields)) {
			if ((field as CollectionField & { localized?: boolean }).localized === true) return true;
			if (field.type === 'group' && walk(field.fields ?? [])) return true;
			if (field.type === 'array' && walk(field.fields ?? [])) return true;
			if (field.type === 'blocks' && resolveBlocks(field).some((block) => walk(block.fields))) return true;
		}
		return false;
	};
	return walk(owner.fields);
}
