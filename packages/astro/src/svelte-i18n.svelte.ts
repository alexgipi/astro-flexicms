import { getContext, onMount, setContext } from 'svelte';
import { createTranslator, getLanguageName } from '@flexicms/translations';
import type { TranslationDictionary, TranslationKey, TranslationVariables } from '@flexicms/translations';
import { LANGUAGE_KEY } from '@flexicms/core/preferences';
import { resolveConfiguredLabel } from '@flexicms/core/flexi/labels';
import { ADMIN_I18N_RESOURCES_ELEMENT_ID } from './admin-i18n-constants';
import {
	ADMIN_I18N_CHANGE_EVENT,
	nextAdminLanguageFromChange,
	type AdminLanguageChangeDetail,
} from './admin-i18n-sync';
import type { AdminI18nClientConfig } from './i18n.js';

export { ADMIN_I18N_CHANGE_EVENT } from './admin-i18n-sync';

const ADMIN_I18N_CONTEXT = Symbol('flexicms-admin-i18n');

let cachedClientResources: Record<string, TranslationDictionary> | undefined;

/**
 * En SSR las islas reciben `config.resources` (prop no enumerable). En cliente
 * Astro no lo serializa en las props; los diccionarios se leen una vez del
 * script JSON que el layout incrusta (`ADMIN_I18N_RESOURCES_ELEMENT_ID`).
 */
function resolveResources(config: AdminI18nClientConfig): Record<string, TranslationDictionary> {
	const own = (config as { resources?: Record<string, TranslationDictionary> }).resources;
	if (own) return own;
	if (cachedClientResources) return cachedClientResources;
	if (typeof document !== 'undefined') {
		const element = document.getElementById(ADMIN_I18N_RESOURCES_ELEMENT_ID);
		if (element?.textContent) {
			try {
				cachedClientResources = JSON.parse(element.textContent) as Record<string, TranslationDictionary>;
				return cachedClientResources;
			} catch {
				// JSON inválido: se degrada a diccionario vacío.
			}
		}
	}
	return {};
}

export interface AdminTranslationContext {
	t: (key: TranslationKey, variables?: TranslationVariables) => string;
	i18n: {
		readonly language: string;
		readonly fallbackLanguage: string;
		readonly languages: readonly { code: string; name: string }[];
		setLanguage: (language: string) => boolean;
	};
}

/** Initialize one Svelte root; descendants share this root's context only. */
export function provideTranslation(config?: AdminI18nClientConfig): AdminTranslationContext {
	if (!config) {
		const inherited = getContext<AdminTranslationContext | undefined>(ADMIN_I18N_CONTEXT);
		if (inherited) return inherited;
		throw new Error('[flexicms:admin:i18n] provideTranslation() requires an Admin i18n config at the Svelte root');
	}
	const currentConfig = config;
	const resources = resolveResources(currentConfig);
	let language = $state(currentConfig.language);
	let translator = $derived(createTranslator({
		language,
		fallbackLanguage: currentConfig.fallbackLanguage,
		translations: resources,
	}));
	const languages = currentConfig.availableLanguages.map((code) => ({
		code,
		name: getLanguageName(code),
	}));
	const t = (key: TranslationKey, variables?: TranslationVariables) => translator(key, variables);

	function updateMarkedMarkup(nextLanguage: string) {
		const activeTranslator = createTranslator({
			language: nextLanguage,
			fallbackLanguage: currentConfig.fallbackLanguage,
			translations: resources,
		});
		const root = document.documentElement;
		if (root.dataset.flexicmsI18nInstance !== currentConfig.instanceId) return;
		root.lang = nextLanguage;
		for (const element of document.querySelectorAll<HTMLElement>('[data-flexicms-i18n-key]')) {
			const owner = element.closest<HTMLElement>('[data-flexicms-i18n-instance]');
			if (owner && owner.dataset.flexicmsI18nInstance !== currentConfig.instanceId) continue;
			const key = element.dataset.flexicmsI18nKey as TranslationKey;
			let variables: TranslationVariables | undefined;
			try {
				variables = element.dataset.flexicmsI18nParams
					? JSON.parse(element.dataset.flexicmsI18nParams)
					: undefined;
			} catch {
				variables = undefined;
			}
			try {
				const localizedVariables = JSON.parse(element.dataset.flexicmsI18nLocalizedParams ?? '{}') as Record<
					string,
					{ label?: string | Record<string, string>; fallback?: string }
				>;
				const resolvedVariables: Record<string, string | number> = { ...(variables ?? {}) };
				for (const [name, value] of Object.entries(localizedVariables)) {
					resolvedVariables[name] = resolveConfiguredLabel(value.label, nextLanguage, currentConfig.fallbackLanguage, value.fallback ?? '');
				}
				variables = resolvedVariables;
			} catch {
				// Ignore malformed localized interpolation data.
			}
			const suffix = element.dataset.flexicmsI18nSuffix ?? '';
			element.textContent = `${activeTranslator(key, variables)}${suffix}`;
		}
		for (const element of document.querySelectorAll<HTMLElement>('[data-flexicms-i18n-attributes]')) {
			const owner = element.closest<HTMLElement>('[data-flexicms-i18n-instance]');
			if (owner && owner.dataset.flexicmsI18nInstance !== currentConfig.instanceId) continue;
			try {
				const attributes = JSON.parse(element.dataset.flexicmsI18nAttributes ?? '{}') as Record<
					string,
					{ key: TranslationKey; variables?: TranslationVariables }
				>;
				for (const [attribute, value] of Object.entries(attributes)) {
					element.setAttribute(attribute, activeTranslator(value.key, value.variables));
				}
			} catch {
				// Ignore malformed markers rather than interrupting the language change.
			}
		}
		for (const element of document.querySelectorAll<HTMLElement>('[data-flexicms-admin-label]')) {
			const owner = element.closest<HTMLElement>('[data-flexicms-i18n-instance]');
			if (owner && owner.dataset.flexicmsI18nInstance !== currentConfig.instanceId) continue;
			try {
				const config = JSON.parse(element.dataset.flexicmsAdminLabel ?? '{}') as {
					label?: string | Record<string, string>;
					fallback?: string;
					suffix?: string;
				};
				element.textContent = `${resolveConfiguredLabel(config.label, nextLanguage, currentConfig.fallbackLanguage, config.fallback ?? '')}${config.suffix ?? ''}`;
			} catch {
				// Ignore malformed configured-label markers.
			}
		}
	}

	function applyLanguage(nextLanguage: string): boolean {
		language = nextLanguage;
		if (typeof document !== 'undefined') {
			updateMarkedMarkup(nextLanguage);
			document.dispatchEvent(new CustomEvent<AdminLanguageChangeDetail>(ADMIN_I18N_CHANGE_EVENT, {
				detail: { language: nextLanguage, instanceId: currentConfig.instanceId },
			}));
		}
		if (typeof fetch !== 'undefined') {
			void fetch('/api/admin/preferences', {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ key: LANGUAGE_KEY, value: nextLanguage }),
			}).catch(() => {
				// The current page remains updated even when persistence is unavailable.
			});
		}
		return true;
	}

	async function loadLanguageResources(nextLanguage: string): Promise<boolean> {
		if (resources[nextLanguage]) return true;
		try {
			const response = await fetch(`/api/admin/i18n/${encodeURIComponent(nextLanguage)}`, {
				headers: { Accept: 'application/json' },
			});
			if (!response.ok) return false;
			const payload = (await response.json()) as { resources?: TranslationDictionary };
			if (!payload.resources || typeof payload.resources !== 'object') return false;
			resources[nextLanguage] = payload.resources;
			return true;
		} catch {
			return false;
		}
	}

	function setLanguage(nextLanguage: string): boolean {
		if (!currentConfig.availableLanguages.includes(nextLanguage) || nextLanguage === language) return false;
		if (resources[nextLanguage]) return applyLanguage(nextLanguage);
		// El layout solo incrusta el idioma activo y el fallback; el resto se
		// carga bajo demanda y se aplica al terminar (sin recargar la página).
		void loadLanguageResources(nextLanguage).then((loaded) => {
			if (!loaded || !currentConfig.availableLanguages.includes(nextLanguage)) return;
			applyLanguage(nextLanguage);
		});
		return true;
	}

	const context: AdminTranslationContext = {
		t,
		i18n: {
			get language() { return language; },
			fallbackLanguage: currentConfig.fallbackLanguage,
			languages,
			setLanguage,
		},
	};
	setContext(ADMIN_I18N_CONTEXT, context);

	onMount(() => {
		const onLanguageChange = (event: Event) => {
			const next = nextAdminLanguageFromChange(
				(event as CustomEvent<AdminLanguageChangeDetail>).detail,
				currentConfig.instanceId,
				currentConfig.availableLanguages,
			);
			if (next !== null) language = next;
		};
		document.addEventListener(ADMIN_I18N_CHANGE_EVENT, onLanguageChange);
		return () => document.removeEventListener(ADMIN_I18N_CHANGE_EVENT, onLanguageChange);
	});

	return context;
}

/** Read the nearest Admin root's translations or fail with an actionable error. */
export function getTranslation(): AdminTranslationContext {
	const context = getContext<AdminTranslationContext | undefined>(ADMIN_I18N_CONTEXT);
	if (!context) {
		throw new Error('[flexicms:admin:i18n] getTranslation() must be used inside an Admin Svelte root initialized with provideTranslation()');
	}
	return context;
}
