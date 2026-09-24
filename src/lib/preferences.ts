import type { CollectionField } from './flexi/types';
import { flattenContainerFields } from './layout';

export const SIDEBAR_KEY = 'flexicms-admin-sidebar';
export const COLUMNS_KEY_PREFIX = 'flexicms-admin-columns-';

export function columnsKey(slug: string): string {
	return `${COLUMNS_KEY_PREFIX}${slug}`;
}

export function isColumnsKey(key: string): boolean {
	return key.startsWith(COLUMNS_KEY_PREFIX);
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