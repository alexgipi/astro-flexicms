import type { Collection, CollectionField } from '../flexi/types';

type MaybeNestedField = CollectionField & { fields?: MaybeNestedField[] };

/**
 * Recoge los claims `saveToJWT` desde un documento (E1–E2).
 * - `saveToJWT: true` → el campo viaja con su nombre.
 * - `saveToJWT: 'alias'` → el campo viaja bajo el alias.
 * Los campos dentro de grupos también se recolectan (el tipo `group` aún no
 * existe en FlexiCMS; la lógica recursiva queda preparada para cuando llegue).
 */
export function collectTokenData(
	fields: CollectionField[],
	user: Record<string, unknown>,
	target: Record<string, unknown> = {},
): void {
	for (const field of fields) {
		const maybeNested = field as MaybeNestedField;
		if (Array.isArray(maybeNested.fields) && maybeNested.fields.length > 0) {
			const groupValue = user[field.name];
			if (groupValue && typeof groupValue === 'object') {
				collectTokenData(maybeNested.fields, groupValue as Record<string, unknown>, target);
			}
			continue;
		}

		if (field.saveToJWT === undefined || field.saveToJWT === false) continue;
		const alias = typeof field.saveToJWT === 'string' ? field.saveToJWT : field.name;
		const value = user[field.name];
		if (value === undefined) continue;
		target[alias] = value;
	}
}