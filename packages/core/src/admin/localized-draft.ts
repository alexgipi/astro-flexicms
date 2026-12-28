import type { FormFieldMeta } from './form-meta';
import { effectiveFields } from './field-form';

/**
 * Campos no localizados del formulario raíz: su valor es compartido por todos
 * los locales (`localized !== true`).
 */
export function sharedFieldNames(fields: readonly FormFieldMeta[]): string[] {
	const names: string[] = [];
	for (const field of effectiveFields(fields)) {
		if (!field.name || field.localized === true) continue;
		names.push(field.name);
	}
	return names;
}

/**
 * Copia `target` sustituyendo los campos no localizados por los valores vivos
 * de `source`. Los campos `localized: true` se conservan del destino, porque
 * pertenecen al locale que se está reconstruyendo.
 *
 * Se usa al cambiar de locale y al preparar el borrador de otro locale: los
 * campos compartidos no deben revivir la copia de un borrador en caché ni el
 * snapshot persistido (`current`) si el locale saliente tiene una edición viva.
 */
export function overlaySharedDraftFields(
	target: Record<string, unknown>,
	source: Record<string, unknown>,
	fields: readonly FormFieldMeta[],
): Record<string, unknown> {
	const out: Record<string, unknown> = { ...target };
	for (const field of effectiveFields(fields)) {
		if (!field.name || field.localized === true) continue;
		if (Object.hasOwn(source, field.name)) out[field.name] = source[field.name];
	}
	return out;
}
