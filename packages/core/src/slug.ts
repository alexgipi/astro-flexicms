import type { Collection, CollectionField, SlugFieldType } from './flexi/types';
import { resolveAuthFields } from './auth/fields';
import { defaultSlugify } from './slugify';
import { flattenContainerFields, type FlattenedField } from './layout';

export { defaultSlugify } from './slugify';

/**
 * Soporte de autogeneración para campos `type: 'slug'` (parity conceptual con
 * `slugField.useAsSlug`/`generateSlug` de Payload).
 *
 * Cada campo slug lleva un flag boolean oculto `{name}_generateSlug` (o custom `checkboxName`):
 * - `true` (default): el slug se regenera desde `useAsSlug` al guardar;
 * - `false`: el slug es manual y no se toca.
 */

/** Nombre del flag boolean que controla la autogeneración de un campo slug. */
export function generateFieldName(fieldName: string, checkboxName?: string): string {
	return checkboxName ?? `${fieldName}_generateSlug`;
}

/**
 * Devuelve la lista de campos con la resolución de auth aplicada y, para cada
 * campo `slug`, el flag `{name}_generateSlug` (boolean, hidden, default true) si no está
 * declarado por el desarrollador. Sólo muta la colección si la flag viene declarada.
 */
export function injectSlugFields(collection: Collection): CollectionField[] {
	const fields = flattenContainerFields(resolveAuthFields(collection));
	const names = new Set(fields.map((f) => f.name));
	const out = [...fields];
	for (const field of fields) {
		if (field.type !== 'slug') continue;
		const flagName = generateFieldName(field.name, (field as SlugFieldType).checkboxName);
		if (names.has(flagName)) continue;
		out.push({ name: flagName, type: 'checkbox', hidden: true, defaultValue: true });
	}
	return out;
}

/** Campos de tipo slug declarados en la colección (sin los flags inyectados). */
export function slugFields(collection: Collection): FlattenedField[] {
	return flattenContainerFields(collection.fields).filter((f) => f.type === 'slug');
}

/**
 * Editor state for slug autogeneration. Only an explicitly persisted `false`
 * means manual mode; a missing/null flag on legacy documents uses the default.
 */
export function slugAutogenDefaults(collection: Collection, doc: Record<string, unknown>): Record<string, boolean> {
	return Object.fromEntries(slugFields(collection).map((field) => {
		const flagName = generateFieldName(field.name, (field as SlugFieldType).checkboxName);
		return [field.name, doc[flagName] !== false];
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
 * Aplica la autogeneración de slugs sobre `data`, en el lugar (POST/PATCH).
 * - flag ausente en body → hereda sólo un `false` persistido; `true`/null/ausente usa el default `true`;
 * - flag `true` → `data[slug] = slugify(data[useAsSlug] ?? existing[useAsSlug])`;
 * - flag `false` → respeta el valor aportado o el almacenado (no toca).
 * Sin dedupe: si choca con un `unique`, la violación de constraint se traduce
 * a un error legible vía `packages/db/src/errors.ts` (respondDbError).
 */
export function applySlugAutogenerate(
	collection: Collection,
	data: Record<string, unknown>,
	options: SlugGenerateOptions = {},
): void {
	for (const field of slugFields(collection)) {
		const flagName = generateFieldName(field.name, (field as SlugFieldType).checkboxName);

		let flag = true;
		if (options.flagInBody?.has(flagName)) {
			flag = data[flagName] === true;
		} else if (options.existing?.[flagName] === false) {
			flag = false;
		}
		data[flagName] = flag;

		if (!flag) continue;

		const source = field.useAsSlug ?? 'title';
		const inBody = data[source];
		const prev = options.existing?.[source];
		const valueToSlugify = inBody !== undefined ? inBody : prev;
		if (valueToSlugify === undefined) continue;

		const defaultFn = ({ valueToSlugify }: { valueToSlugify: string }) => defaultSlugify(valueToSlugify);
		const slugify = field.slugify ?? defaultFn;
		data[field.name] = slugify({
			valueToSlugify: String(valueToSlugify ?? ''),
			data,
		});
	}
}
