import type { en } from './languages/en.js';

export type PluralCategory = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other';

export type PluralTranslation = {
	readonly one: string;
	readonly other: string;
	readonly [category: string]: string;
};

export type TranslationDictionary = {
	readonly [key: string]: string | PluralTranslation | TranslationDictionary;
};

type IsPlural<T> = T extends { readonly one: string; readonly other: string } ? true : false;

export type TranslationShape<T> = {
	readonly [K in keyof T]: T[K] extends string
		? string
		: IsPlural<T[K]> extends true
			? { readonly [P in keyof T[K]]: string } & Partial<Record<PluralCategory, string>>
			: T[K] extends object
				? TranslationShape<T[K]>
				: never;
};

export type DeepPartial<T> = T extends string
	? string
	: T extends object
		? { readonly [K in keyof T]?: DeepPartial<T[K]> } &
			(T extends { readonly one: string; readonly other: string }
				? Partial<Record<PluralCategory, string>>
				: unknown)
		: T;

export type TranslationVariables = Readonly<Record<string, string | number>>;

/** Canonical dictionary used to infer the built-in Admin translation keys. */
export type DefaultTranslationsObject = typeof en;

export type SupportedLanguage = 'en' | 'es' | 'ca' | 'fr';

/** Complete built-in locale resources, keyed by their language code. */
export type SupportedLanguages<T extends TranslationDictionary = DefaultTranslationsObject> = {
	readonly [Language in SupportedLanguage]: TranslationShape<T>;
};

export type TranslationPath<T> = {
	[K in keyof T & string]: T[K] extends string
		? K
		: T[K] extends { readonly one: string; readonly other: string }
			? K
			: T[K] extends object
				? `${K}.${TranslationPath<T[K]>}`
				: never;
}[keyof T & string];

export type TranslationKey = TranslationPath<DefaultTranslationsObject>;
