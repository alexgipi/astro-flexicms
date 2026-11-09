import type { DeepPartial, TranslationDictionary, TranslationPath, TranslationVariables } from './types.js';
import type { en } from './languages/en.js';

export type TranslationOverrides<T extends TranslationDictionary = typeof en> = DeepPartial<T> & Record<string, unknown>;
export type TranslationResources<T extends TranslationDictionary = typeof en> = Readonly<
	Record<string, TranslationOverrides<T>>
>;
export type TranslationOverrideResources<T extends TranslationDictionary = typeof en> = Readonly<
	Record<string, TranslationOverrides<T>>
>;

export interface CreateTranslatorOptions<T extends TranslationDictionary = typeof en> {
	language: string;
	fallbackLanguage?: string;
	translations: TranslationResources<NoInfer<T>>;
	overrides?: TranslationOverrideResources<NoInfer<T>>;
}

export type Translator<T extends TranslationDictionary = typeof en> = (
	key: TranslationPath<T>,
	variables?: TranslationVariables,
) => string;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Deeply merges translation objects without mutating either input. */
export function mergeTranslations<T extends TranslationDictionary>(
	base: T,
	override?: TranslationOverrides<T>,
): T;
export function mergeTranslations<T extends TranslationDictionary>(
	base: TranslationOverrides<T>,
	override?: TranslationOverrides<T>,
): TranslationOverrides<T>;
export function mergeTranslations<T extends TranslationDictionary>(
	base: TranslationOverrides<T>,
	override?: TranslationOverrides<T>,
): TranslationOverrides<T> {
	if (!override) return base;

	const merge = (baseValue: unknown, overrideValue: unknown): unknown => {
		if (!isRecord(baseValue) || !isRecord(overrideValue)) return overrideValue;

		const result: Record<string, unknown> = { ...baseValue };
		for (const [key, value] of Object.entries(overrideValue)) {
			if (value === undefined) continue;
			result[key] = key in baseValue ? merge(baseValue[key], value) : value;
		}
		return result;
	};

	return merge(base, override) as TranslationOverrides<T>;
}

function getPath(resource: unknown, path: string): unknown {
	return path.split('.').reduce<unknown>((current, segment) => {
		if (!isRecord(current)) return undefined;
		return current[segment];
	}, resource);
}

function interpolate(value: string, variables?: TranslationVariables): string {
	return value.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (marker, name: string) => {
		const replacement = variables?.[name];
		return replacement === undefined ? marker : String(replacement);
	});
}

function pluralVariant(value: unknown, category: Intl.LDMLPluralRule): string | undefined {
	if (typeof value === 'string') return value;
	if (!isRecord(value)) return undefined;
	const variant = value[category] ?? value.other;
	return typeof variant === 'string' ? variant : undefined;
}

/** Creates a pure translator backed by the supplied language resources. */
export function createTranslator<T extends TranslationDictionary = typeof en>(
	options: CreateTranslatorOptions<T>,
): Translator<T> {
	const resources: Record<string, TranslationOverrides<T>> = {};
	for (const [language, resource] of Object.entries(options.translations)) {
		resources[language] = mergeTranslations(resource, options.overrides?.[language]);
	}
	for (const [language, override] of Object.entries(options.overrides ?? {})) {
		if (!(language in resources)) {
			resources[language] = mergeTranslations({} as TranslationOverrides<T>, override);
		}
	}

	return (key, variables) => {
		const fallbackLanguage = options.fallbackLanguage ?? 'en';
		const active = getPath(resources[options.language], key);
		const fallback = getPath(resources[fallbackLanguage], key);
		const count = typeof variables?.count === 'number' ? variables.count : 0;
		let category: Intl.LDMLPluralRule;
		try {
			category = new Intl.PluralRules(options.language).select(count);
		} catch {
			category = new Intl.PluralRules(fallbackLanguage).select(count);
		}
		const resolved = pluralVariant(active, category) ?? pluralVariant(fallback, category) ?? key;
		return interpolate(resolved, variables);
	};
}

/** Returns a language's autonym, falling back to its code if Intl lacks it. */
export function getLanguageName(language: string): string {
	try {
		return new Intl.DisplayNames([language], { type: 'language' }).of(language) ?? language;
	} catch {
		return language;
	}
}
