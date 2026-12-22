import type { CollectionField } from './flexi/types';
import { flattenContainerFields } from './layout';

export const SIDEBAR_KEY = 'flexicms-admin-sidebar';
export const NAV_OPEN_KEY = 'flexicms-admin-nav-open';
export const CHAT_OPEN_KEY = 'flexicms-admin-chat-open';
export const LANGUAGE_KEY = 'flexicms-admin-language';
/** Locale de CONTENUTO activo del Admin (R1.1: independiente del idioma de interfaz). */
export const LOCALE_KEY = 'flexicms-admin-locale';
export const ADMIN_THEME_KEY = 'flexicms-admin-theme';
export const ADMIN_THEME_PREFERENCES = ['automatic', 'light', 'dark'] as const;
export type AdminThemePreference = (typeof ADMIN_THEME_PREFERENCES)[number];
export const DEFAULT_ADMIN_THEME_PREFERENCE: AdminThemePreference = 'automatic';

export function isAdminThemePreference(value: unknown): value is AdminThemePreference {
	return value === 'automatic' || value === 'light' || value === 'dark';
}

export function normalizeAdminThemePreference(value: unknown): AdminThemePreference {
	return isAdminThemePreference(value) ? value : DEFAULT_ADMIN_THEME_PREFERENCE;
}
export const COLUMNS_KEY_PREFIX = 'flexicms-admin-columns-';
export const COLLECTION_VIEW_KEY_PREFIX = 'flexicms-admin-view-';
/** live-preview: panel abierto por colección (cookie booleana, como NAV_OPEN_KEY). */
export const LIVE_PREVIEW_KEY_PREFIX = 'flexicms-admin-live-preview-';

export type CollectionViewMode = 'list' | 'grid';

export function columnsKey(slug: string): string {
	return `${COLUMNS_KEY_PREFIX}${slug}`;
}

export function isColumnsKey(key: string): boolean {
	return key.startsWith(COLUMNS_KEY_PREFIX);
}

export function collectionViewKey(slug: string): string {
	return `${COLLECTION_VIEW_KEY_PREFIX}${slug}`;
}

export function isCollectionViewKey(key: string): boolean {
	return key.startsWith(COLLECTION_VIEW_KEY_PREFIX);
}

/** live-preview: clave de cookie por slug de colección. */
export function livePreviewKey(slug: string): string {
	return `${LIVE_PREVIEW_KEY_PREFIX}${slug}`;
}

export function isLivePreviewKey(key: string): boolean {
	return key.startsWith(LIVE_PREVIEW_KEY_PREFIX);
}

/** live-preview: solo `true` persiste como abierto; todo lo demás es cerrado. */
export function sanitizeLivePreview(value: unknown): boolean {
	return value === true;
}

export function sanitizeCollectionView(value: unknown): CollectionViewMode {
	return value === 'grid' ? 'grid' : 'list';
}

export function sanitizeColumns(visible: unknown, fields: readonly CollectionField[]): string[] {
	if (!Array.isArray(visible)) return [];
	const all = new Set([
		'id',
		'createdAt',
		'updatedAt',
		...flattenContainerFields(fields).map((f) => f.name),
	]);
	const out: string[] = [];
	for (const name of visible) {
		if (typeof name === 'string' && all.has(name) && !out.includes(name)) out.push(name);
	}
	return out;
}