import type { Collection, CollectionField, Global, FlexiCmsConfig } from '../flexi/types';
import { APIError } from '../local-api/errors';
import { normalizeVersionsConfig } from './config';
import { hasLocalizedFields } from '../localization/fields';
import type { LocaleResolution } from '../localization/resolve';

const STATUS_FIELD: CollectionField = {
	name: '_status',
	type: 'select',
	label: 'Status',
	options: [
		{ label: 'Draft', value: 'draft' },
		{ label: 'Published', value: 'published' },
	],
	defaultValue: 'draft',
	// Paridad Payload: el estado se gestiona con las acciones publish/draft,
	// no como un select editable en el formulario.
	admin: { components: { Field: false } },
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

/** R6.1: el `_status` se localiza automáticamente. */
export function isStatusLocalized(
	owner: Collection | Global,
	scope: 'collection' | 'global',
	config: FlexiCmsConfig | undefined,
): boolean {
	if (!config?.localization) return false;
	if (!draftsEnabled(owner, scope)) return false;
	return hasLocalizedFields(owner);
}

/**
 * Parte de la resolución de locale necesaria para evaluar `_status`. Acepta
 * solo `activeLocale`/`fallbackChain` para compartirla entre vistas SSR y
 * componentes cliente (que no tienen la config completa).
 */
export type StatusLocale = Pick<LocaleResolution, 'activeLocale' | 'fallbackChain'>;

/**
 * `_status === 'published'` resistente al `_status` localizado (R6.1): con
 * `localization`, la fila y los snapshots de versión guardan un mapa por locale,
 * así que la comparación directa contra un string siempre falla.
 */
export function isPublishedForLocale(status: unknown, locale: StatusLocale | null): boolean {
	return statusForLocale(status, locale) === 'published';
}

/**
 * Valor de `_status` para el locale activo de una resolución (R3.2): si es un
 * mapa por locale, devuelve el del locale activo (o fallback); si es string,
 * lo devuelve tal cual. Usado por el ciclo drafts y el listado Admin.
 */
export function statusForLocale(value: unknown, resolution: StatusLocale | null): unknown {
	if (value && typeof value === 'object' && !Array.isArray(value) && resolution) {
		const direct = (value as Record<string, unknown>)[resolution.activeLocale];
		if (direct !== undefined && direct !== null) return direct;
		for (const code of resolution.fallbackChain) {
			const candidate = (value as Record<string, unknown>)[code];
			if (candidate !== undefined && candidate !== null) return candidate;
		}
	}
	return value;
}

export function injectDraftStatusField<T extends Collection | Global>(
	owner: T,
	scope: 'collection' | 'global',
	config?: FlexiCmsConfig,
): T {
	if (!draftsEnabled(owner, scope)) return owner;
	const localized = isStatusLocalized(owner, scope, config);
	const configured = owner.fields.find((field) => 'name' in field && field.name === '_status');
	const configuredAdmin = (configured as { admin?: Record<string, unknown> } | undefined)?.admin;
	const configuredComponents = (configuredAdmin as { components?: Record<string, unknown> } | undefined)?.components;
	const mergedAdmin = {
		...(STATUS_FIELD as { admin?: Record<string, unknown> }).admin,
		...(configuredAdmin ?? {}),
		components: {
			...((STATUS_FIELD as { admin?: { components?: Record<string, unknown> } }).admin?.components ?? {}),
			...(configuredComponents ?? {}),
		},
	};
	const field: CollectionField = configured
		? {
			...STATUS_FIELD,
			...configured,
			type: 'select',
			options: STATUS_OPTIONS,
			defaultValue: (configured as { defaultValue?: unknown }).defaultValue ?? 'draft',
			admin: mergedAdmin,
			...(localized ? { localized: true } : {}),
		} as CollectionField
		: { ...STATUS_FIELD, ...(localized ? { localized: true } : {}) };
	const fields = configured
		? owner.fields.map((current) => current === configured ? field as typeof current : current)
		: [...owner.fields, field];
	return { ...owner, fields };
}