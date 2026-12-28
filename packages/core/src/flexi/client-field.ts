import type { CollectionField, ConfiguredLabel, FieldType, UIFieldLink } from './types';
import type { RichTextEditorConfig } from '@flexicms/richtext/server';
import type { Where } from '@flexicms/db';
import { isPlainWhere, validateFieldConfig } from './config-helpers';
import { effectiveUnique } from '../slug';
import { formatFieldLabel } from './labels';
import { resolveBlocks } from './blocks';
import { FIELD_AI_DESCRIPTOR_SYMBOL } from '../admin/field-ai-meta';
import {
	serializeFieldFunction,
	type SerializedFieldFunction,
} from './field-functions';

export {
	isSerializedFieldFunction,
	rehydrateFieldFunction,
	serializeFieldFunction,
} from './field-functions';
export type { SerializedFieldFunction } from './field-functions';

/** Opciones admin del campo enviadas al cliente (whitelist de `admin`, R3.2). */
export interface ClientAdminField {
	description?: string;
	placeholder?: string;
	autoComplete?: string;
	rows?: number;
	readOnly?: boolean;
	hidden?: boolean;
	disabled?: boolean;
	width?: number;
	/** Área del formulario del Admin donde se presenta el campo. Omisión = `main`. */
	position?: 'main' | 'sidebar';
	style?: Record<string, string>;
	className?: string;
	/** Lenguaje del campo `code` (code/spec R2, `admin.language`). */
	language?: string;
	/** Disposición del campo `radio` (radio/spec R2). */
	layout?: 'horizontal' | 'vertical';
	/** Incremento del campo `number` (number/spec R2). */
	step?: number;
	/** Permite limpiar la selección del `select` (select/spec R2). */
	isClearable?: boolean;
	/** Select con búsqueda (select/spec R2; UI pendiente). */
	isSearchable?: boolean;
	/** Estado inicial de las filas existentes de `array`/`blocks` (array/spec R2). */
	initCollapsed?: boolean;
	/** Estado inicial de las filas nuevas de `array`/`blocks` (default `false`). */
	insertCollapsed?: boolean;
	/** Estado inicial de los bloques existentes en `richText` (default `false`). */
	initBlocksCollapsed?: boolean;
	/** Estado inicial de los bloques nuevos en `richText` (default `false`). */
	insertBlocksCollapsed?: boolean;
	/** Permitir reordenar filas de `array` (array/spec R2, default `true`). */
	isSortable?: boolean;
	/** Texto del botón "añadir fila" de `array` (array/spec R2). */
	addRowLabel?: string;
	/** Label de cada fila de `array` (array/spec R2, extensión FlexiCMS): nombre de
	 *  campo o función serializada `(row, index) => string`. */
	rowLabel?: string | SerializedFieldFunction | null;
	/** Columnas de la tabla de `join` (join admin R5). */
	defaultColumns?: string[];
	/** Control "crear relacionado" de `join` (join admin R5, default `true`). */
	allowCreate?: boolean;
	/** Ocultar la columna Type de la tabla de `join` (join admin R5, default `false`). */
	disableRowTypes?: boolean;
	link?: UIFieldLink;
	/** Serializada con `serializeFieldFunction` (R3.3). */
	condition?: SerializedFieldFunction | null;
	/** Componentes custom del Admin referenciados por path (`"/src/.../X.svelte"` o `"pkg/mod#Export"`). */
	components?: {
		/** `false` desactiva el render del campo en el formulario (paridad Payload). */
		Field?: string | false;
		beforeInput?: string | string[];
		afterInput?: string | string[];
		/** Celda custom del List View (field-components R8). */
		Cell?: string;
		/** Reemplazo del label en el form (field-components R9, solo rama estándar). */
		Label?: string;
		/** Reemplazo del error de validación (field-components R10, solo rama estándar). */
		Error?: string;
		/** Reemplazo de `admin.description` (field-components R11, solo rama estándar). */
		Description?: string;
	};
}

/**
 * Representación de un campo 100% JSON-serializable que viaja al Admin (R3.2).
 * El Admin nunca recibe `hooks`, `access` ni funciones sin serializar.
 */
export interface ClientField {
	name: string;
	type: FieldType;
	label: ConfiguredLabel;
	/** Label dinámico serializado (`collapsible`): `(args: { data, path }) => ConfiguredLabel`. */
	labelFunction?: SerializedFieldFunction | null;
	required: boolean;
	unique?: boolean;
	hasMany?: boolean;
	relationTo?: string | string[];
	maxDepth?: number;
	writeProtected?: boolean;
	hidden?: boolean;
	saveToJWT?: boolean | string;
	admin?: ClientAdminField;
	minLength?: number;
	maxLength?: number;
	min?: number;
	max?: number;
	options?: { label: string; value: string }[];
	/** Validación custom serializada (R3.3/R5). */
	validate?: SerializedFieldFunction | null;
	/** Estático o función serializada (`{ __flexicmsFn }`) (R3.3/R6). */
	defaultValue?: unknown;
	/** Labels singular/plural para la UI de `array`/`blocks` (array/spec R2). */
	labels?: { singular?: ConfiguredLabel; plural?: ConfiguredLabel };
	/** Mínimo de filas de `array` (array/spec R2). */
	minRows?: number;
	/** Máximo de filas de `array` (array/spec R2). */
	maxRows?: number;
	/** Campos anidados de `array`/`group`/`row`/`collapsible` (recursivo, R3.2). */
	fields?: ClientField[];
	/** Pestañas de `tabs` (tabs/spec R3). */
	tabs?: ClientTabConfig[];
	/** Bloques de `blocks` (recursivo; resuelto con `blockReferences` o local, R3.2 blocks). */
	blocks?: ClientBlockConfig[];
	/** Slugs de bloques referenciados a nivel config (`blocks` debe estar vacío). */
	blockReferences?: string[];
	/** `filterOptions` serializada (R3.3/R4.4 blocks). */
	filterOptions?: Where | SerializedFieldFunction | null;
	/** `slugify` custom serializada (`type: 'slug'`, slug/spec R2). */
	slugify?: SerializedFieldFunction | null;
	displayPreview?: boolean;
	/** Config JSON-serializable del editor (`type: 'richText'`, R5.7–R5.10). */
	editor?: RichTextEditorConfig;
}

/** Pestaña de un campo `tabs` viajando al Admin (tabs/spec R3, serializable). */
export interface ClientTabConfig {
	name?: string;
	label: ConfiguredLabel;
	description?: string;
	/** Solo `condition` del `admin` de la pestaña (serializada). */
	admin?: ClientAdminField;
	fields: ClientField[];
}

/** Config de un bloque viajando al Admin (blocks/spec R3, serializable). */
export interface ClientBlockConfig {
	slug: string;
	/** `labels.singular` o fallback a `slug`. */
	label: ConfiguredLabel;
	labels?: { singular?: ConfiguredLabel; plural?: ConfiguredLabel };
	/** `admin.disableBlockName` (R3). */
	disableBlockName?: boolean;
	/** `admin.group` (R3). */
	group?: string;
	/** Override del estado inicial del bloque al cargar (solo init). */
	initCollapsed?: boolean;
	fields: ClientField[];
}

const ADMIN_WHITELIST = [
	'description',
	'placeholder',
	'autoComplete',
	'rows',
	'readOnly',
	'hidden',
	'disabled',
	'width',
	'position',
	'style',
	'className',
	'language',
	'layout',
	'step',
	'isClearable',
	'isSearchable',
	'initCollapsed',
	'insertCollapsed',
	'initBlocksCollapsed',
	'insertBlocksCollapsed',
	'isSortable',
	'addRowLabel',
	'defaultColumns',
	'allowCreate',
	'disableRowTypes',
	'link',
	'components',
] as const;

/**
 * Materializa defaults (`label ??= name`, `required ??= false`, `index`/`unique`)
 * y valida cada campo reutilizando las reglas de `validateConfig` (R3.1).
 * La existencia de colecciones destino (`relationTo`) se verifica solo en `validateConfig`
 * (aquí no hay acceso al set global de colecciones).
 */
export function sanitizeFields(fields: readonly CollectionField[]): CollectionField[] {
	return fields.map((field) => {
		const errors: string[] = [];
		validateFieldConfig('field', field, errors, fields, new Set<string>(), false);
		if (errors.length > 0) {
			throw new Error(`FlexiCMS: config de campo inválida — ${errors.join('; ')}`);
		}
		const clean: Record<string, unknown> = {};
		for (const [key, value] of Object.entries(field)) {
			if (value === undefined) continue;
			clean[key] = value;
		}
		const rawName = (field as { name?: string }).name;
		const sanitized: Record<string, unknown> = {
			...clean,
			// Default Payload-style: sin `label` configurado se muestra el name
			// formateado (`userSurname` → 'User Surname', `postal_code` → 'Postal_code').
			label: clean.label ?? formatFieldLabel(rawName ?? ''),
			required: clean.required === true,
			index: clean.index === true,
			unique: clean.unique === true,
		};
		if (field.type === 'array' && Array.isArray((field as { fields?: CollectionField[] }).fields)) {
			sanitized.fields = sanitizeFields(
				(field as { fields: CollectionField[] }).fields,
			);
		}
		if (field.type === 'group' && Array.isArray((field as { fields?: CollectionField[] }).fields)) {
			sanitized.fields = sanitizeFields(
				(field as { fields: CollectionField[] }).fields,
			);
		}
		if (
			(field.type === 'row' || field.type === 'collapsible') &&
			Array.isArray((field as { fields?: CollectionField[] }).fields)
		) {
			sanitized.fields = sanitizeFields(
				(field as { fields: CollectionField[] }).fields,
			);
		}
		if (field.type === 'tabs' && Array.isArray((field as { tabs?: { fields?: CollectionField[] }[] }).tabs)) {
			sanitized.tabs = (field as { tabs: { fields: CollectionField[] }[] }).tabs.map((tab) => ({
				...tab,
				fields: sanitizeFields(tab.fields),
			}));
		}
		if (field.type === 'blocks' && Array.isArray((field as { blocks?: { fields: CollectionField[] }[] }).blocks)) {
			sanitized.blocks = (field as { blocks: { fields: CollectionField[] }[] }).blocks.map((block) => ({
				...block,
				fields: sanitizeFields(block.fields),
			}));
		}
		// Preserva el descriptor saneado de field-ai (clave símbolo no enumerable).
		const aiDescriptor = (field as unknown as Record<symbol, unknown>)[FIELD_AI_DESCRIPTOR_SYMBOL];
		if (aiDescriptor !== undefined) {
			Object.defineProperty(sanitized, FIELD_AI_DESCRIPTOR_SYMBOL, {
				value: aiDescriptor,
				enumerable: false,
				configurable: true,
				writable: true,
			});
		}
		return sanitized as unknown as CollectionField;
	});
}

/** Copia solo las props serializables de un campo hacia el Admin (R3.2). */
export function toClientField(field: CollectionField): ClientField {
	const fieldName = (field as { name?: string }).name;
	const rawLabel = field.label;
	const staticLabel = typeof rawLabel === 'function' ? undefined : rawLabel;
	const client: ClientField = {
		name: fieldName ?? '',
		type: field.type,
		// Un label función viaja serializado en `labelFunction`; `label` queda como
		// fallback estático (vacío en collapsible porque no tiene `name`).
		label: staticLabel ?? formatFieldLabel(fieldName ?? ''),
		required: field.required === true,
	};
	if (typeof rawLabel === 'function') {
		client.labelFunction = serializeFieldFunction(rawLabel);
	}

	if (effectiveUnique(field)) client.unique = true;
	if (field.hasMany === true) client.hasMany = true;
	if (field.relationTo !== undefined) client.relationTo = field.relationTo;
	if (field.type === 'join') {
		client.relationTo = (field as { collection?: string }).collection;
		if (client.relationTo === undefined) delete client.relationTo;
	}
	if (field.maxDepth !== undefined) client.maxDepth = field.maxDepth;
	else if (field.type === 'upload') client.maxDepth = 0;
	if (field.type === 'upload' && typeof (field as { displayPreview?: unknown }).displayPreview === 'boolean') {
		client.displayPreview = (field as { displayPreview: boolean }).displayPreview;
	}
	if (field.writeProtected === true) client.writeProtected = true;
	if (field.hidden === true) client.hidden = true;
	if (field.saveToJWT !== undefined) client.saveToJWT = field.saveToJWT;

	const raw = field as unknown as Record<string, unknown>;
	const num = (v: unknown): number | undefined =>
		typeof v === 'number' && Number.isFinite(v) ? v : undefined;
	const minLength = num(raw.minLength);
	const maxLength = num(raw.maxLength);
	const min = num(raw.min);
	const max = num(raw.max);
	if (minLength !== undefined) client.minLength = minLength;
	if (maxLength !== undefined) client.maxLength = maxLength;
	if (min !== undefined) client.min = min;
	if (max !== undefined) client.max = max;

	const minRows = num(raw.minRows);
	const maxRows = num(raw.maxRows);
	if (minRows !== undefined) client.minRows = minRows;
	if (maxRows !== undefined) client.maxRows = maxRows;

	if (raw.labels && typeof raw.labels === 'object') {
		const labels = raw.labels as { singular?: ConfiguredLabel; plural?: ConfiguredLabel };
		if (labels.singular || labels.plural) client.labels = labels;
	}

	if (Array.isArray(raw.options)) {
		client.options = raw.options as { label: string; value: string }[];
	}

	if (field.type === 'array' && Array.isArray((field as { fields?: CollectionField[] }).fields)) {
		client.fields = toClientFields((field as { fields: readonly CollectionField[] }).fields);
	}

	if (field.type === 'group' && Array.isArray((field as { fields?: CollectionField[] }).fields)) {
		client.fields = toClientFields((field as { fields: readonly CollectionField[] }).fields);
	}

	if ((field.type === 'row' || field.type === 'collapsible') && Array.isArray((field as { fields?: CollectionField[] }).fields)) {
		client.fields = toClientFields((field as { fields: readonly CollectionField[] }).fields);
	}

	if (field.type === 'tabs' && Array.isArray((field as { tabs?: ClientTabConfig[] }).tabs)) {
		client.tabs = ((field as { tabs: { label?: string; name?: string; description?: string; fields?: CollectionField[] }[] }).tabs).map(
			(ct: {
					label?: string;
					name?: string;
					description?: string;
					admin?: { condition?: unknown };
					fields?: CollectionField[];
				}) => {
					const tab: ClientTabConfig = {
						label: ct.label ?? defaultTabLabel(ct.name),
						fields: toClientFields(ct.fields ?? []),
					};
					if (ct.name !== undefined) tab.name = ct.name;
					if (ct.description !== undefined) tab.description = ct.description;
					if (typeof ct.admin?.condition === 'function') {
						tab.admin = { condition: serializeFieldFunction(ct.admin.condition) } as ClientAdminField;
					}
					return tab;
				},
		);
	}

	if (field.type === 'slug') {
		const slugify = (field as { slugify?: unknown }).slugify;
		if (typeof slugify === 'function') client.slugify = serializeFieldFunction(slugify);
	}

	if (field.type === 'upload') {
		const filterOptions = (field as { filterOptions?: unknown }).filterOptions;
		if (
			filterOptions !== undefined &&
			typeof filterOptions !== 'function' &&
			isPlainWhere(filterOptions) &&
			isJsonSerializable(filterOptions)
		) {
			client.filterOptions = filterOptions as Where;
		}
	}

	if (field.type === 'blocks') {
		const bf = field as CollectionField & { blockReferences?: string[] };
		const resolved = resolveBlocks(field);
		if (resolved.length > 0) {
			client.blocks = resolved.map((block) => {
				const cb: ClientBlockConfig = {
					slug: block.slug,
					label: block.labels?.singular ?? block.slug,
					fields: toClientFields(block.fields),
				};
				if (block.labels && (block.labels.singular || block.labels.plural)) cb.labels = block.labels;
				if (block.admin?.disableBlockName === true) cb.disableBlockName = true;
				if (block.admin?.group !== undefined) cb.group = block.admin.group;
				if (block.admin?.initCollapsed !== undefined) cb.initCollapsed = block.admin.initCollapsed;
				return cb;
			});
		}
		if (Array.isArray(bf.blockReferences) && bf.blockReferences.length > 0) {
			client.blockReferences = bf.blockReferences;
		}
		if (typeof (bf as { filterOptions?: unknown }).filterOptions === 'function') {
			client.filterOptions = serializeFieldFunction(
				(bf as { filterOptions: (args: { siblingData: Record<string, unknown> }) => string[] | true })
					.filterOptions,
			);
		}
	}

	if (field.type === 'richText') {
		const editorConfig = (field as { editor?: unknown }).editor;
		if (editorConfig !== undefined && isJsonSerializable(editorConfig)) {
			client.editor = editorConfig as RichTextEditorConfig;
		}
	}

	const admin = field.admin;
	if (admin || (field.type === 'upload' && field.hasMany === true)) {
		const ca: ClientAdminField = {};
		for (const key of ADMIN_WHITELIST) {
			const value = (admin as Record<string, unknown> | undefined)?.[key];
			if (value !== undefined) (ca as Record<string, unknown>)[key] = value;
		}
		if (field.type === 'upload' && field.hasMany === true && ca.isSortable === undefined) {
			ca.isSortable = true;
		}
		if (typeof admin?.condition === 'function') {
			ca.condition = serializeFieldFunction(admin.condition);
		}
		const rowLabel = (admin as Record<string, unknown> | undefined)?.rowLabel;
		if (typeof rowLabel === 'function') {
			ca.rowLabel = serializeFieldFunction(rowLabel);
		} else if (rowLabel !== undefined) {
			ca.rowLabel = rowLabel as string;
		}
		if (Object.keys(ca).length > 0) client.admin = ca;
	}

	if (field.validate !== undefined) {
		client.validate = serializeFieldFunction(field.validate);
	}

	if (typeof raw.defaultValue === 'function') {
		client.defaultValue = serializeFieldFunction(raw.defaultValue) as SerializedFieldFunction;
	} else if (raw.defaultValue !== undefined) {
		client.defaultValue = raw.defaultValue;
	}

	assertClientSerializable(client);
	return client;
}

/** Mapea un array de campos con `toClientField` (R3.2, recursivo para `array`). */
export function toClientFields(fields: readonly CollectionField[]): ClientField[] {
	return fields.map((field) => toClientField(field));
}

/** Label por defecto de una pestaña sin `label` (tabs/spec R1.3): `seo_title` → `Seo title`. */
function defaultTabLabel(name: string | undefined): string {
	return (name ?? '')
		.replace(/[-_]+/g, ' ')
		.replace(/\b\w/g, (c) => c.toUpperCase())
		.trim();
}

function hasFunction(value: unknown): boolean {
	if (typeof value === 'function') return true;
	if (Array.isArray(value)) return value.some(hasFunction);
	if (value && typeof value === 'object') return Object.values(value).some(hasFunction);
	return false;
}

function isJsonSerializable(value: unknown): boolean {
	if (hasFunction(value)) return false;
	try {
		JSON.stringify(value);
		return true;
	} catch {
		return false;
	}
}

/**
 * Assert en desarrollo (R3.2 DoD): ninguna prop no serializable debe llegar al
 * cliente. Lanza si queda cualquier `function` o si el objeto no es JSON-plano.
 */
function assertClientSerializable(value: unknown): void {
	if (!((import.meta as any).env?.DEV ?? false)) return;
	if (hasFunction(value)) {
		throw new Error('FlexiCMS: un campo intenta enviar funciones al cliente (no serializable)');
	}
	try {
		JSON.stringify(value);
	} catch {
		throw new Error('FlexiCMS: un campo contiene valores no serializables a JSON');
	}
}
