import type { Collection, CollectionField, Global, SlugFieldType } from './flexi/types';
import { resolveAuthFields } from './auth/fields';
import { flattenContainerFields, type FlattenedField } from './layout';

export { defaultSlugify } from './slugify';

/**
 * Soporte de autogeneración para campos `type: 'slug'` (parity conceptual con
 * `slugField.useAsSlug`/`generateSlug` de Payload).
 *
 * Cada campo slug lleva un flag boolean oculto `{name}_locked` (o custom `lockName`):
 * - `true`: el input está bloqueado (solo lectura);
 * - `false` (default): el input está desbloqueado.
 * La generación del valor es siempre explícita desde el botón del Admin.
 */

/** Nombre del flag boolean que controla el bloqueo de un campo slug. true = bloqueado. */
export function generateFieldName(fieldName: string, lockName?: string, checkboxName?: string): string {
	return lockName ?? checkboxName ?? `${fieldName}_locked`;
}

/**
 * Devuelve la lista de campos con la resolución de auth aplicada y, para cada
 * campo `slug`, el flag `{name}_locked` (boolean, hidden, default false) si no está
 * declarado por el desarrollador. Sólo muta la colección si la flag viene declarada.
 */
export function injectSlugFields(collection: Collection): CollectionField[] {
	const fields = flattenContainerFields(resolveAuthFields(collection));
	return injectSlugLockFields(fields);
}

/** Inyecta los flags hidden de slugs de un global (sin campos auth). */
export function injectGlobalSlugFields(global: Global): CollectionField[] {
	return injectSlugLockFields(flattenContainerFields(global.fields));
}

function injectSlugLockFields(fields: FlattenedField[]): CollectionField[] {
	const names = new Set(fields.map((f) => f.name));
	const out = [...fields];
	for (const field of fields) {
		if (field.type !== 'slug') continue;
		const flagName = generateFieldName(field.name, (field as SlugFieldType).lockName, (field as SlugFieldType).checkboxName);
		if (names.has(flagName)) continue;
		out.push({ name: flagName, type: 'checkbox', hidden: true, defaultValue: false });
	}
	return out;
}

/** Campos de tipo slug declarados en la colección (sin los flags inyectados). */
export function slugFields(owner: Pick<Collection, 'fields'> | Pick<Global, 'fields'>): FlattenedField[] {
	return flattenContainerFields(owner.fields).filter((f) => f.type === 'slug');
}

/**
 * Returns whether each slug input is locked. Missing new flags use the unlocked
 * default, while legacy generate flags preserve their previous readonly state.
 */
export function slugAutogenDefaults(owner: Pick<Collection, 'fields'> | Pick<Global, 'fields'>, doc: Record<string, unknown>): Record<string, boolean> {
	return Object.fromEntries(slugFields(owner).map((field) => {
		const flagName = generateFieldName(field.name, (field as SlugFieldType).lockName, (field as SlugFieldType).checkboxName);
		const legacyFlagName = (field as SlugFieldType).checkboxName ?? `${field.name}_generateSlug`;
		let locked: boolean;
		if (typeof doc[flagName] === 'boolean') {
			locked = doc[flagName] === true;
		} else if (Object.prototype.hasOwnProperty.call(doc, legacyFlagName)) {
			// Preserve the old Admin's readonly/editable state during migration.
			locked = doc[legacyFlagName] === true;
		} else {
			locked = false; // new docs unlocked
		}
		return [field.name, locked];
	}));
}

/**
 * `unique` efectivo del campo: los slugs con `disableUnique: true` no generan
 * índice único de BD (para slugs compuestos o no únicos) ni hint en el Admin.
 */
export function effectiveUnique(field: CollectionField): boolean {
	if (field.unique !== true) return false;
	if (field.type !== 'slug') return true;
	return (field as SlugFieldType).disableUnique !== true;
}

/** Copia del campo con `unique` ya resuelto según `disableUnique` (spec R2/R4.2). */
export function withEffectiveUnique<T extends CollectionField>(field: T): T {
	if (field.unique === effectiveUnique(field)) return field;
	return { ...field, unique: effectiveUnique(field) } as T;
}

export interface SlugGenerateOptions {
	/** Nombres de campos presentes en el body del request (para distinguir "ausente" de `false`). */
	flagInBody?: Set<string>;
	/** Doc persistido previo (PATCH parcial): provee `useAsSlug`/flag no enviados. */
	existing?: Record<string, unknown>;
}

/**
 * Normaliza y persiste el estado de bloqueo. Nunca regenera el slug en el
 * servidor: la única regeneración es la acción explícita del botón del Admin.
 */
export function applySlugAutogenerate(
	collection: Pick<Collection, 'fields'> | Pick<Global, 'fields'>,
	data: Record<string, unknown>,
	options: SlugGenerateOptions = {},
): void {
	for (const field of slugFields(collection)) {
		const flagName = generateFieldName(field.name, (field as SlugFieldType).lockName, (field as SlugFieldType).checkboxName);
		const legacyFlagName = (field as SlugFieldType).checkboxName ?? `${field.name}_generateSlug`;

		let locked = false;
		if (options.flagInBody?.has(flagName)) {
			locked = data[flagName] === true;
		} else if (typeof options.existing?.[flagName] === 'boolean') {
			locked = options.existing[flagName] === true;
		} else if (options.existing && Object.prototype.hasOwnProperty.call(options.existing, legacyFlagName)) {
			locked = options.existing[legacyFlagName] === true;
		}
		data[flagName] = locked;

	}
}
