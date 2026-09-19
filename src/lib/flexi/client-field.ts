import type { CollectionField, FieldType } from './types';
import { validateFieldConfig } from './config-helpers';
import { resolveBlocks } from './blocks';

/** Función de campo serializada a `fn.toString()` (R3.3). */
export interface SerializedFieldFunction {
	__flexicmsFn: string;
}

export function isSerializedFieldFunction(value: unknown): value is SerializedFieldFunction {
	return Boolean(
		value &&
			typeof value === 'object' &&
			typeof (value as SerializedFieldFunction).__flexicmsFn === 'string',
	);
}

/** Serializa una función con `fn.toString()`; devuelve `null` si no es función. */
export function serializeFieldFunction(fn: unknown): SerializedFieldFunction | null {
	if (typeof fn !== 'function') return null;
	return { __flexicmsFn: fn.toString() };
}

/**
 * Rehidrata una función serializada con `new Function('return (' + source + ')')()` (R3.3).
 * Devuelve `null` si el valor no es una función serializada o falla la rehidratación.
 */
export function rehydrateFieldFunction<T = unknown>(value: unknown): T | null {
	if (!isSerializedFieldFunction(value)) return null;
	try {
		// eslint-disable-next-line no-new-func
		return new Function(`return (${value.__flexicmsFn})`)() as T;
	} catch {
		if (import.meta.env?.DEV) {
			console.warn('FlexiCMS: no se pudo rehidratar la función de campo', value.__flexicmsFn);
		}
		return null;
	}
}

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
	position?: 'left' | 'center' | 'right' | 'fill';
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
	/** Estado inicial de las filas de `array` (array/spec R2). */
	initCollapsed?: boolean;
	/** Permitir reordenar filas de `array` (array/spec R2, default `true`). */
	isSortable?: boolean;
	/** Texto del botón "añadir fila" de `array` (array/spec R2). */
	addRowLabel?: string;
	/** Serializada con `serializeFieldFunction` (R3.3). */
	condition?: SerializedFieldFunction | null;
}

/**
 * Representación de un campo 100% JSON-serializable que viaja al Admin (R3.2).
 * El Admin nunca recibe `hooks`, `access` ni funciones sin serializar.
 */
export interface ClientField {
	name: string;
	type: FieldType;
	label: string;
	required: boolean;
	unique?: boolean;
	hasMany?: boolean;
	relationTo?: string;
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
	labels?: { singular?: string; plural?: string };
	/** Mínimo de filas de `array` (array/spec R2). */
	minRows?: number;
	/** Máximo de filas de `array` (array/spec R2). */
	maxRows?: number;
	/** Campos anidados de `array` (recursivo, R3.2/R3 array). */
	fields?: ClientField[];
	/** Bloques de `blocks` (recursivo; resuelto con `blockReferences` o local, R3.2 blocks). */
	blocks?: ClientBlockConfig[];
	/** Slugs de bloques referenciados a nivel config (`blocks` debe estar vacío). */
	blockReferences?: string[];
	/** `filterOptions` serializada (R3.3/R4.4 blocks). */
	filterOptions?: SerializedFieldFunction | null;
}

/** Config de un bloque viajando al Admin (blocks/spec R3, serializable). */
export interface ClientBlockConfig {
	slug: string;
	/** `labels.singular` o fallback a `slug`. */
	label: string;
	labels?: { singular?: string; plural?: string };
	/** `admin.disableBlockName` (R3). */
	disableBlockName?: boolean;
	/** `admin.group` (R3). */
	group?: string;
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
	'isSortable',
	'addRowLabel',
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
		const sanitized: Record<string, unknown> = {
			...clean,
			label: clean.label ?? field.name,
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
		if (field.type === 'blocks' && Array.isArray((field as { blocks?: { fields: CollectionField[] }[] }).blocks)) {
			sanitized.blocks = (field as { blocks: { fields: CollectionField[] }[] }).blocks.map((block) => ({
				...block,
				fields: sanitizeFields(block.fields),
			}));
		}
		return sanitized as unknown as CollectionField;
	});
}

/** Copia solo las props serializables de un campo hacia el Admin (R3.2). */
export function toClientField(field: CollectionField): ClientField {
	const client: ClientField = {
		name: field.name,
		type: field.type,
		label: field.label ?? field.name,
		required: field.required === true,
	};

	if (field.unique === true) client.unique = true;
	if (field.hasMany === true) client.hasMany = true;
	if (field.relationTo !== undefined) client.relationTo = field.relationTo;
	if (field.maxDepth !== undefined) client.maxDepth = field.maxDepth;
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
		const labels = raw.labels as { singular?: string; plural?: string };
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

	const admin = field.admin;
	if (admin) {
		const ca: ClientAdminField = {};
		for (const key of ADMIN_WHITELIST) {
			const value = (admin as Record<string, unknown>)[key];
			if (value !== undefined) (ca as Record<string, unknown>)[key] = value;
		}
		if (typeof admin.condition === 'function') {
			ca.condition = serializeFieldFunction(admin.condition);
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

function hasFunction(value: unknown): boolean {
	if (typeof value === 'function') return true;
	if (Array.isArray(value)) return value.some(hasFunction);
	if (value && typeof value === 'object') return Object.values(value).some(hasFunction);
	return false;
}

/**
 * Assert en desarrollo (R3.2 DoD): ninguna prop no serializable debe llegar al
 * cliente. Lanza si queda cualquier `function` o si el objeto no es JSON-plano.
 */
function assertClientSerializable(value: unknown): void {
	if (!(import.meta.env?.DEV ?? false)) return;
	if (hasFunction(value)) {
		throw new Error('FlexiCMS: un campo intenta enviar funciones al cliente (no serializable)');
	}
	try {
		JSON.stringify(value);
	} catch {
		throw new Error('FlexiCMS: un campo contiene valores no serializables a JSON');
	}
}