import type { Collection, CollectionField, Global } from '../flexi/types';
import { APIError } from '../local-api/errors';
import { normalizeVersionsConfig } from './config';

const STATUS_FIELD: CollectionField = {
	name: '_status',
	type: 'select',
	label: 'Status',
	options: [
		{ label: 'Draft', value: 'draft' },
		{ label: 'Published', value: 'published' },
	],
	defaultValue: 'draft',
	admin: { position: 'sidebar' },
};
const STATUS_OPTIONS = (STATUS_FIELD as Extract<CollectionField, { type: 'select' }>).options;

export function draftsEnabled(owner: Collection | Global, scope: 'collection' | 'global'): boolean {
	return normalizeVersionsConfig(owner, scope).drafts.enabled;
}

export function resolveDraftWriteMode(
	owner: Collection | Global,
	scope: 'collection' | 'global',
	options: { draft?: boolean; autosave?: boolean },
): { isDraft: boolean; autosave: boolean; validate: boolean } {
	const settings = normalizeVersionsConfig(owner, scope).drafts;
	if (options.draft === true && !settings.enabled) {
		throw new APIError(`Drafts is not enabled for '${owner.slug}'`, 400);
	}
	if (options.autosave === true && (!settings.enabled || !settings.autosave.enabled)) {
		throw new APIError(`Autosave is not enabled for '${owner.slug}'`, 400);
	}
	return {
		isDraft: options.draft === true || options.autosave === true,
		autosave: options.autosave === true,
		validate: settings.validate,
	};
}

export function injectDraftStatusField<T extends Collection | Global>(owner: T, scope: 'collection' | 'global'): T {
	if (!draftsEnabled(owner, scope)) return owner;
	const configured = owner.fields.find((field) => 'name' in field && field.name === '_status');
	const field: CollectionField = configured
		? {
			...STATUS_FIELD,
			...configured,
			type: 'select',
			options: STATUS_OPTIONS,
			defaultValue: (configured as { defaultValue?: unknown }).defaultValue ?? 'draft',
		} as CollectionField
		: STATUS_FIELD;
	const fields = configured
		? owner.fields.map((current) => current === configured ? field as typeof current : current)
		: [...owner.fields, field];
	return { ...owner, fields };
}
