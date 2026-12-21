/** Client-only helpers; this entry intentionally does not import the Node integration. */
export { getTranslation, provideTranslation, ADMIN_I18N_CHANGE_EVENT } from './svelte-i18n.svelte';
export type { AdminTranslationContext } from './svelte-i18n.svelte';
export type { AdminI18nClientConfig } from './i18n';
export { resolveConfiguredLabel, resolveFieldLabel } from '@flexicms/core/flexi/labels';
