import type { Collection } from './flexi';
import type { Where } from './db';
import { flattenContainerFields } from './layout';

export const SEARCH_STRING_TYPES = ['text', 'textarea', 'slug', 'upload'];
export const SEARCH_TERM_MAX = 100;

function stringTypes(field: { type: string }): boolean {
	return SEARCH_STRING_TYPES.includes(field.type);
}

export function searchableFieldsFor(collection: Collection): string[] {
	const set = new Set<string>();
	if (collection.admin?.searchFields) {
		set.add('id');
		if (collection.admin.useAsTitle) set.add(collection.admin.useAsTitle);
		for (const name of collection.admin.searchFields) set.add(name);
		return [...set];
	}
	if (collection.admin?.useAsTitle) set.add(collection.admin.useAsTitle);
	else set.add('id');
	for (const field of flattenContainerFields(collection.fields)) {
		if (stringTypes(field)) set.add(field.name);
	}
	return [...set];
}

export function buildSearchWhere(collection: Collection, term: string): Where {
	const fields = searchableFieldsFor(collection);
	return { or: fields.map((name) => ({ [name]: { like: term } })) };
}