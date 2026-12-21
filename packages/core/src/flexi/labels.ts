import type { CollectionLabels, ConfiguredLabel, FieldLabelFunction } from './types';
import {
	isSerializedFieldFunction,
	rehydrateFieldFunction,
	type SerializedFieldFunction,
} from './field-functions';

/** Resolves a configured label without tying Core to the Admin translation runtime. */
export function resolveConfiguredLabel(
	label: ConfiguredLabel | FieldLabelFunction | undefined,
	language: string,
	fallbackLanguage: string,
	fallback: string,
): string {
	if (typeof label === 'string') return label;
	if (!label || typeof label !== 'object') return fallback;
	return label[language] ?? label[fallbackLanguage] ?? fallback;
}

export interface ResolveFieldLabelArgs {
	/** Label estático configurado (o ya resuelto como fallback en la meta). */
	label?: ConfiguredLabel | FieldLabelFunction;
	/** Función de label serializada que viaja al Admin (`collapsible`). */
	labelFunction?: SerializedFieldFunction | null;
	/** Draft actual del documento para evaluar el label dinámico. */
	data?: Record<string, unknown> | null;
	/** Path del contenedor del campo para evaluar el label dinámico. */
	path?: string;
	language: string;
	fallbackLanguage: string;
	fallback: string;
}

/** Caché de funciones rehidratadas por código fuente (evita recompilar en cada tecla). */
const labelFunctionCache = new Map<string, FieldLabelFunction | null>();

function rehydrateLabelFunction(serialized: SerializedFieldFunction): FieldLabelFunction | null {
	const source = serialized.__flexicmsFn;
	if (labelFunctionCache.has(source)) return labelFunctionCache.get(source) ?? null;
	const fn = rehydrateFieldFunction<FieldLabelFunction>(serialized);
	labelFunctionCache.set(source, fn);
	return fn;
}

/**
 * Resuelve el label visible de un campo: evalúa `labelFunction` con `{ data, path }`
 * cuando existe (con fallback seguro si lanza o devuelve vacío) y aplica la
 * resolución i18n del Admin al resultado. Un label dinámico puede devolver
 * string o mapa de idiomas.
 */
export function resolveFieldLabel(args: ResolveFieldLabelArgs): string {
	const { label, language, fallbackLanguage, fallback } = args;
	if (isSerializedFieldFunction(args.labelFunction)) {
		const fn = rehydrateLabelFunction(args.labelFunction);
		if (fn) {
			try {
				const dynamic = fn({ data: args.data ?? {}, path: args.path ?? '' });
				if (dynamic !== undefined && dynamic !== null) {
					const resolved = resolveConfiguredLabel(dynamic, language, fallbackLanguage, '');
					if (resolved.trim() !== '') return resolved;
				}
			} catch (error) {
				if ((import.meta as any).env?.DEV) {
					console.warn('FlexiCMS: no se pudo evaluar el label dinámico del campo', error);
				}
			}
		}
	}
	return resolveConfiguredLabel(label, language, fallbackLanguage, fallback);
}

function humanizeSlug(slug: string): string {
	return slug
		.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
		.replace(/[-_]+/g, ' ')
		.replace(/\b\w/g, (character) => character.toUpperCase())
		.trim();
}

function generatedPlural(singular: string): string {
	if (/[^aeiou]y$/i.test(singular)) return `${singular.slice(0, -1)}ies`;
	if (/(s|x|z|ch|sh)$/i.test(singular)) return `${singular}es`;
	return `${singular}s`;
}

function generatedSingular(plural: string): string {
	if (/^(media|news|series|species)$/i.test(plural)) return plural;
	if (/ies$/i.test(plural)) return `${plural.slice(0, -3)}y`;
	if (/(sses|shes|ches|xes|zes)$/i.test(plural)) return plural.slice(0, -2);
	if (/s$/i.test(plural) && !/(ss|us|is)$/i.test(plural)) return plural.slice(0, -1);
	return plural;
}

/**
 * Default field label, matching Payload: first letter uppercased and camelCase
 * boundaries split with a space, keeping underscores intact.
 * `userSurname` → 'User Surname'; `postal_code` → 'Postal_code'.
 */
export function formatFieldLabel(name: string): string {
	if (!name) return '';
	const spaced = name.replace(/([a-z0-9])([A-Z])/g, '$1 $2');
	return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/**
 * Default singular label for array-like fields, matching Payload: the field
 * name singularized (when it looks like a plural) and formatted.
 * `payment_methods` → 'Payment_method'; `address` → 'Address'; `news` → 'News'.
 */
export function defaultFieldSingular(name: string): string {
	return formatFieldLabel(generatedSingular(formatFieldLabel(name)));
}

export function getDefaultCollectionLabels(slug: string): { singular: string; plural: string } {
	const plural = humanizeSlug(slug);
	const singular = generatedSingular(plural);
	const invariant = /^(media|news|series|species)$/i.test(singular);
	return { singular, plural: singular === plural && !invariant ? generatedPlural(singular) : plural };
}

/**
 * Returns localized labels for Admin contexts. Missing configured values are
 * generated from the collection slug, with the fallback language taking priority.
 */
export function resolveCollectionLabels(
	slug: string,
	labels: CollectionLabels | undefined,
	language: string,
	fallbackLanguage: string,
): { singular: string; plural: string } {
	const defaults = getDefaultCollectionLabels(slug);
	return {
		singular: resolveConfiguredLabel(labels?.singular, language, fallbackLanguage, defaults.singular),
		plural: resolveConfiguredLabel(labels?.plural, language, fallbackLanguage, defaults.plural),
	};
}
