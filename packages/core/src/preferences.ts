import type { CollectionField } from './flexi/types';
import { flattenContainerFields } from './layout';

export const SIDEBAR_KEY = 'flexicms-admin-sidebar';
export const NAV_OPEN_KEY = 'flexicms-admin-nav-open';
export const LANGUAGE_KEY = 'flexicms-admin-language';
/** Locale de CONTENUTO activo del Admin (R1.1: independiente del idioma de interfaz). */
export const LOCALE_KEY = 'flexicms-admin-locale';
export const ADMIN_THEME_KEY = 'flexicms-admin-theme';
export const COLUMNS_KEY_PREFIX = 'flexicms-admin-columns-';
export const COLLECTION_VIEW_KEY_PREFIX = 'flexicms-admin-view-';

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