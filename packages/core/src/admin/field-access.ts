import type { FormFieldMeta } from './form-meta';

/**
 * Field access en el Admin (spec `specs/access-control` F4/A6). Los flags
 * `allowedRead`/`allowedCreate`/`allowedUpdate` los calcula `buildFormMeta` en
 * **todos** los niveles (root, `row`/`collapsible`/tabs, `group`, filas de
 * `array` y campos de `blocks`); aquí solo se traducen a decisiones de UI para
 * que cada editor anidado los aplique igual que `DocForm`.
 */

/** ¿El campo debe pintarse en el formulario? */
export function isFieldRenderable(field: FormFieldMeta, mode: 'create' | 'edit'): boolean {
	if (field.components?.Field === false) return false;
	if (field.kind === 'password') return true;
	if (mode === 'create') return field.allowedRead && field.allowedCreate;
	return field.allowedRead;
}

/** ¿El control del campo debe ir deshabilitado? (`parentDisabled` propaga el del contenedor). */
export function isFieldDisabled(
	field: FormFieldMeta,
	mode: 'create' | 'edit',
	parentDisabled = false,
): boolean {
	if (field.kind === 'password') return parentDisabled;
	if (parentDisabled || field.readOnly || field.writeProtected) return true;
	return mode === 'edit' && !field.allowedUpdate;
}

/** Filtra los hijos de un contenedor según read/create, para iterarlos en el editor. */
export function visibleChildren(
	fields: readonly FormFieldMeta[] | undefined,
	mode: 'create' | 'edit',
): FormFieldMeta[] {
	return (fields ?? []).filter((f) => isFieldRenderable(f, mode));
}
