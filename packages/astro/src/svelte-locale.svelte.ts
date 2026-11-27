import { getContext, onMount, setContext } from 'svelte';
import { LOCALE_KEY } from '@flexicms/core/preferences';
import type { AdminLocaleClientConfig } from './localization.js';

const ADMIN_LOCALE_CONTEXT = Symbol('flexicms-admin-locale');
export const ADMIN_LOCALE_CHANGE_EVENT = 'flexicms:admin-locale-change';

interface LocaleChangeDetail {
	locale: string;
	instanceId: string;
}

export interface AdminLocaleContext {
	locale: {
		readonly activeLocale: string;
		readonly defaultLocale: string;
		readonly locales: readonly { code: string; rtl?: boolean }[];
		readonly rtl: boolean;
		setLocale: (locale: string) => boolean;
	};
}

/**
 * Inicializa el locale de contenido de una raíz Svelte del Admin (R8). El
 * selector del header y los formularios (DocForm/GlobalView) son islas
 * distintas: comparten instancia de petición y se sincronizan por evento, el
 * mismo puente por-isla que usa el idioma de interfaz (svelte-i18n.svelte.ts).
 * Sin `config` hereda el contexto de la raíz que la contiene (FormDrawer).
 */
export function provideLocale(config?: AdminLocaleClientConfig): AdminLocaleContext {
	if (!config) {
		const inherited = getContext<AdminLocaleContext | undefined>(ADMIN_LOCALE_CONTEXT);
		if (inherited) return inherited;
		throw new Error('[flexicms:admin:locale] provideLocale() requires an Admin locale config at the Svelte root');
	}
	const currentConfig = config;
	const known = new Set(currentConfig.locales.map((locale) => locale.code));
	let activeLocale = $state(known.has(currentConfig.activeLocale) ? currentConfig.activeLocale : currentConfig.defaultLocale);

	function setLocale(nextLocale: string): boolean {
		if (!known.has(nextLocale) || nextLocale === activeLocale) return false;
		activeLocale = nextLocale;
		if (typeof document !== 'undefined') {
			document.dispatchEvent(new CustomEvent<LocaleChangeDetail>(ADMIN_LOCALE_CHANGE_EVENT, {
				detail: { locale: nextLocale, instanceId: currentConfig.instanceId },
			}));
		}
		if (typeof fetch !== 'undefined') {
			void fetch('/api/admin/preferences', {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ key: LOCALE_KEY, value: nextLocale }),
			}).catch(() => {
				// La página queda actualizada aunque la persistencia falle.
			});
		}
		return true;
	}

	const context: AdminLocaleContext = {
		locale: {
			get activeLocale() { return activeLocale; },
			get defaultLocale() { return currentConfig.defaultLocale; },
			get locales() { return currentConfig.locales; },
			get rtl() {
				return currentConfig.locales.find((locale) => locale.code === activeLocale)?.rtl === true;
			},
			setLocale,
		},
	};
	setContext(ADMIN_LOCALE_CONTEXT, context);

	onMount(() => {
		const onLocaleChange = (event: Event) => {
			const detail = (event as CustomEvent<LocaleChangeDetail>).detail;
			if (!detail || detail.instanceId !== currentConfig.instanceId || !known.has(detail.locale)) return;
			activeLocale = detail.locale;
		};
		document.addEventListener(ADMIN_LOCALE_CHANGE_EVENT, onLocaleChange);
		return () => document.removeEventListener(ADMIN_LOCALE_CHANGE_EVENT, onLocaleChange);
	});

	return context;
}

/** Contexto de locale de la raíz Admin más cercana; `undefined` sin localización. */
export function getAdminLocale(): AdminLocaleContext | undefined {
	return getContext<AdminLocaleContext | undefined>(ADMIN_LOCALE_CONTEXT);
}
