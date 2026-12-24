import { z } from 'zod';
import type { SortKey, Where } from '@flexicms/db';
import type {
	Collection,
	CollectionField,
	FlexiCmsConfig,
	Global,
} from '@flexicms/core/flexi/types';
import { getCollection, getGlobal } from '@flexicms/core/flexi/config-helpers';
import { resolveBlocks } from '@flexicms/core/flexi/blocks';
import { flattenContainerFields, isLayoutField } from '@flexicms/core/layout';
import { resolveAccess } from '@flexicms/core/access';
import { AUTH_HIDDEN_FIELDS, hiddenFieldNames } from '@flexicms/core/auth/fields';
import { draftsEnabled } from '@flexicms/core/versions/status';
import { normalizeVersionsConfig } from '@flexicms/core/versions/config';
import {
	CONTENT_TOOL_LIMITS,
	type ContentToolsOptions,
} from '../content-options';
import {
	AiToolError,
	defineFlexiTool,
	type AssistantToolSet,
	type FlexiToolExecutionContext,
	type FlexiToolDefinition,
} from './tool';

export { CONTENT_TOOL_LIMITS };
export type { ContentToolsOptions };

export interface ResolvedContentToolsOptions {
	read: boolean;
	write: boolean;
	delete: boolean;
	/** `'*'` o lista explícita de slugs existentes en la config. */
	collections: '*' | string[];
	globals: '*' | string[];
}

function fail(message: string): never {
	throw new Error(`[flexicms:ai] contentTools: ${message}`);
}

function toolError(message: string): never {
	throw new AiToolError(message);
}

const SYSTEM_FIELDS = new Set(['id', 'createdAt', 'updatedAt', 'deletedAt', '_status']);
const FILTERABLE_SYSTEM_FIELDS = new Set(['id', 'createdAt', 'updatedAt', '_status']);
const EXCLUDED_FIELD_TYPES = new Set(['join', 'ui']);
const SORTABLE_SYSTEM_FIELDS = new Set(['createdAt', 'updatedAt']);
const OPTION_FIELD_TYPES = new Set(['select', 'radio']);
const ALLOWED_OPERATORS = new Set([
	'equals',
	'not_equals',
	'greater_than',
	'greater_than_equal',
	'less_than',
	'less_than_equal',
	'like',
	'contains',
	'not_contains',
	'in',
	'not_in',
	'all',
	'exists',
	'near',
	'within',
	'intersects',
]);

function readBooleanOption(
	key: string,
	value: unknown,
	fallback: boolean,
): boolean {
	if (value === undefined) return fallback;
	if (typeof value !== 'boolean') fail(`${key} debe ser boolean`);
	return value;
}

function resolveScopeList(
	name: 'collections' | 'globals',
	value: unknown,
	available: readonly string[],
): '*' | string[] {
	if (value === undefined || value === true || value === '*') return '*';
	if (Array.isArray(value)) {
		const out: string[] = [];
		const availableSet = new Set(available);
		for (const item of value) {
			if (typeof item !== 'string' || item.trim() === '') {
				fail(`${name} contiene un slug inválido`);
			}
			if (out.includes(item)) fail(`${name} contiene el slug repetido '${item}'`);
			if (!availableSet.has(item)) {
				fail(`${name}: slug inexistente en la configuración '${item}'`);
			}
			out.push(item);
		}
		return out;
	}
	fail(`${name} debe ser true, '*' o un array de slugs`);
}

/**
 * Valida y resuelve los defaults de `contentTools` (R1). `false` desactiva
 * todo el bloque y devuelve `null`.
 */
export function resolveContentToolsOptions(
	options: false | ContentToolsOptions | undefined,
	config: Pick<FlexiCmsConfig, 'collections' | 'globals'>,
): ResolvedContentToolsOptions | null {
	if (options === false) return null;
	if (options !== undefined && (typeof options !== 'object' || options === null || Array.isArray(options))) {
		fail('contentTools debe ser false o un objeto de opciones');
	}
	const raw = (options ?? {}) as Record<string, unknown>;
	for (const key of Object.keys(raw)) {
		if (!['read', 'write', 'delete', 'collections', 'globals'].includes(key)) {
			fail(`opción desconocida: ${key}`);
		}
	}
	const read = readBooleanOption('read', raw.read, true);
	const write = readBooleanOption('write', raw.write, false);
	const del = readBooleanOption('delete', raw.delete, false);
	if (del && !write) fail('delete: true requiere write: true');
	const collectionSlugs = (config.collections ?? []).map((collection) => collection.slug);
	const globalSlugs = (config.globals ?? []).map((global) => global.slug);
	const collections = resolveScopeList('collections', raw.collections, collectionSlugs);
	const globals = resolveScopeList('globals', raw.globals, globalSlugs);
	return { read, write, delete: del, collections, globals };
}

export function resolveAllowedCollectionSlugs(
	resolved: ResolvedContentToolsOptions,
	config: Pick<FlexiCmsConfig, 'collections'>,
): string[] {
	const all = (config.collections ?? []).map((collection) => collection.slug);
	return resolved.collections === '*' ? all : resolved.collections;
}

export function resolveAllowedGlobalSlugs(
	resolved: ResolvedContentToolsOptions,
	config: Pick<FlexiCmsConfig, 'globals'>,
): string[] {
	const all = (config.globals ?? []).map((global) => global.slug);
	return resolved.globals === '*' ? all : resolved.globals;
}

function toAiToolError(error: unknown): never {
	if (error instanceof AiToolError) throw error;
	if (error && typeof error === 'object' && (error as { safe?: unknown }).safe === true) throw error;
	const candidate = error as { status?: unknown; errors?: unknown; message?: unknown };
	const status = typeof candidate?.status === 'number' ? candidate.status : undefined;
	if (status === 400 && Array.isArray(candidate.errors)) {
		const messages = candidate.errors
			.slice(0, 3)
			.map((item) => {
				const entry = item as { field?: unknown; message?: unknown };
				return `${typeof entry.field === 'string' ? `${entry.field}: ` : ''}${String(entry.message ?? 'Invalid value')}`;
			})
			.join('; ');
		throw new AiToolError(messages || 'Validation error');
	}
	if (status !== undefined && status >= 400 && status < 500) {
		const message =
			typeof candidate.message === 'string' && candidate.message
				? candidate.message
				: 'Operation not allowed';
		throw new AiToolError(message.slice(0, 300));
	}
	throw error;
}

function requireCollection(flexicms: FlexiToolExecutionContext['flexicms'], slug: string): Collection {
	const collection = getCollection(flexicms.config, slug);
	if (!collection) toolError(`Unknown collection '${slug}'`);
	return collection;
}

function requireGlobal(flexicms: FlexiToolExecutionContext['flexicms'], slug: string): Global {
	const global = getGlobal(flexicms.config, slug);
	if (!global) toolError(`Unknown global '${slug}'`);
	return global;
}

function assertDraftAllowed(
	owner: Collection | Global,
	scope: 'collection' | 'global',
	draft: boolean | undefined,
): void {
	if (draft === true && !draftsEnabled(owner, scope)) {
		toolError(`Drafts is not enabled for '${owner.slug}'`);
	}
}

function assertAutosaveAllowed(
	owner: Collection | Global,
	scope: 'collection' | 'global',
	autosave: boolean | undefined,
): void {
	if (autosave === true) {
		const settings = normalizeVersionsConfig(owner, scope).drafts;
		if (!settings.enabled || !settings.autosave.enabled) {
			toolError(`Autosave is not enabled for '${owner.slug}'`);
		}
	}
}

function abortContext(ctx: FlexiToolExecutionContext): Record<string, unknown> | undefined {
	if (!ctx.req) return ctx.abortSignal ? { abortSignal: ctx.abortSignal } : undefined;
	return ctx.abortSignal ? { abortSignal: ctx.abortSignal } : undefined;
}

function baseOperationArgs(ctx: FlexiToolExecutionContext) {
	const context = abortContext(ctx);
	return {
		overrideAccess: false as const,
		user: ctx.user,
		req: ctx.req,
		...(context ? { context } : {}),
	};
}

function localizationArgs(input: { locale?: string; fallbackLocale?: string | false }) {
	return {
		...(input.locale !== undefined ? { locale: input.locale } : {}),
		...(input.fallbackLocale !== undefined ? { fallbackLocale: input.fallbackLocale } : {}),
	};
}

function localeSchema() {
	return z.string().min(1).max(64).optional();
}

function fallbackLocaleSchema() {
	return z.union([z.string().min(1).max(64), z.literal(false)]).optional();
}

function depthSchema() {
	return z
		.number()
		.int()
		.optional()
		.describe(
			`Depth 0-${CONTENT_TOOL_LIMITS.maxDepth} (default ${CONTENT_TOOL_LIMITS.defaultDepth}; values outside the range are clamped).`,
		);
}

function limitSchema() {
	return z
		.number()
		.int()
		.optional()
		.describe(
			`Limit 1-${CONTENT_TOOL_LIMITS.maxLimit} (default ${CONTENT_TOOL_LIMITS.defaultLimit}; values above the maximum are clamped).`,
		);
}

const selectSchema = z.record(z.string(), z.unknown()).optional();

function isSensitiveName(name: string): boolean {
	return (AUTH_HIDDEN_FIELDS as readonly string[]).includes(name) || name === 'salt' || name === 'hash';
}

function isHiddenField(field: CollectionField): boolean {
	const admin = (field as { admin?: { hidden?: unknown } }).admin;
	return (
		field.hidden === true ||
		admin?.hidden === true ||
		(field as { name?: string }).name === 'password' ||
		isSensitiveName((field as { name?: string }).name ?? '')
	);
}

/** Índice de campos efectivos top-level (layouts transparentes expandidos). */
function effectiveFields(fields: readonly CollectionField[]): CollectionField[] {
	return flattenContainerFields(fields) as CollectionField[];
}

function topField(owner: Collection | Global, name: string): CollectionField | undefined {
	return effectiveFields(owner.fields).find((field) => (field as { name?: string }).name === name);
}

function assertSelectAllowed(owner: Collection | Global, select: Record<string, unknown> | undefined): void {
	if (select === undefined) return;
	const keys = Object.keys(select);
	if (keys.length === 0) toolError('select must select at least one field');
	if (keys.length > CONTENT_TOOL_LIMITS.maxSelectKeys) {
		toolError(`select supports at most ${CONTENT_TOOL_LIMITS.maxSelectKeys} fields`);
	}
	const hidden = new Set(hiddenFieldNames(owner));
	for (const key of keys) {
		if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
			toolError(`Invalid select field '${key}'`);
		}
		const value = select[key];
		if (typeof value !== 'boolean' && (!value || typeof value !== 'object' || Array.isArray(value))) {
			toolError(`Invalid select value for '${key}'`);
		}
		if (hidden.has(key) || isSensitiveName(key)) {
			toolError(`Field '${key}' is not selectable`);
		}
		if (!SYSTEM_FIELDS.has(key) && !topField(owner, key)) {
			toolError(`Unknown select field '${key}'`);
		}
	}
}

function assertRealField(fields: readonly CollectionField[], fieldName: string): void {
	if (SYSTEM_FIELDS.has(fieldName) || isSensitiveName(fieldName)) {
		toolError(`'${fieldName}' is not a data field`);
	}
	const field = fields.find(
		(candidate) => (candidate as { name?: string }).name === fieldName,
	);
	if (!field) toolError(`Unknown field '${fieldName}'`);
	if (EXCLUDED_FIELD_TYPES.has(field.type) || field.hidden === true) {
		toolError(`Field '${fieldName}' is not available`);
	}
}

function fieldMap(fields: readonly CollectionField[]): Map<string, CollectionField> {
	const map = new Map<string, CollectionField>();
	for (const field of flattenContainerFields(fields)) {
		map.set(field.name, field);
	}
	return map;
}

function assertDataShape(
	fields: readonly CollectionField[],
	data: unknown,
	label = 'data',
): Record<string, unknown> {
	if (!data || typeof data !== 'object' || Array.isArray(data)) {
		toolError(`${label} must be an object`);
	}
	const entries = Object.entries(data as Record<string, unknown>);
	if (entries.length > CONTENT_TOOL_LIMITS.maxDataKeys) {
		toolError(`${label} has too many keys`);
	}
	const effective = fieldMap(fields);
	for (const [key] of entries) {
		if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
			toolError(`${label}: invalid field '${key}'`);
		}
		if (SYSTEM_FIELDS.has(key) || isSensitiveName(key)) {
			toolError(`${label}: system field '${key}' is not allowed`);
		}
		const field = effective.get(key);
		if (!field) toolError(`${label}: unknown field '${key}'`);
		if (EXCLUDED_FIELD_TYPES.has(field.type) || field.hidden === true) {
			toolError(`${label}: field '${key}' is not allowed`);
		}
		const value = (data as Record<string, unknown>)[key];
		if (field.type === 'group' && value !== null && value !== undefined) {
			assertDataShape(
				((field as CollectionField & { fields?: CollectionField[] }).fields ?? []),
				value,
				`${label}.${key}`,
			);
		}
	}
	return data as Record<string, unknown>;
}

function validateWhereValue(value: unknown, path: string): unknown {
	if (
		value === null ||
		typeof value === 'string' ||
		typeof value === 'number' ||
		typeof value === 'boolean'
	) {
		return value;
	}
	if (Array.isArray(value)) {
		if (value.some((item) => item !== null && !['string', 'number', 'boolean'].includes(typeof item))) {
			toolError(`Invalid where value for '${path}'`);
		}
		return value;
	}
	if (typeof value === 'object') {
		const record = value as Record<string, unknown>;
		if (Object.keys(record).length === 0) toolError(`Empty filter for '${path}'`);
		const out: Record<string, unknown> = {};
		for (const [operator, operand] of Object.entries(record)) {
			if (!ALLOWED_OPERATORS.has(operator)) {
				toolError(`Operator '${operator}' is not allowed`);
			}
			switch (operator) {
				case 'in':
				case 'not_in':
				case 'all':
					if (!Array.isArray(operand)) toolError(`'${operator}' requires an array`);
					break;
				case 'exists':
					if (typeof operand !== 'boolean') toolError(`'exists' requires a boolean`);
					break;
				case 'like':
				case 'contains':
				case 'not_contains':
					if (typeof operand !== 'string') toolError(`'${operator}' requires a string`);
					break;
				case 'near':
				case 'within':
				case 'intersects':
					if (!operand || typeof operand !== 'object') {
						toolError(`'${operator}' requires an object operand`);
					}
					break;
				default:
					if (operand !== null && typeof operand === 'object' && !(operand instanceof Date)) {
						toolError(`'${operator}' requires a scalar value`);
					}
			}
			out[operator] = operand;
		}
		return out;
	}
	toolError(`Invalid where value for '${path}'`);
}

function resolveWhereField(fields: readonly CollectionField[], path: string): void {
	if (typeof path !== 'string' || path.trim() === '') toolError('Invalid where field');
	const segments = path.split('.');
	if (
		segments.some(
			(segment) =>
				segment === '' ||
				segment === '__proto__' ||
				segment === 'constructor' ||
				segment === 'prototype',
		)
	) {
		toolError(`Invalid where field '${path}'`);
	}
	const head = segments[0];
	if (isSensitiveName(head)) toolError(`Field '${path}' is not allowed in where`);
	if (FILTERABLE_SYSTEM_FIELDS.has(head)) {
		if (segments.length > 1) toolError(`Invalid where field '${path}'`);
		return;
	}
	let currentFields: readonly CollectionField[] = fields;
	let field: CollectionField | undefined;
	for (let index = 0; index < segments.length; index++) {
		const segment = segments[index];
		if (/^\d+$/.test(segment)) toolError(`Numeric index not allowed in where field '${path}'`);
		field = fieldMap(currentFields).get(segment);
		if (!field) toolError(`Unknown where field '${path}'`);
		if (EXCLUDED_FIELD_TYPES.has(field.type) || field.hidden === true) {
			toolError(`Field '${path}' is not allowed in where`);
		}
		if (index < segments.length - 1) {
			if (field.type === 'group' || field.type === 'array') {
				currentFields = (field as CollectionField & { fields?: CollectionField[] }).fields ?? [];
			} else {
				toolError(`Cannot filter by nested field '${path}'`);
			}
		}
	}
}

function validateWhere(
	where: unknown,
	fields: readonly CollectionField[],
	depth = 0,
): Where | undefined {
	if (where === undefined) return undefined;
	if (depth > CONTENT_TOOL_LIMITS.maxWhereDepth) toolError('where is too deep');
	if (!where || typeof where !== 'object' || Array.isArray(where)) {
		toolError('where must be an object');
	}
	const out: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(where as Record<string, unknown>)) {
		if (key === 'and' || key === 'or') {
			if (!Array.isArray(value) || value.length === 0) {
				toolError(`'${key}' requires a non-empty array`);
			}
			out[key] = value.map((entry) => validateWhere(entry, fields, depth + 1));
			continue;
		}
		resolveWhereField(fields, key);
		out[key] = validateWhereValue(value, key);
	}
	return out as Where;
}

function parseSort(raw: unknown, fields: readonly CollectionField[]): SortKey[] | undefined {
	if (raw === undefined) return undefined;
	const rawList = typeof raw === 'string' ? [raw] : raw;
	if (!Array.isArray(rawList) || rawList.length === 0) toolError('Invalid sort');
	const keys: string[] = [];
	for (const entry of rawList) {
		if (typeof entry !== 'string') toolError('Invalid sort');
		for (const part of entry.split(',')) {
			const trimmed = part.trim();
			if (trimmed !== '') keys.push(trimmed);
		}
	}
	if (keys.length === 0) toolError('Invalid sort');
	if (keys.length > CONTENT_TOOL_LIMITS.maxSortKeys) {
		toolError(`sort supports at most ${CONTENT_TOOL_LIMITS.maxSortKeys} keys`);
	}
	const allowed = new Set<string>(
		flattenContainerFields(fields)
			.map((field) => field.name)
			.filter((name) => !SYSTEM_FIELDS.has(name) && !isSensitiveName(name)),
	);
	for (const system of SORTABLE_SYSTEM_FIELDS) allowed.add(system);
	const sort: SortKey[] = [];
	for (const key of keys) {
		let rawField = key;
		let direction: SortKey['direction'] = 'asc';
		if (rawField.startsWith('-')) {
			direction = 'desc';
			rawField = rawField.slice(1).trim();
		} else if (rawField.startsWith('+')) {
			rawField = rawField.slice(1).trim();
		}
		const parts = rawField.split(/\s+/);
		if (parts.length === 2 && /^(asc|desc)$/i.test(parts[1])) {
			direction = parts[1].toLowerCase() === 'desc' ? 'desc' : 'asc';
			rawField = parts[0];
		} else if (parts.length > 1) {
			rawField = '';
		}
		if (!rawField || !allowed.has(rawField)) {
			toolError(`Sort field '${rawField || key}' is not allowed`);
		}
		sort.push({ field: rawField, direction });
	}
	return sort;
}

/**
 * Los límites se aceptan como enteros en el schema (evita que el proveedor
 * rechace la llamada completa cuando el modelo pide, p. ej., `limit: 100`) y se
 * acotan aquí al rango efectivo de la tool.
 */
function ensureLimit(limit: number | undefined): number {
	if (limit === undefined) return CONTENT_TOOL_LIMITS.defaultLimit;
	return Math.min(Math.max(Math.trunc(limit), 1), CONTENT_TOOL_LIMITS.maxLimit);
}

function ensureDepth(depth: number | undefined): number {
	if (depth === undefined) return CONTENT_TOOL_LIMITS.defaultDepth;
	return Math.min(Math.max(Math.trunc(depth), 0), CONTENT_TOOL_LIMITS.maxDepth);
}

function ensurePage(page: number | undefined): number {
	if (page === undefined) return 1;
	return Math.max(Math.trunc(page), 1);
}

function compactFindOutput(output: unknown): unknown {
	if (!output || typeof output !== 'object' || Array.isArray(output)) return output;
	const record = output as Record<string, unknown>;
	const compact: Record<string, unknown> = {};
	for (const key of ['docs', 'totalDocs', 'limit', 'page', 'totalPages']) {
		if (Object.prototype.hasOwnProperty.call(record, key)) compact[key] = record[key];
	}
	return compact;
}

function documentIdOf(value: unknown): unknown {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
	return (value as Record<string, unknown>).id;
}

function modelOutput(value: unknown) {
	if (typeof value === 'string') return { type: 'text' as const, value };
	return { type: 'json' as const, value: value as any };
}

/** Metadatos compactos de campos, omitiendo `hidden` y campos sin `access.read`. */
async function describeFields(
	owner: Collection | Global,
	fields: readonly CollectionField[],
	config: FlexiCmsConfig,
	ctx: FlexiToolExecutionContext,
	depth = 0,
): Promise<Array<Record<string, unknown>>> {
	if (depth > 6) return [];
	const out: Array<Record<string, unknown>> = [];
	const req = { user: ctx.user ?? null, collection: owner, config, flexicms: ctx.flexicms as any };
	for (const rawField of fields as readonly any[]) {
		const field = rawField as CollectionField;
		if (field.type === 'ui') continue;
		if (isLayoutField(field)) {
			if (field.type === 'group' && (field as { name?: string }).name) {
				// handled below (named group is not layout by isLayoutField)
			} else {
				const children = await describeFields(
					owner,
					(field as { fields?: CollectionField[] }).fields ?? [],
					config,
					ctx,
					depth,
				);
				out.push(...children);
				continue;
			}
		}
		if (field.type === 'tabs') {
			for (const tab of (field as { tabs?: { name?: string; fields?: CollectionField[] }[] }).tabs ?? []) {
				if (tab.name) {
					const children = await describeFields(owner, tab.fields ?? [], config, ctx, depth + 1);
					out.push({ name: tab.name, type: 'group', fields: children });
				} else {
					out.push(...(await describeFields(owner, tab.fields ?? [], config, ctx, depth)));
				}
			}
			continue;
		}
		const name = rawField.name as string | undefined;
		if (!name || isHiddenField(field)) continue;
		const allowed = await resolveAccess({
			owner: field,
			operation: 'read',
			req: req as any,
		}).catch(() => false);
		if (allowed !== true) continue;
		if (EXCLUDED_FIELD_TYPES.has(field.type)) continue;
		const meta: Record<string, unknown> = { name, type: field.type };
		if (rawField.required === true) meta.required = true;
		if (rawField.localized === true) meta.localized = true;
		if (rawField.hasMany === true) meta.hasMany = true;
		if (field.type === 'relationship' || field.type === 'upload') {
			if (rawField.relationTo !== undefined) meta.relationTo = rawField.relationTo;
		}
		if (OPTION_FIELD_TYPES.has(field.type)) {
			const options = (rawField.options as Array<{ value?: unknown; label?: unknown }> | undefined) ?? [];
			meta.options = options
				.slice(0, 100)
				.map((option) => ({
					value: option.value,
					...(option.label !== undefined ? { label: option.label } : {}),
				}));
		}
		if (field.type === 'group' || field.type === 'array') {
			const children = await describeFields(
				owner,
				(rawField.fields as CollectionField[] | undefined) ?? [],
				config,
				ctx,
				depth + 1,
			);
			if (children.length > 0) meta.fields = children;
		}
		if (field.type === 'blocks' || (field.type === 'richText' && rawField.blocks !== undefined)) {
			const blocks = resolveBlocks(field, config);
			if (blocks.length > 0) {
				const blockMetas: Array<Record<string, unknown>> = [];
				for (const block of blocks) {
					const blockFields = await describeFields(owner, block.fields ?? [], config, ctx, depth + 2);
					blockMetas.push({ slug: block.slug, fields: blockFields });
				}
				meta.blocks = blockMetas;
			}
		}
		out.push(meta);
	}
	return out;
}

function stripHiddenDocument(doc: unknown, owner: Collection | Global): unknown {
	if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return doc;
	const hidden = new Set(hiddenFieldNames(owner));
	const out: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(doc as Record<string, unknown>)) {
		if (hidden.has(key) || isSensitiveName(key)) continue;
		out[key] = value;
	}
	return out;
}

function collectionEnumSchema(slugs: string[]) {
	return z.enum(slugs as [string, ...string[]]);
}

function buildDataSchema() {
	return z.record(z.string(), z.unknown());
}

/**
 * Factoría de tools `content_*` (R2, R3). Devuelve `FlexiToolDefinition`s que
 * se resuelven con el runtime de `resolveFlexiTools`/`createFlexiAgent` o el
 * chat handler; todas las operaciones usan la Local API con
 * `overrideAccess: false`, `user` y `req`.
 */
export function createContentTools(args: {
	config: FlexiCmsConfig;
	options?: false | ContentToolsOptions;
}): AssistantToolSet {
	const resolved = resolveContentToolsOptions(args.options, args.config);
	if (!resolved) return {};
	const config = args.config;
	const collectionSlugs = resolveAllowedCollectionSlugs(resolved, config);
	const globalSlugs = resolveAllowedGlobalSlugs(resolved, config);
	const tools: Record<string, FlexiToolDefinition<any, any>> = {};
	const collectionEnum = collectionSlugs.length > 0 ? collectionEnumSchema(collectionSlugs) : null;
	const globalEnum = globalSlugs.length > 0 ? collectionEnumSchema(globalSlugs) : null;

	if (resolved.read) {
		tools.content_describe = defineFlexiTool({
			description:
				'List allowed collections/globals and compact field metadata (name, type, required, localized, options, relationTo, blocks). Hidden fields and fields without read access are omitted. Read-only.',
			inputSchema: z.strictObject({}),
			execute: async (_input, ctx) => {
				const collections: Array<Record<string, unknown>> = [];
				for (const slug of collectionSlugs) {
					const collection = getCollection(config, slug);
					if (!collection) continue;
					const fields = await describeFields(collection, collection.fields, config, ctx);
					collections.push({ slug, fields });
				}
				const globals: Array<Record<string, unknown>> = [];
				for (const slug of globalSlugs) {
					const global = getGlobal(config, slug);
					if (!global) continue;
					const fields = await describeFields(global, global.fields, config, ctx);
					globals.push({ slug, fields });
				}
				return { collections, globals };
			},
		});

		if (collectionEnum) {
			tools.content_find = defineFlexiTool({
				description: `List documents of an allowed collection. limit default ${CONTENT_TOOL_LIMITS.defaultLimit} (max ${CONTENT_TOOL_LIMITS.maxLimit}), depth 0-${CONTENT_TOOL_LIMITS.maxDepth} (default 0). sort accepts a field or '-field' (e.g. 'title' or '-createdAt').`,
				inputSchema: z.strictObject({
					collection: collectionEnum,
					where: z.record(z.string(), z.unknown()).optional(),
					sort: z.union([z.string(), z.array(z.string())]).optional(),
					limit: limitSchema(),
					page: z.number().int().optional(),
					depth: depthSchema(),
					select: selectSchema,
					locale: localeSchema(),
					fallbackLocale: fallbackLocaleSchema(),
					draft: z.boolean().optional(),
				}),
				execute: async (input, ctx) => {
					const collection = requireCollection(ctx.flexicms, input.collection);
					assertDraftAllowed(collection, 'collection', input.draft);
					const where = validateWhere(input.where, collection.fields);
					const sort = parseSort(input.sort, collection.fields);
					assertSelectAllowed(collection, input.select);
					try {
						const result = await ctx.flexicms.find({
							collection: input.collection,
							...(where ? { where } : {}),
							...(sort ? { sort } : {}),
							limit: ensureLimit(input.limit),
							page: ensurePage(input.page),
							depth: ensureDepth(input.depth),
							...(input.select ? { select: input.select as any } : {}),
							...localizationArgs(input),
							...(input.draft !== undefined ? { draft: input.draft } : {}),
							...baseOperationArgs(ctx),
						});
						return compactFindOutput(result);
					} catch (error) {
						toAiToolError(error);
					}
				},
				toModelOutput: ({ output }) => modelOutput(compactFindOutput(output)),
			});

			tools.content_findByID = defineFlexiTool({
				description: `Read a document by ID in an allowed collection. depth 0-${CONTENT_TOOL_LIMITS.maxDepth} (default 0). Returns the document or null.`,
				inputSchema: z.strictObject({
					collection: collectionEnum,
					id: z.union([z.string().min(1), z.number()]),
					depth: depthSchema(),
					select: selectSchema,
					locale: localeSchema(),
					fallbackLocale: fallbackLocaleSchema(),
					draft: z.boolean().optional(),
				}),
				execute: async (input, ctx) => {
					const collection = requireCollection(ctx.flexicms, input.collection);
					assertDraftAllowed(collection, 'collection', input.draft);
					assertSelectAllowed(collection, input.select);
					try {
						return await ctx.flexicms.findByID({
							collection: input.collection,
							id: input.id,
							depth: ensureDepth(input.depth),
							...(input.select ? { select: input.select as any } : {}),
							...localizationArgs(input),
							...(input.draft !== undefined ? { draft: input.draft } : {}),
							...baseOperationArgs(ctx),
						});
					} catch (error) {
						toAiToolError(error);
					}
				},
			});

			tools.content_count = defineFlexiTool({
				description: 'Count documents matching an optional filter in an allowed collection. Returns { totalDocs }.',
				inputSchema: z.strictObject({
					collection: collectionEnum,
					where: z.record(z.string(), z.unknown()).optional(),
					locale: localeSchema(),
					fallbackLocale: fallbackLocaleSchema(),
				}),
				execute: async (input, ctx) => {
					const collection = requireCollection(ctx.flexicms, input.collection);
					const where = validateWhere(input.where, collection.fields);
					try {
						const result = await ctx.flexicms.count({
							collection: input.collection,
							...(where ? { where } : {}),
							...localizationArgs(input),
							...baseOperationArgs(ctx),
						});
						return { totalDocs: result.totalDocs };
					} catch (error) {
						toAiToolError(error);
					}
				},
			});

			tools.content_findDistinct = defineFlexiTool({
				description: `Distinct values of a real data field of an allowed collection. limit default ${CONTENT_TOOL_LIMITS.defaultLimit} (max ${CONTENT_TOOL_LIMITS.maxLimit}).`,
				inputSchema: z.strictObject({
					collection: collectionEnum,
					field: z.string().min(1).max(128),
					where: z.record(z.string(), z.unknown()).optional(),
					limit: limitSchema(),
					locale: localeSchema(),
					fallbackLocale: fallbackLocaleSchema(),
				}),
				execute: async (input, ctx) => {
					const collection = requireCollection(ctx.flexicms, input.collection);
					assertRealField(collection.fields, input.field);
					const where = validateWhere(input.where, collection.fields);
					try {
						const result = await ctx.flexicms.findDistinct({
							collection: input.collection,
							field: input.field,
							...(where ? { where } : {}),
							limit: ensureLimit(input.limit),
							...localizationArgs(input),
							...baseOperationArgs(ctx),
						});
						return {
							field: result.field,
							values: result.values,
							...(typeof result.totalDocs === 'number' ? { totalDocs: result.totalDocs } : {}),
							...(typeof result.limit === 'number' ? { limit: result.limit } : {}),
						};
					} catch (error) {
						toAiToolError(error);
					}
				},
			});
		}

		if (globalEnum) {
			tools.content_findGlobal = defineFlexiTool({
				description: `Read an allowed global by slug. depth 0-${CONTENT_TOOL_LIMITS.maxDepth} (default 0).`,
				inputSchema: z.strictObject({
					slug: globalEnum,
					depth: depthSchema(),
					select: selectSchema,
					locale: localeSchema(),
					fallbackLocale: fallbackLocaleSchema(),
					draft: z.boolean().optional(),
				}),
				execute: async (input, ctx) => {
					const global = requireGlobal(ctx.flexicms, input.slug);
					assertDraftAllowed(global, 'global', input.draft);
					assertSelectAllowed(global, input.select);
					try {
						return await ctx.flexicms.findGlobal({
							slug: input.slug,
							depth: ensureDepth(input.depth),
							...(input.select ? { select: input.select as any } : {}),
							...localizationArgs(input),
							...(input.draft !== undefined ? { draft: input.draft } : {}),
							...baseOperationArgs(ctx),
						});
					} catch (error) {
						toAiToolError(error);
					}
				},
			});
		}
	}

	if (resolved.write) {
		if (collectionEnum) {
			tools.content_create = defineFlexiTool({
				description:
					'Create a document in an allowed collection. Requires explicit user approval. data must be a complete document object without system fields.',
				inputSchema: z.strictObject({
					collection: collectionEnum,
					data: buildDataSchema(),
					draft: z.boolean().optional(),
					locale: localeSchema(),
				}),
				needsApproval: true,
				execute: async (input, ctx) => {
					const collection = requireCollection(ctx.flexicms, input.collection);
					assertDraftAllowed(collection, 'collection', input.draft);
					const data = assertDataShape(collection.fields, input.data);
					try {
						return await ctx.flexicms.create({
							collection: input.collection,
							data,
							...localizationArgs(input),
							...(input.draft !== undefined ? { draft: input.draft } : {}),
							...baseOperationArgs(ctx),
						});
					} catch (error) {
						toAiToolError(error);
					}
				},
				toModelOutput: ({ input, output }) => {
					const id = documentIdOf(output);
					return modelOutput({
						created: true,
						collection: input.collection,
						...(id !== undefined ? { id } : {}),
					});
				},
			});

			tools.content_update = defineFlexiTool({
				description:
					'Update an existing document in an allowed collection. Requires explicit user approval. data is a partial document object without system fields.',
				inputSchema: z.strictObject({
					collection: collectionEnum,
					id: z.union([z.string().min(1), z.number()]),
					data: buildDataSchema(),
					draft: z.boolean().optional(),
					locale: localeSchema(),
					autosave: z.boolean().optional(),
				}),
				needsApproval: true,
				execute: async (input, ctx) => {
					const collection = requireCollection(ctx.flexicms, input.collection);
					assertDraftAllowed(collection, 'collection', input.draft);
					assertAutosaveAllowed(collection, 'collection', input.autosave);
					const data = assertDataShape(collection.fields, input.data);
					try {
						return await ctx.flexicms.update({
							collection: input.collection,
							id: input.id,
							data,
							...localizationArgs(input),
							...(input.draft !== undefined ? { draft: input.draft } : {}),
							...(input.autosave !== undefined ? { autosave: input.autosave } : {}),
							...baseOperationArgs(ctx),
						});
					} catch (error) {
						toAiToolError(error);
					}
				},
				toModelOutput: ({ input }) =>
					modelOutput({ updated: true, collection: input.collection, id: input.id }),
			});
		}

		if (globalEnum) {
			tools.content_updateGlobal = defineFlexiTool({
				description:
					'Update an allowed global. Requires explicit user approval. data is a partial global object without system fields.',
				inputSchema: z.strictObject({
					slug: globalEnum,
					data: buildDataSchema(),
					draft: z.boolean().optional(),
					locale: localeSchema(),
					autosave: z.boolean().optional(),
				}),
				needsApproval: true,
				execute: async (input, ctx) => {
					const global = requireGlobal(ctx.flexicms, input.slug);
					assertDraftAllowed(global, 'global', input.draft);
					assertAutosaveAllowed(global, 'global', input.autosave);
					const data = assertDataShape(global.fields, input.data);
					try {
						return await ctx.flexicms.updateGlobal({
							slug: input.slug,
							data,
							...localizationArgs(input),
							...(input.draft !== undefined ? { draft: input.draft } : {}),
							...(input.autosave !== undefined ? { autosave: input.autosave } : {}),
							...baseOperationArgs(ctx),
						});
					} catch (error) {
						toAiToolError(error);
					}
				},
				toModelOutput: ({ input }) =>
					modelOutput({ updated: true, global: input.slug }),
			});
		}
	}

	if (resolved.delete && collectionEnum) {
		tools.content_delete = defineFlexiTool({
			description:
				'Delete a document by ID in an allowed collection. Requires explicit user approval. Bulk delete is not supported.',
			inputSchema: z.strictObject({
				collection: collectionEnum,
				id: z.union([z.string().min(1), z.number()]),
			}),
			needsApproval: true,
			execute: async (input, ctx) => {
				requireCollection(ctx.flexicms, input.collection);
				try {
					return await ctx.flexicms.delete({
						collection: input.collection,
						id: input.id,
						...baseOperationArgs(ctx),
					});
				} catch (error) {
					toAiToolError(error);
				}
			},
			toModelOutput: ({ input }) =>
				modelOutput({ deleted: true, collection: input.collection, id: input.id }),
		});
	}

	return tools;
}

/** Export interno para tests de validación/helpers. */
export const __contentToolsInternals = {
	resolveContentToolsOptions,
	validateWhere,
	parseSort,
	assertDataShape,
	describeFields,
	stripHiddenDocument,
	compactFindOutput,
};

