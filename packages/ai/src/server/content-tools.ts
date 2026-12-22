import { z } from 'zod';
import type { Where, SortKey } from '@flexicms/db';
import type { Collection, CollectionField, Global } from '@flexicms/core/flexi/types';
import { getCollection, getGlobal } from '@flexicms/core/flexi/config-helpers';
import { flattenContainerFields } from '@flexicms/core/layout';
import { draftsEnabled } from '@flexicms/core/versions/status';
import { AI_DEFAULTS } from '../types';
import {
	AiToolError,
	defineTool,
	type AiServerToolDefinition,
	type AiToolExecutionContext,
	type AiToolModelOutput,
} from './tool';

export type ContentOperation =
	| 'find'
	| 'findByID'
	| 'count'
	| 'create'
	| 'update'
	| 'getGlobal'
	| 'updateGlobal';

export interface ContentToolsOptions {
	/** Allowlist explícita de colecciones (slugs). */
	collections?: string[];
	/** Allowlist explícita de globals (slugs). */
	globals?: string[];
	/** Allowlist explícita de operaciones. */
	operations: ContentOperation[];
	/**
	 * Scope de las tools generadas (`admin` por defecto). Para usar el catálogo
	 * en `assistants.site` pasa `scope: 'site'`.
	 */
	scope?: 'admin' | 'site';
}

const CONTENT_OPERATIONS: readonly ContentOperation[] = [
	'find',
	'findByID',
	'count',
	'create',
	'update',
	'getGlobal',
	'updateGlobal',
];

const SYSTEM_FIELDS = new Set(['id', 'createdAt', 'updatedAt', 'deletedAt', '_status']);
const EXCLUDED_FIELD_TYPES = new Set(['join', 'ui']);
const SORTABLE_SYSTEM_FIELDS = new Set(['createdAt', 'updatedAt']);
const ALLOWED_OPERATORS = new Set([
	'equals',
	'not_equals',
	'greater_than',
	'greater_than_equal',
	'less_than',
	'less_than_equal',
	'like',
	'contains',
	'in',
	'not_in',
	'all',
	'exists',
	'near',
	'within',
	'intersects',
]);
const MAX_WHERE_DEPTH = 8;
const MAX_SORT_KEYS = 5;

function fail(message: string): never {
	throw new Error(`[flexicms:ai] contentTools: ${message}`);
}

function toolError(message: string): never {
	throw new AiToolError(message);
}

/** Representación mínima del resultado para el modelo (R13.4). */
function modelOutput(value: unknown): AiToolModelOutput {
	if (typeof value === 'string') return { type: 'text', value };
	return { type: 'json', value };
}

/** Quita flags de paginación redundantes del envelope de `find`. */
function compactFindOutput(output: unknown): unknown {
	if (!output || typeof output !== 'object' || Array.isArray(output)) return output;
	const record = output as Record<string, unknown>;
	const compact: Record<string, unknown> = {};
	for (const key of ['docs', 'totalDocs', 'page', 'totalPages', 'limit']) {
		if (Object.prototype.hasOwnProperty.call(record, key)) compact[key] = record[key];
	}
	return compact;
}

function documentIdOf(value: unknown): unknown {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
	return (value as Record<string, unknown>).id;
}

function validateAllowlist(name: string, value: unknown): string[] {
	if (!Array.isArray(value)) fail(`${name} debe ser una lista de slugs`);
	const out: string[] = [];
	for (const item of value) {
		if (typeof item !== 'string' || item.trim() === '') {
			fail(`${name} contiene un slug inválido`);
		}
		if (out.includes(item)) fail(`${name} contiene el slug repetido '${item}'`);
		out.push(item);
	}
	return out;
}

function validateOptions(options: ContentToolsOptions): {
	collections: string[];
	globals: string[];
	operations: ContentOperation[];
	scope: 'admin' | 'site';
} {
	if (!options || typeof options !== 'object') fail('requiere un objeto de opciones');
	const scope = options.scope ?? 'admin';
	if (scope !== 'admin' && scope !== 'site') {
		fail("scope debe ser 'admin' o 'site'");
	}
	const collections =
		options.collections === undefined ? [] : validateAllowlist('collections', options.collections);
	const globals =
		options.globals === undefined ? [] : validateAllowlist('globals', options.globals);
	if (!Array.isArray(options.operations) || options.operations.length === 0) {
		fail('operations debe ser una allowlist no vacía');
	}
	const operations: ContentOperation[] = [];
	for (const op of options.operations) {
		if (!CONTENT_OPERATIONS.includes(op as ContentOperation)) {
			fail(`operación no soportada: '${String(op)}'`);
		}
		if (operations.includes(op as ContentOperation)) fail(`operación repetida: '${op}'`);
		operations.push(op as ContentOperation);
	}
	if (collections.length === 0 && globals.length === 0) {
		fail('requiere al menos una colección o global en la allowlist');
	}
	const collectionOps: ContentOperation[] = ['find', 'findByID', 'count', 'create', 'update'];
	const globalOps: ContentOperation[] = ['getGlobal', 'updateGlobal'];
	if (operations.some((op) => collectionOps.includes(op)) && collections.length === 0) {
		fail('las operaciones de colección requieren collections no vacío');
	}
	if (operations.some((op) => globalOps.includes(op)) && globals.length === 0) {
		fail('las operaciones de global requieren globals no vacío');
	}
	return { collections, globals, operations, scope };
}

function toAiToolError(error: unknown): never {
	if (error instanceof AiToolError) throw error;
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
		const message = typeof candidate.message === 'string' && candidate.message ? candidate.message : 'Operation not allowed';
		throw new AiToolError(message.slice(0, 300));
	}
	throw error;
}

function requireCollection(flexicms: AiToolExecutionContext['flexicms'], slug: string): Collection {
	const collection = getCollection(flexicms.config, slug);
	if (!collection) toolError(`Unknown collection '${slug}'`);
	return collection;
}

function requireGlobal(flexicms: AiToolExecutionContext['flexicms'], slug: string): Global {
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

function assertLocale(locale: unknown): string | undefined {
	if (locale === undefined) return undefined;
	if (typeof locale !== 'string' || locale.trim() === '') {
		toolError('Invalid locale');
	}
	return locale;
}

function fieldMap(fields: readonly CollectionField[]): Map<string, CollectionField> {
	const map = new Map<string, CollectionField>();
	for (const field of flattenContainerFields(fields)) map.set(field.name, field);
	return map;
}

function assertAllowedFieldName(name: string, pathLabel: string): void {
	if (SYSTEM_FIELDS.has(name)) toolError(`${pathLabel}: system field '${name}' is not allowed`);
	if (name === '__proto__' || name === 'constructor' || name === 'prototype') {
		toolError(`${pathLabel}: invalid field '${name}'`);
	}
}

function assertDataShape(
	fields: readonly CollectionField[],
	data: unknown,
	label = 'data',
): Record<string, unknown> {
	if (!data || typeof data !== 'object' || Array.isArray(data)) {
		toolError(`${label} must be an object`);
	}
	const effective = fieldMap(fields);
	for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
		assertAllowedFieldName(key, label);
		const field = effective.get(key);
		if (!field) toolError(`${label}: unknown field '${key}'`);
		if (EXCLUDED_FIELD_TYPES.has(field.type)) {
			toolError(`${label}: field '${key}' is not allowed`);
		}
		if (field.type === 'group' && value !== null && value !== undefined) {
			assertDataShape(
				(field as CollectionField & { fields?: CollectionField[] }).fields ?? [],
				value,
				`${label}.${key}`,
			);
		}
	}
	return data as Record<string, unknown>;
}

interface EditablePath {
	segments: string[];
	topKey: string;
	/** Campos efectivos en cada nivel (para recorrer merges de grupos). */
	levels: Array<readonly CollectionField[]>;
	leaf: CollectionField;
}

function resolveEditablePath(fields: readonly CollectionField[], path: string): EditablePath {
	if (typeof path !== 'string' || path.trim() === '' || path !== path.trim()) {
		toolError('Invalid path');
	}
	const segments = path.split('.');
	if (segments.some((segment) => segment === '' || /^\d+$/.test(segment))) {
		toolError(`Invalid path '${path}': numeric indexes are not allowed`);
	}
	for (const segment of segments) assertAllowedFieldName(segment, `path '${path}'`);
	const levels: Array<readonly CollectionField[]> = [];
	let currentFields: readonly CollectionField[] = fields;
	let leaf: CollectionField | undefined;
	for (let index = 0; index < segments.length; index++) {
		levels.push(currentFields);
		const effective = fieldMap(currentFields);
		const field = effective.get(segments[index]);
		if (!field) toolError(`Unknown path '${path}'`);
		if (EXCLUDED_FIELD_TYPES.has(field.type)) {
			toolError(`Path '${path}' points to a non-editable ${field.type} field`);
		}
		if (index === segments.length - 1) {
			leaf = field;
			break;
		}
		if (field.type !== 'group' || !('name' in field) || !(field as { name?: string }).name) {
			toolError(`Path '${path}' cannot descend into '${segments[index]}' (${field.type})`);
		}
		currentFields = (field as CollectionField & { fields?: CollectionField[] }).fields ?? [];
	}
	return { segments, topKey: segments[0], levels, leaf: leaf! };
}

function applyChangeToContainer(
	container: Record<string, unknown>,
	fields: readonly CollectionField[],
	segments: string[],
	value: unknown,
): void {
	const [head, ...rest] = segments;
	const field = fieldMap(fields).get(head)!;
	if (rest.length === 0) {
		container[head] = value === undefined ? null : value;
		return;
	}
	const existing = container[head];
	const group =
		existing && typeof existing === 'object' && !Array.isArray(existing)
			? cloneJson(existing as Record<string, unknown>)
			: {};
	const groupFields = (field as CollectionField & { fields?: CollectionField[] }).fields ?? [];
	applyChangeToContainer(group, groupFields, rest, value);
	container[head] = group;
}

function cloneJson<T>(value: T): T {
	if (typeof structuredClone === 'function') {
		try {
			return structuredClone(value);
		} catch {
			// cae al clon JSON
		}
	}
	if (value === undefined) return value;
	return JSON.parse(JSON.stringify(value)) as T;
}

function parseChanges(raw: unknown): Array<{ path: string; value: unknown }> {
	if (!Array.isArray(raw) || raw.length === 0) {
		toolError('changes must be a non-empty list');
	}
	if (raw.length > AI_DEFAULTS.maxChanges) {
		toolError(`changes cannot exceed ${AI_DEFAULTS.maxChanges} items`);
	}
	return raw.map((item, index) => {
		if (!item || typeof item !== 'object' || Array.isArray(item)) {
			toolError(`changes[${index}] must be { path, value }`);
		}
		const record = item as Record<string, unknown>;
		if (typeof record.path !== 'string' || record.path.trim() === '') {
			toolError(`changes[${index}].path is required`);
		}
		if (!Object.prototype.hasOwnProperty.call(record, 'value')) {
			toolError(`changes[${index}].value is required (use null to clear)`);
		}
		return { path: record.path, value: record.value };
	});
}

function buildPatchFromChanges(
	current: Record<string, unknown>,
	fields: readonly CollectionField[],
	changes: unknown,
): Record<string, unknown> {
	const parsed = parseChanges(changes);
	const next = cloneJson(current ?? {});
	const topKeys = new Set<string>();
	for (const change of parsed) {
		const resolved = resolveEditablePath(fields, change.path);
		applyChangeToContainer(next, fields, resolved.segments, change.value);
		topKeys.add(resolved.topKey);
	}
	const patch: Record<string, unknown> = {};
	for (const key of topKeys) patch[key] = next[key];
	return patch;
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
		const keys = Object.keys(record);
		if (keys.length === 0) toolError(`Empty filter for '${path}'`);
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
					if (
						operand !== null &&
						typeof operand === 'object' &&
						!(operand instanceof Date)
					) {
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
	if (segments.some((segment) => segment === '' || segment === '__proto__' || segment === 'constructor' || segment === 'prototype')) {
		toolError(`Invalid where field '${path}'`);
	}
	assertAllowedFieldName(segments[0], `where '${path}'`);
	let currentFields: readonly CollectionField[] = fields;
	let field: CollectionField | undefined;
	for (let index = 0; index < segments.length; index++) {
		const segment = segments[index];
		if (/^\d+$/.test(segment)) toolError(`Numeric index not allowed in where field '${path}'`);
		field = fieldMap(currentFields).get(segment);
		if (!field) toolError(`Unknown where field '${path}'`);
		if (EXCLUDED_FIELD_TYPES.has(field.type)) {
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
	if (depth > MAX_WHERE_DEPTH) toolError('where is too deep');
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

function parseSort(
	raw: unknown,
	fields: readonly CollectionField[],
): SortKey[] | undefined {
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
	if (keys.length > MAX_SORT_KEYS) toolError(`sort supports at most ${MAX_SORT_KEYS} keys`);
	const allowedFields = new Set(flattenContainerFields(fields).map((field) => field.name));
	for (const name of allowedFields) {
		if (SYSTEM_FIELDS.has(name)) allowedFields.delete(name);
	}
	for (const systemField of SORTABLE_SYSTEM_FIELDS) allowedFields.add(systemField);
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
		const field = rawField;
		if (!field || !allowedFields.has(field)) {
			toolError(
				`Sort field '${field || key}' is not allowed; use an allowed field with optional '-' prefix for descending (e.g. '-createdAt')`,
			);
		}
		sort.push({ field, direction });
	}
	return sort;
}

function ensureLimit(limit: unknown): number {
	if (limit === undefined) return AI_DEFAULTS.contentLimit;
	if (
		typeof limit !== 'number' ||
		!Number.isInteger(limit) ||
		limit < 1 ||
		limit > AI_DEFAULTS.contentMaxLimit
	) {
		toolError(`limit must be an integer between 1 and ${AI_DEFAULTS.contentMaxLimit}`);
	}
	return limit;
}

function ensureDepth(depth: unknown): number {
	if (depth === undefined) return AI_DEFAULTS.contentDefaultDepth;
	if (
		typeof depth !== 'number' ||
		!Number.isInteger(depth) ||
		depth < 0 ||
		depth > AI_DEFAULTS.contentMaxDepth
	) {
		toolError(`depth must be an integer between 0 and ${AI_DEFAULTS.contentMaxDepth}`);
	}
	return depth;
}

function ensurePage(page: unknown): number {
	if (page === undefined) return 1;
	if (typeof page !== 'number' || !Number.isInteger(page) || page < 1) {
		toolError('page must be an integer >= 1');
	}
	return page;
}

function localeOption(locale: unknown): { locale?: string } {
	const value = assertLocale(locale);
	return value === undefined ? {} : { locale: value };
}

function draftOption(draft: unknown): { draft?: boolean } {
	if (draft === undefined) return {};
	if (typeof draft !== 'boolean') toolError('draft must be a boolean');
	return { draft };
}

type AnyAiServerToolDefinition = AiServerToolDefinition<any, any>;

function buildContentTools(input: {
	collections: string[];
	globals: string[];
	operations: ContentOperation[];
	scope: 'admin' | 'site';
}): AnyAiServerToolDefinition[] {
	const { collections, globals, operations, scope } = input;
	const tools: AnyAiServerToolDefinition[] = [];
	const collectionEnum =
		collections.length > 0 ? z.enum(collections as [string, ...string[]]) : null;
	const globalEnum = globals.length > 0 ? z.enum(globals as [string, ...string[]]) : null;
	const changesSchema = z
		.array(z.object({ path: z.string().min(1), value: z.unknown() }))
		.min(1)
		.max(AI_DEFAULTS.maxChanges);

	const baseCollectionOptions = { limit: 10, depth: AI_DEFAULTS.contentDefaultDepth };

	if (collectionEnum && operations.includes('find')) {
		tools.push(
			defineTool({
				name: 'content_find',
				description: `Find documents in an allowed collection. limit defaults to ${baseCollectionOptions.limit} (max ${AI_DEFAULTS.contentMaxLimit}), depth defaults to ${baseCollectionOptions.depth} (max ${AI_DEFAULTS.contentMaxDepth}; pass depth 1 or 2 to populate relationships). For sort, use a field name or '-field' for descending (e.g. 'title' or '-createdAt'); allowed fields are the collection fields plus createdAt and updatedAt.`,
				input: z.object({
					collection: collectionEnum,
					where: z.record(z.string(), z.unknown()).optional(),
					sort: z
						.union([z.string(), z.array(z.string())])
						.optional()
						.describe(
							"Sort field(s): 'title', '-createdAt' (prefix '-' = descending); comma-separated string or array of strings",
						),
					limit: z.number().int().min(1).max(AI_DEFAULTS.contentMaxLimit).optional(),
					page: z.number().int().min(1).optional(),
					depth: z.number().int().min(0).max(AI_DEFAULTS.contentMaxDepth).optional(),
					locale: z.string().optional(),
					draft: z.boolean().optional(),
				}),
				scope,
				execute: async ({ input, flexicms, req, user }) => {
					const collection = requireCollection(flexicms, input.collection);
					assertDraftAllowed(collection, 'collection', input.draft);
					const where = validateWhere(input.where, collection.fields);
					const sort = parseSort(input.sort, collection.fields);
					const options = {
						collection: input.collection,
						...(where ? { where } : {}),
						...(sort ? { sort } : {}),
						limit: ensureLimit(input.limit),
						page: ensurePage(input.page),
						depth: ensureDepth(input.depth),
						...localeOption(input.locale),
						...draftOption(input.draft),
						overrideAccess: false as const,
						user,
						req,
					};
					try {
						return await flexicms.find(options);
					} catch (error) {
						toAiToolError(error);
					}
				},
				toModelOutput: ({ output }) => modelOutput(compactFindOutput(output)),
			}),
		);
	}

	if (collectionEnum && operations.includes('findByID')) {
		tools.push(
			defineTool({
				name: 'content_findByID',
				description: `Find a single document by ID in an allowed collection. depth defaults to ${AI_DEFAULTS.contentDefaultDepth} (max ${AI_DEFAULTS.contentMaxDepth}; pass depth 1 or 2 to populate relationships).`,
				input: z.object({
					collection: collectionEnum,
					id: z.union([z.string(), z.number()]),
					depth: z.number().int().min(0).max(AI_DEFAULTS.contentMaxDepth).optional(),
					locale: z.string().optional(),
					draft: z.boolean().optional(),
				}),
				scope,
				execute: async ({ input, flexicms, req, user }) => {
					const collection = requireCollection(flexicms, input.collection);
					assertDraftAllowed(collection, 'collection', input.draft);
					try {
						return await flexicms.findByID({
							collection: input.collection,
							id: input.id,
							depth: ensureDepth(input.depth),
							...localeOption(input.locale),
							...draftOption(input.draft),
							overrideAccess: false,
							user,
							req,
						});
					} catch (error) {
						toAiToolError(error);
					}
				},
			}),
		);
	}

	if (collectionEnum && operations.includes('count')) {
		tools.push(
			defineTool({
				name: 'content_count',
				description: 'Count documents matching a filter in an allowed collection.',
				input: z.object({
					collection: collectionEnum,
					where: z.record(z.string(), z.unknown()).optional(),
					locale: z.string().optional(),
					draft: z.boolean().optional(),
				}),
				scope,
				execute: async ({ input, flexicms, req, user }) => {
					const collection = requireCollection(flexicms, input.collection);
					assertDraftAllowed(collection, 'collection', input.draft);
					const where = validateWhere(input.where, collection.fields);
					try {
						if (input.draft === true) {
							const found = await flexicms.find({
								collection: input.collection,
								...(where ? { where } : {}),
								limit: 1,
								page: 1,
								draft: true,
								...localeOption(input.locale),
								overrideAccess: false,
								user,
								req,
							});
							const totalDocs =
								typeof (found as { totalDocs?: unknown }).totalDocs === 'number'
									? (found as { totalDocs: number }).totalDocs
									: (found as { docs?: unknown[] }).docs?.length ?? 0;
							return { totalDocs };
						}
						return await flexicms.count({
							collection: input.collection,
							...(where ? { where } : {}),
							...localeOption(input.locale),
							overrideAccess: false,
							user,
							req,
						});
					} catch (error) {
						toAiToolError(error);
					}
				},
			}),
		);
	}

	if (collectionEnum && operations.includes('create')) {
		tools.push(
			defineTool({
				name: 'content_create',
				description:
					'Create a document in an allowed collection. Requires explicit user approval. data must be the complete document object (no system fields).',
				input: z.object({
					collection: collectionEnum,
					data: z.record(z.string(), z.unknown()),
					locale: z.string().optional(),
					draft: z.boolean().optional(),
				}),
				scope,
				requiresApproval: true,
				execute: async ({ input, flexicms, req, user }) => {
					const collection = requireCollection(flexicms, input.collection);
					assertDraftAllowed(collection, 'collection', input.draft);
					const data = assertDataShape(collection.fields, input.data);
					try {
						return await flexicms.create({
							collection: input.collection,
							data,
							...localeOption(input.locale),
							...draftOption(input.draft),
							overrideAccess: false,
							user,
							req,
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
			}),
		);
	}

	if (collectionEnum && operations.includes('update')) {
		tools.push(
			defineTool({
				name: 'content_update',
				description:
					'Update fields of an existing document in an allowed collection using partial changes [{ path, value }]. Requires explicit user approval. Nested named groups are merged preserving siblings; arrays/blocks/richText are replaced whole; null clears.',
				input: z.object({
					collection: collectionEnum,
					id: z.union([z.string(), z.number()]),
					changes: changesSchema,
					locale: z.string().optional(),
					draft: z.boolean().optional(),
				}),
				scope,
				requiresApproval: true,
				execute: async ({ input, flexicms, req, user }) => {
					const collection = requireCollection(flexicms, input.collection);
					assertDraftAllowed(collection, 'collection', input.draft);
					// Valida los paths antes de leer/escribir.
					parseChanges(input.changes);
					for (const change of input.changes) {
						resolveEditablePath(collection.fields, change.path);
					}
					try {
						const current = await flexicms.findByID({
							collection: input.collection,
							id: input.id,
							depth: 0,
							...localeOption(input.locale),
							...draftOption(input.draft),
							overrideAccess: false,
							user,
							req,
						});
						if (!current) toolError('Document not found or not readable');
						const patch = buildPatchFromChanges(
							current as Record<string, unknown>,
							collection.fields,
							input.changes,
						);
						return await flexicms.update({
							collection: input.collection,
							id: input.id,
							data: patch,
							...localeOption(input.locale),
							...draftOption(input.draft),
							overrideAccess: false,
							user,
							req,
						});
					} catch (error) {
						toAiToolError(error);
					}
				},
				toModelOutput: ({ input }) =>
					modelOutput({ updated: true, collection: input.collection, id: input.id }),
			}),
		);
	}

	if (globalEnum && operations.includes('getGlobal')) {
		tools.push(
			defineTool({
				name: 'content_getGlobal',
				description: `Read an allowed global. depth defaults to ${AI_DEFAULTS.contentDefaultDepth} (max ${AI_DEFAULTS.contentMaxDepth}; pass depth 1 or 2 to populate relationships).`,
				input: z.object({
					global: globalEnum,
					depth: z.number().int().min(0).max(AI_DEFAULTS.contentMaxDepth).optional(),
					locale: z.string().optional(),
					draft: z.boolean().optional(),
				}),
				scope,
				execute: async ({ input, flexicms, req, user }) => {
					const global = requireGlobal(flexicms, input.global);
					assertDraftAllowed(global, 'global', input.draft);
					try {
						return await flexicms.findGlobal({
							slug: input.global,
							depth: ensureDepth(input.depth),
							...localeOption(input.locale),
							...draftOption(input.draft),
							overrideAccess: false,
							user,
							req,
						});
					} catch (error) {
						toAiToolError(error);
					}
				},
			}),
		);
	}

	if (globalEnum && operations.includes('updateGlobal')) {
		tools.push(
			defineTool({
				name: 'content_updateGlobal',
				description:
					'Update fields of an allowed global using partial changes [{ path, value }]. Requires explicit user approval. Nested named groups are merged preserving siblings; arrays/blocks/richText are replaced whole; null clears.',
				input: z.object({
					global: globalEnum,
					changes: changesSchema,
					locale: z.string().optional(),
					draft: z.boolean().optional(),
				}),
				scope,
				requiresApproval: true,
				execute: async ({ input, flexicms, req, user }) => {
					const global = requireGlobal(flexicms, input.global);
					assertDraftAllowed(global, 'global', input.draft);
					parseChanges(input.changes);
					for (const change of input.changes) {
						resolveEditablePath(global.fields, change.path);
					}
					try {
						const current = await flexicms.findGlobal({
							slug: input.global,
							depth: 0,
							...localeOption(input.locale),
							...draftOption(input.draft),
							overrideAccess: false,
							user,
							req,
						});
						const patch = buildPatchFromChanges(
							(current ?? {}) as Record<string, unknown>,
							global.fields,
							input.changes,
						);
						return await flexicms.updateGlobal({
							slug: input.global,
							data: patch,
							...localeOption(input.locale),
							...draftOption(input.draft),
							overrideAccess: false,
							user,
							req,
						});
					} catch (error) {
						toAiToolError(error);
					}
				},
				toModelOutput: ({ input }) => modelOutput({ updated: true, global: input.global }),
			}),
		);
	}

	return tools;
}

/**
 * Genera el catálogo built-in cerrado `content_*` (R4.3/R4.8/R4.9) acotado por
 * allowlist de colecciones/globals y operaciones. No incluye `delete`.
 */
export function contentTools(options: ContentToolsOptions): AnyAiServerToolDefinition[] {
	return buildContentTools(validateOptions(options));
}

/** Export interno para tests de validación de paths/where. */
export const __contentToolsInternals = {
	resolveEditablePath,
	buildPatchFromChanges,
	validateWhere,
	parseSort,
	validateOptions,
	parseChanges,
};
