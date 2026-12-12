/**
 * Custom ID fields (default-fields R1.1/R4.2, parity Payload).
 *
 * Un campo top-level `id` declarado en `fields` sustituye al ID generado. Solo
 * puede ser `text` o `number` y debe ser `required` o tener un hook
 * `beforeChange` que lo genere. El valor lo escribe el usuario (o su hook):
 * no hay autoincrement implícito en esta capa.
 */
import type { Collection, CollectionField } from './flexi';
import { flattenContainerFields } from './layout';

export type CustomIDType = 'text' | 'number';

type WithFields = Pick<Collection, 'fields'>;

/** Campo `id` declarado en la raíz efectiva (layouts aplanados incluidos). */
export function findCustomIDField(collection: WithFields): CollectionField | undefined {
	return flattenContainerFields(collection.fields).find(
		(field) => field.name === 'id' && (field.type === 'text' || field.type === 'number'),
	);
}

export function customIDType(collection: WithFields): CustomIDType | undefined {
	return findCustomIDField(collection)?.type as CustomIDType | undefined;
}

/** `true` cuando la colección define su propio ID en lugar del UUID generado. */
export function hasCustomID(collection: WithFields): boolean {
	return customIDType(collection) !== undefined;
}

/** El ID debe ser `required` o generarse en un hook (Payload, Custom ID fields). */
export function hasIDGenerator(field: CollectionField): boolean {
	return field.required === true || (field.hooks?.beforeChange?.length ?? 0) > 0;
}

/**
 * Normaliza un ID recibido como parámetro de URL/texto. Con ID numérico custom,
 * `"42"` debe llegar al adapter como `42` (Postgres `BIGINT` no iguala `'42'`).
 * Los IDs UUID/text y los decimales (no válidos como PK `BIGINT`) se dejan intactos.
 */
export function parseDocumentID(
	collection: WithFields,
	raw: string | number,
): string | number {
	if (customIDType(collection) !== 'number' || typeof raw !== 'string') return raw;
	if (!/^-?\d+$/.test(raw.trim())) return raw;
	const value = Number(raw);
	return Number.isInteger(value) ? value : raw;
}

/** Valida el valor del ID custom en create (texto sin `/` ni `.`, entero finito). */
export function validateCustomIDValue(field: CollectionField, value: unknown): true | string {
	if (field.type === 'number') {
		const numeric = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
		return Number.isInteger(numeric) ? true : 'El campo ID debe ser un número entero finito';
	}
	if (typeof value !== 'string' || value.trim() === '') {
		return 'El campo ID debe ser un string no vacío';
	}
	if (value.includes('/') || value.includes('.')) {
		return 'El campo ID no puede contener "/" ni "."';
	}
	return true;
}
