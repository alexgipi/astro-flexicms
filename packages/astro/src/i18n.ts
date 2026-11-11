import { en } from '@flexicms/translations/languages/en';
import { createTranslator } from '@flexicms/translations';
import { mergeTranslations } from '@flexicms/translations/utilities';
import type { TranslationDictionary, TranslationKey, TranslationVariables } from '@flexicms/translations';
import type { AdminI18nConfig, AdminTranslationDictionary, Collection, FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { LANGUAGE_KEY } from '@flexicms/core/preferences';
import { resolveCollectionLabels } from '@flexicms/core/flexi/labels';
import flexicmsConfig from '@flexicms/config';

const BUILTIN_RESOURCES: Record<string, TranslationDictionary> = { en };
const DEFAULT_SUPPORTED_LANGUAGES: Record<string, AdminTranslationDictionary> = { en };
const DEFAULT_FALLBACK_LANGUAGE = 'en';

export { LANGUAGE_KEY };

export interface ResolvedAdminI18n {
	fallbackLanguage: string;
	supportedLanguages: Record<string, AdminTranslationDictionary>;
	translations: Record<string, Record<string, unknown>>;
}

export interface AdminI18nClientConfig {
	language: string;
	fallbackLanguage: string;
	resources: Record<string, TranslationDictionary>;
	availableLanguages: string[];
	instanceId: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isTranslationValue(value: unknown): boolean {
	if (typeof value === 'string') return true;
	return isRecord(value) && Object.values(value).every(isTranslationValue);
}

function isTranslationDictionary(value: unknown): value is Record<string, unknown> {
	return isRecord(value) && Object.keys(value).length > 0 && Object.values(value).every(isTranslationValue);
}

function invalidConfig(message: string): never {
	throw new Error(`[flexicms:admin:i18n] ${message}`);
}

export function getAdminI18nConfig(config: FlexiCmsConfig | undefined | null): ResolvedAdminI18n {
	const i18n: AdminI18nConfig = config?.admin?.i18n ?? {};
	const fallbackLanguage = i18n.fallbackLanguage ?? DEFAULT_FALLBACK_LANGUAGE;
	const supportedLanguages = i18n.supportedLanguages ?? { ...DEFAULT_SUPPORTED_LANGUAGES };
	const translations = i18n.translations ?? {};
	if (typeof fallbackLanguage !== 'string' || fallbackLanguage.trim() === '') {
		invalidConfig('fallbackLanguage must be a non-empty language code');
	}
	if (!isRecord(supportedLanguages) || Object.keys(supportedLanguages).length === 0) {
		invalidConfig('supportedLanguages must be a non-empty object of language resources');
	}
	for (const [language, dictionary] of Object.entries(supportedLanguages)) {
		if (!language.trim() || !isTranslationDictionary(dictionary)) {
			invalidConfig(`supportedLanguages["${language}"] must be a non-empty translation dictionary`);
		}
	}
	if (!isRecord(translations)) {
		invalidConfig('translations must be an object indexed by language code');
	}
	for (const [language, dictionary] of Object.entries(translations)) {
		if (!isRecord(dictionary) || !Object.values(dictionary).every(isTranslationValue)) {
			invalidConfig(`translations for "${language}" must be a nested object of strings`);
		}
	}
	if (!BUILTIN_RESOURCES[fallbackLanguage] && !supportedLanguages[fallbackLanguage]) {
		invalidConfig(`fallbackLanguage "${fallbackLanguage}" must have a resolvable translation dictionary`);
	}
	return {
		fallbackLanguage,
		supportedLanguages: supportedLanguages as Record<string, AdminTranslationDictionary>,
		translations: translations as Record<string, Record<string, unknown>>,
	};
}

export function resolveAdminLanguage(cookieValue: unknown, config: FlexiCmsConfig | undefined | null): string {
	const { fallbackLanguage, supportedLanguages } = getAdminI18nConfig(config);
	if (typeof cookieValue === 'string' && Object.hasOwn(supportedLanguages, cookieValue)) {
		return cookieValue;
	}
	return fallbackLanguage;
}

export function createAdminTranslator(language: string, config: FlexiCmsConfig | undefined | null) {
	const { fallbackLanguage, supportedLanguages, translations } = getAdminI18nConfig(config);
	const lang = Object.hasOwn(supportedLanguages, language) ? language : fallbackLanguage;
	const resources: Record<string, TranslationDictionary> = {};
	for (const [code, dictionary] of Object.entries(supportedLanguages)) {
		const builtIn = BUILTIN_RESOURCES[code];
		const base = builtIn ? mergeTranslations(builtIn, dictionary as any) : dictionary;
		resources[code] = mergeTranslations(base as any, translations[code] as any) as TranslationDictionary;
	}
	if (!resources[fallbackLanguage]) {
		const fallback = BUILTIN_RESOURCES[fallbackLanguage] ?? supportedLanguages[fallbackLanguage];
		resources[fallbackLanguage] = mergeTranslations(
			fallback as any,
			translations[fallbackLanguage] as any,
		) as TranslationDictionary;
	}
	return createTranslator({
		language: lang,
		fallbackLanguage,
		translations: resources,
	});
}

/** Serializable, request-scoped state used to initialize each hydrated Svelte root. */
export function getAdminI18nClientConfig(
	cookieValue: unknown,
	config: FlexiCmsConfig | undefined | null,
	locals: object,
): AdminI18nClientConfig {
	const resolved = getAdminI18nConfig(config);
	const language = resolveAdminLanguage(cookieValue, config);
	const resources: Record<string, TranslationDictionary> = {};
	for (const [code, dictionary] of Object.entries(resolved.supportedLanguages)) {
		const builtIn = BUILTIN_RESOURCES[code];
		const base = builtIn ? mergeTranslations(builtIn, dictionary as any) : dictionary;
		resources[code] = mergeTranslations(base as any, resolved.translations[code] as any) as TranslationDictionary;
	}
	if (!resources[resolved.fallbackLanguage]) {
		const fallback = BUILTIN_RESOURCES[resolved.fallbackLanguage] ?? resolved.supportedLanguages[resolved.fallbackLanguage];
		resources[resolved.fallbackLanguage] = mergeTranslations(
			fallback as any,
			resolved.translations[resolved.fallbackLanguage] as any,
		) as TranslationDictionary;
	}
	const requestLocals = locals as { __flexicmsAdminI18nInstanceId?: string };
	requestLocals.__flexicmsAdminI18nInstanceId ??= globalThis.crypto.randomUUID();
	return {
		language,
		fallbackLanguage: resolved.fallbackLanguage,
		resources,
		availableLanguages: Object.keys(resolved.supportedLanguages),
		instanceId: requestLocals.__flexicmsAdminI18nInstanceId,
	};
}

export function getAdminI18nPageContext(cookieValue: unknown, config: FlexiCmsConfig | undefined | null) {
	const language = resolveAdminLanguage(cookieValue, config);
	return { language, t: createAdminTranslator(language, config) };
}

/** Resolve collection labels for an SSR page using its active Admin language. */
export function getAdminCollectionLabels(
	collection: Pick<Collection, 'slug' | 'labels'>,
	language: string,
	config: FlexiCmsConfig | undefined | null,
) {
	const { fallbackLanguage } = getAdminI18nConfig(config);
	return resolveCollectionLabels(collection.slug, collection.labels, language, fallbackLanguage);
}

/** Marks user-configured text so the Admin language bridge can refresh it live. */
export function getAdminConfiguredLabelAttributes(
	label: string | Record<string, string> | undefined,
	fallback: string,
	suffix = '',
): Record<string, string> {
	return {
		'data-flexicms-admin-label': JSON.stringify({ label, fallback, suffix }),
	};
}

/**
 * Marks SSR text so the client-side language bridge can update only strings
 * owned by FlexiCMS. Values remain in escaped data attributes, never HTML.
 */
export function getAdminI18nTextAttributes(
	key: TranslationKey,
	variables?: TranslationVariables,
): Record<string, string> {
	return {
		'data-flexicms-i18n-key': key,
		...(variables ? { 'data-flexicms-i18n-params': JSON.stringify(variables) } : {}),
	};
}

export function getAdminI18nAttributeAttributes(
	attributes: Readonly<Record<string, { key: TranslationKey; variables?: TranslationVariables }>>,
): Record<string, string> {
	return { 'data-flexicms-i18n-attributes': JSON.stringify(attributes) };
}

/** Marks localized configuration values interpolated into an Admin-owned string. */
export function getAdminI18nLocalizedVariableAttributes(
	variables: Readonly<Record<string, { label: string | Record<string, string> | undefined; fallback: string }>>,
): Record<string, string> {
	return { 'data-flexicms-i18n-localized-params': JSON.stringify(variables) };
}

export function getFlexicmsConfig(): FlexiCmsConfig | undefined {
	return flexicmsConfig as FlexiCmsConfig | undefined;
}
