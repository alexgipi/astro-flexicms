import { z } from 'zod';
import type { SortKey, Where } from '@flexicms/db';
import type {
	Collection,
	CollectionField,
	FlexiCmsConfig,
	Global,
} from '@flexicms/core/flexi/types';
import { getCollection, getGlobal } from '@flexicms/core/flexi/config-helpers';
import type { OperationRequest } from '@flexicms/core/local-api/types';
import { resolveBlocks } from '@flexicms/core/flexi/blocks';
import {
	flattenContainerFields,
	flattenFieldPaths,
	getAtPath,
	isLayoutField,
} from '@flexicms/core/layout';
import { defaultValidateType } from '@flexicms/core/validation';
import { configLocales } from '@flexicms/core/localization/resolve';
import { resolveAccess } from '@flexicms/core/access';
import { AUTH_HIDDEN_FIELDS, hiddenFieldNames } from '@flexicms/core/auth/fields';
import { draftsEnabled } from '@flexicms/core/versions/status';
import { normalizeVersionsConfig } from '@flexicms/core/versions/config';
import {
	CONTENT_TOOL_LIMITS,
	MAX_BATCH_DOCS,
	type ContentToolsOptions,
} from '../content-options';
import {
	AiToolError,
	defineFlexiTool,
	type AssistantToolSet,
	type FlexiToolExecutionContext,
	type FlexiToolDefinition,
} from './tool';
import { runBatchWrite } from './batch-write';

export { CONTENT_TOOL_LIMITS, MAX_BATCH_DOCS };
export type { ContentToolsOptions };

export interface ResolvedContentToolsOptions {
	read: boolean;
	write: boolean;
	delete: boolean;
	/** `'*'` o lista explícita de slugs existentes en la config. */
	collections: '*' | string[];
	globals: '*' | string[];
	flowInstructions: boolean;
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
		if (!['read', 'write', 'delete', 'collections', 'globals', 'flowInstructions'].includes(key)) {
			fail(`opción desconocida: ${key}`);
		}
	}
	const read = readBooleanOption('read', raw.read, true);
	const write = readBooleanOption('write', raw.write, false);
	const del = readBooleanOption('delete', raw.delete, false);
	const flowInstructions = readBooleanOption('flowInstructions', raw.flowInstructions, true);
	if (del && !write) fail('delete: true requiere write: true');
	const collectionSlugs = (config.collections ?? []).map((collection) => collection.slug);
	const globalSlugs = (config.globals ?? []).map((global) => global.slug);
	const collections = resolveScopeList('collections', raw.collections, collectionSlugs);
	const globals = resolveScopeList('globals', raw.globals, globalSlugs);
	return { read, write, delete: del, collections, globals, flowInstructions };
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

function assertTrashEnabled(collection: Collection): void {
	if (collection.trash !== true) {
		toolError(`Collection '${collection.slug}' does not have trash enabled`);
	}
}

function deletedAtFieldMessage(owner?: Collection | Global): string {
	if (owner && 'trash' in owner && owner.trash === true) {
		return `'deletedAt' is a trash lifecycle field and cannot be used as a filter. Collection '${owner.slug}' has trash enabled: use content_findTrash to list documents in trash, or content_count for { totalDocs, trashedDocs }.`;
	}
	if (owner) {
		return `'deletedAt' is a trash lifecycle field; collection '${owner.slug}' does not have trash enabled.`;
	}
	return `'deletedAt' is a trash lifecycle field and cannot be used as a filter. Use content_findTrash for documents in trash or content_count for active/trashed counts.`;
}

function trashedOnlyWhere(where: Where | undefined): Where {
	return where
		? ({ and: [where, { deletedAt: { exists: true } }] } as Where)
		: ({ deletedAt: { exists: true } } as Where);
}

/**
 * Lectura: con Drafts habilitado se lee por defecto la última versión (el
 * snapshot draft más reciente, incluidos autosaves sin publicar). Solo un
 * `draft: false` explícito restringe a la versión publicada.
 */
function effectiveReadDraft(
	owner: Collection | Global,
	scope: 'collection' | 'global',
	draft: boolean | undefined,
): boolean | undefined {
	if (draft !== undefined) return draft;
	return draftsEnabled(owner, scope) ? true : undefined;
}

function readDraftSchema() {
	return z
		.boolean()
		.optional()
		.describe(
			'Default true when Drafts is enabled: reads the latest version (including unpublished draft changes). Pass false only to read the published version explicitly.',
		);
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

type DocumentStatus = 'draft' | 'published';

function assertStatusAllowed(
	owner: Collection | Global,
	scope: 'collection' | 'global',
	status: DocumentStatus | undefined,
	autosave: boolean | undefined,
): void {
	if (status === undefined) return;
	if (!draftsEnabled(owner, scope)) {
		toolError(`Status can only be set when Drafts is enabled for '${owner.slug}'`);
	}
	if (autosave === true) {
		toolError('status cannot be combined with autosave');
	}
}

function statusSchema() {
	return z
		.enum(['draft', 'published'])
		.optional()
		.describe(
			"Document status for Drafts-enabled collections: 'published' publishes the latest draft snapshot; 'draft' unpublishes. Requires approval.",
		);
}

function applyStatus(
	data: Record<string, unknown>,
	status: DocumentStatus | undefined,
): Record<string, unknown> {
	return status === undefined ? data : { ...data, _status: status };
}

/**
 * Payload de publicación: parte del snapshot draft completo para que publicar
 * con un patch parcial (`data: {}`) no deje la fila base con el contenido
 * publicado antiguo y solo cambie `_status`. Aplica además el patch del usuario.
 */
async function publishPayload(args: {
	flexicms: FlexiToolExecutionContext['flexicms'];
	owner: Collection | Global;
	target:
		| { collection: string; id: string | number }
		| { slug: string };
	partial: Record<string, unknown>;
	ctx: FlexiToolExecutionContext;
	req?: OperationRequest;
}): Promise<Record<string, unknown>> {
	const { flexicms, owner, target, partial, ctx, req } = args;
	const readArgs = {
		...baseOperationArgs(ctx, req),
		depth: 0,
		joins: false as const,
		draft: true,
	};
	const current = 'id' in target
		? await flexicms.findByID({ collection: target.collection, id: target.id, ...readArgs })
		: await flexicms.findGlobal({ slug: target.slug, ...readArgs });
	if (!current) toolError('Document not found');
	const known = fieldMap(owner.fields);
	const snapshot: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(current as Record<string, unknown>)) {
		if (SYSTEM_FIELDS.has(key) || key === 'globalType') continue;
		if (!known.has(key)) continue;
		snapshot[key] = value;
	}
	return { ...snapshot, ...partial, _status: 'published' };
}

function draftWriteMode(
	status: DocumentStatus | undefined,
	draft: boolean | undefined,
): boolean | undefined {
	if (status === undefined) return draft;
	// Publish reads the latest draft snapshot (parity Admin publish); unpublish
	// persists on the main row (parity Admin unpublish).
	return status === 'published';
}

function abortContext(ctx: FlexiToolExecutionContext): Record<string, unknown> | undefined {
	if (!ctx.req) return ctx.abortSignal ? { abortSignal: ctx.abortSignal } : undefined;
	return ctx.abortSignal ? { abortSignal: ctx.abortSignal } : undefined;
}

function baseOperationArgs(
	ctx: FlexiToolExecutionContext,
	req: FlexiToolExecutionContext['req'] | OperationRequest = ctx.req,
) {
	const context = abortContext(ctx);
	return {
		overrideAccess: false as const,
		user: ctx.user,
		req: req as FlexiToolExecutionContext['req'],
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
	return z
		.string()
		.min(1)
		.max(64)
		.optional()
		.describe(
			'Content locale for localized fields (one of the configured locales; see content_describe.localization).',
		);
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

function availableFieldNames(fields: readonly CollectionField[], system: readonly string[] = []): string {
	const names: string[] = [...system];
	for (const field of effectiveFields(fields)) {
		const name = (field as { name?: unknown }).name;
		if (typeof name !== 'string' || name === '') continue;
		if (field.type === 'ui' || isHiddenField(field) || isSensitiveName(name)) continue;
		if (!names.includes(name)) names.push(name);
	}
	const shown = names.slice(0, 40);
	return `${shown.join(', ')}${names.length > shown.length ? ', …' : ''}`;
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
			toolError(
				`Unknown select field '${key}'. Available fields: ${availableFieldNames(owner.fields, ['id', 'createdAt', 'updatedAt', '_status'])}. Only fields of '${owner.slug}' are selectable; fields of related/joined collections must be queried on their own collection.`,
			);
		}
	}
}

function assertRealField(
	fields: readonly CollectionField[],
	fieldName: string,
	owner?: Collection | Global,
): void {
	if (fieldName === 'deletedAt') toolError(deletedAtFieldMessage(owner));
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

function resolveWhereField(
	fields: readonly CollectionField[],
	path: string,
	owner?: Collection | Global,
): void {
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
	if (head === 'deletedAt') toolError(deletedAtFieldMessage(owner));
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
		if (!field) {
			toolError(
				`Unknown where field '${path}'. Available fields: ${availableFieldNames(currentFields, index === 0 ? ['id', 'createdAt', 'updatedAt', '_status'] : [])}. Only fields of '${owner?.slug ?? 'this collection'}' are valid; fields of related/joined collections must be queried on their own collection.`,
			);
		}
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
	owner?: Collection | Global,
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
			out[key] = value.map((entry) => validateWhere(entry, fields, depth + 1, owner));
			continue;
		}
		resolveWhereField(fields, key, owner);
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
			toolError(
				`Sort field '${rawField || key}' is not allowed. Allowed fields: ${[...allowed].join(', ')}.`,
			);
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

/** Vista mínima de `CollectionAdmin` para la metadata de describe (agent-flows R1.3). */
interface CollectionAdminLike {
	useAsTitle?: unknown;
	defaultColumns?: unknown;
	tree?: unknown;
}

/** `admin.tree` bien formado (spec `admin-panel/collection-tree/`). */
function isTreeOptions(value: unknown): value is { parentField: string; field?: string; sortField: string } {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
	const tree = value as { parentField?: unknown; field?: unknown; sortField?: unknown };
	return (
		typeof tree.parentField === 'string' &&
		tree.parentField !== '' &&
		typeof tree.sortField === 'string' &&
		tree.sortField !== '' &&
		(tree.field === undefined || typeof tree.field === 'string')
	);
}

/** Metadata de presentación de una colección para widgets y aprobaciones. */
function collectionDisplayMeta(collection: Collection): Record<string, unknown> {
	const admin = collection.admin as CollectionAdminLike | undefined;
	const useAsTitle = typeof admin?.useAsTitle === 'string' && admin.useAsTitle !== ''
		? admin.useAsTitle
		: undefined;
	const defaultColumns = Array.isArray(admin?.defaultColumns)
		? admin.defaultColumns.filter((name): name is string => typeof name === 'string' && name !== '')
		: undefined;
	const slugField = topField(collection, 'slug') ? 'slug' : undefined;
	return {
		slug: collection.slug,
		...(useAsTitle ? { useAsTitle } : {}),
		...(defaultColumns && defaultColumns.length > 0 ? { defaultColumns } : {}),
		...(slugField ? { slugField } : {}),
		...(isTreeOptions(admin?.tree) ? { tree: admin.tree } : {}),
		...(collection.trash === true ? { trash: true } : {}),
	};
}

type DocumentDisplayLabel = { title?: string; slug?: string };

function scalarDisplayValue(value: unknown): string | undefined {
	if (typeof value === 'string' && value.trim() !== '') return value.trim();
	if (typeof value === 'number' || typeof value === 'boolean') return String(value);
	return undefined;
}

function labelKeysForCollection(collection: Collection): {
	titleKey?: string;
	slugKey?: string;
} {
	const meta = collectionDisplayMeta(collection);
	return {
		titleKey: typeof meta.useAsTitle === 'string' ? meta.useAsTitle : undefined,
		slugKey: typeof meta.slugField === 'string' ? meta.slugField : undefined,
	};
}

function labelForDocument(
	collection: Collection,
	doc: Record<string, unknown>,
): DocumentDisplayLabel | undefined {
	const { titleKey, slugKey } = labelKeysForCollection(collection);
	const title = titleKey ? scalarDisplayValue(doc[titleKey]) : undefined;
	const slug = slugKey ? scalarDisplayValue(doc[slugKey]) : undefined;
	if (title === undefined && slug === undefined) return undefined;
	return {
		...(title !== undefined ? { title } : {}),
		...(slug !== undefined ? { slug } : {}),
	};
}

function labelsFromDocuments(
	collection: Collection,
	docs: readonly Record<string, unknown>[],
): Record<string, DocumentDisplayLabel> | undefined {
	const labels: Record<string, DocumentDisplayLabel> = {};
	for (const doc of docs) {
		const id = scalarDisplayValue(doc.id);
		if (!id) continue;
		const label = labelForDocument(collection, doc);
		if (label) labels[id] = label;
	}
	return Object.keys(labels).length > 0 ? labels : undefined;
}

/** Etiquetas legibles (useAsTitle/slug) por ID para widgets de batch/aprobaciones. */
async function loadDocumentLabels(
	ctx: FlexiToolExecutionContext,
	collection: Collection,
	ids: readonly unknown[],
): Promise<Record<string, DocumentDisplayLabel> | undefined> {
	const { titleKey, slugKey } = labelKeysForCollection(collection);
	if ((!titleKey && !slugKey) || ids.length === 0) return undefined;
	const select: Record<string, boolean> = { id: true };
	if (titleKey) select[titleKey] = true;
	if (slugKey) select[slugKey] = true;
	try {
		const found = await ctx.flexicms.find({
			collection: collection.slug,
			where: { id: { in: ids as Array<string | number> } } as Where,
			limit: Math.max(1, Math.min(ids.length, CONTENT_TOOL_LIMITS.maxLimit)),
			depth: 0,
			joins: false,
			trash: true,
			select: select as never,
			...baseOperationArgs(ctx),
		});
		const docs = Array.isArray((found as { docs?: unknown }).docs)
			? ((found as { docs: Array<Record<string, unknown>> }).docs)
			: [];
		return labelsFromDocuments(collection, docs);
	} catch {
		return undefined;
	}
}

/** `description` de campo/config legible para el modelo (string o objeto localizado). */
function readableDescription(value: unknown): unknown | undefined {
	if (typeof value === 'string' && value.trim() !== '') return value;
	if (value && typeof value === 'object' && !Array.isArray(value)) return value;
	return undefined;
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
		if (field.type === 'join') {
			// agent-flows R1.2: los joins son visibles como metadata read-only con
			// la pista de escritura (se escriben creando/actualizando documentos en
			// la colección destino con `on` apuntando al ID del padre), sin valores
			// de documentos. Siguen sin ser escribibles en `data` (R1.4).
			const joinField = rawField as CollectionField & {
				collection?: unknown;
				on?: unknown;
				maxDepth?: unknown;
			};
			if (typeof joinField.collection !== 'string' || typeof joinField.on !== 'string') {
				continue;
			}
			out.push({
				name,
				type: 'join',
				join: {
					collection: joinField.collection,
					on: joinField.on,
					...(typeof joinField.maxDepth === 'number' ? { maxDepth: joinField.maxDepth } : {}),
				},
				hint: `Read-only join. To write it, create or update documents in '${joinField.collection}' with '${joinField.on}' set to this document's ID.`,
			});
			continue;
		}
		const meta: Record<string, unknown> = { name, type: field.type };
		if (rawField.required === true) meta.required = true;
		if (rawField.localized === true) meta.localized = true;
		if (rawField.hasMany === true) meta.hasMany = true;
		if (field.type === 'relationship' || field.type === 'upload') {
			if (rawField.relationTo !== undefined) meta.relationTo = rawField.relationTo;
			// agent-flows R1.3: pista de que los valores son IDs resolubles con
			// `content_find` (nunca inventar IDs).
			meta.hint = 'Values are document IDs; resolve candidates with content_find.';
		}
		// agent-flows R1.3: `description` de campo cuando esté configurada.
		const fieldAdmin = (rawField as { admin?: { description?: unknown } }).admin;
		const description = readableDescription(
			fieldAdmin?.description ?? (rawField as { description?: unknown }).description,
		);
		if (description !== undefined) meta.description = description;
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

interface PreflightIssue {
	field: string;
	message: string;
}

interface PreflightResult {
	valid: boolean;
	missing: string[];
	invalid: PreflightIssue[];
	hints: string[];
}

function isVisibleForValidation(
	field: CollectionField,
	rootData: Record<string, unknown>,
	siblingData: Record<string, unknown>,
	operation: 'create' | 'update',
	path: string,
	user: Record<string, unknown> | null | undefined,
): boolean {
	if (field.hidden === true || (field as { writeProtected?: unknown }).writeProtected === true) {
		return false;
	}
	const condition = (field as { admin?: { condition?: unknown } }).admin?.condition;
	if (typeof condition === 'function') {
		try {
			return Boolean(
				(condition as (data: unknown, sibling: unknown, args: unknown) => unknown)(
					rootData,
					siblingData,
					{ operation, path, user: user ?? null },
				),
			);
		} catch {
			return true;
		}
	}
	return true;
}

/**
 * Validación estructural por metadata (agent-flows R2.2): required, tipos,
 * opciones y cardinalidad con `defaultValidateType` sin ejecutar `field.validate`
 * ni hooks de negocio. Recorre group/array/blocks como `validateFieldsData`.
 */
function validateStructuralFields(args: {
	fields: readonly CollectionField[];
	node: Record<string, unknown>;
	rootData: Record<string, unknown>;
	operation: 'create' | 'update';
	prefix: string;
	user: Record<string, unknown> | null | undefined;
	missing: Set<string>;
	invalid: PreflightIssue[];
}): void {
	const { fields, node, rootData, operation, prefix, user, missing, invalid } = args;
	for (const field of flattenContainerFields(fields)) {
		const name = (field as { name?: string }).name;
		if (!name || field.type === 'ui' || field.type === 'join') continue;
		const path = prefix ? `${prefix}.${name}` : name;
		if (!isVisibleForValidation(field, rootData, prefix ? node : rootData, operation, name, user)) {
			continue;
		}
		const present = Object.prototype.hasOwnProperty.call(node, name);
		if (!present) {
			if (operation === 'create' && field.required === true) missing.add(path);
			continue;
		}
		const value = node[name];
		if (field.type === 'relationship') continue;
		const result = defaultValidateType(field, value);
		if (result !== true) {
			if (/obligatorio/i.test(result)) missing.add(path);
			else invalid.push({ field: path, message: result });
			continue;
		}
		if (field.type === 'group' && value && typeof value === 'object' && !Array.isArray(value)) {
			validateStructuralFields({
				fields: ((field as { fields?: CollectionField[] }).fields ?? []),
				node: value as Record<string, unknown>,
				rootData,
				operation,
				prefix: path,
				user,
				missing,
				invalid,
			});
			continue;
		}
		if (field.type === 'array' && Array.isArray(value)) {
			const rowFields = (field as { fields?: CollectionField[] }).fields ?? [];
			value.forEach((row, index) => {
				if (!row || typeof row !== 'object' || Array.isArray(row)) return;
				validateStructuralFields({
					fields: rowFields,
					node: row as Record<string, unknown>,
					rootData,
					operation,
					prefix: `${path}.${index}`,
					user,
					missing,
					invalid,
				});
			});
			continue;
		}
		if (field.type === 'blocks' && Array.isArray(value)) {
			const blocks = resolveBlocks(field);
			value.forEach((row, index) => {
				if (!row || typeof row !== 'object' || Array.isArray(row)) return;
				const blockType = String((row as Record<string, unknown>).blockType ?? '');
				const block = blocks.find((candidate) => candidate.slug === blockType);
				if (!block) return;
				validateStructuralFields({
					fields: block.fields ?? [],
					node: row as Record<string, unknown>,
					rootData,
					operation,
					prefix: `${path}.${index}`,
					user,
					missing,
					invalid,
				});
			});
		}
	}
}

function relatedTargetLabels(
	targets: readonly string[],
	config: FlexiCmsConfig,
): string {
	return targets
		.map((target) => {
			const targetCollection = getCollection(config, target);
			const title = (targetCollection?.admin as CollectionAdminLike | undefined)?.useAsTitle;
			return typeof title === 'string' && title !== ''
				? `'${target}' (useAsTitle: '${title}')`
				: `'${target}'`;
		})
		.join(', ');
}

function referenceHints(
	collection: Collection,
	inputData: Record<string, unknown>,
	config: FlexiCmsConfig,
): string[] {
	const hints: string[] = [];
	const seen = new Set<string>();
	for (const { path, field } of flattenFieldPaths(collection.fields)) {
		if (field.type !== 'relationship' && field.type !== 'upload') continue;
		if (field.hidden === true || (field as { writeProtected?: unknown }).writeProtected === true) {
			continue;
		}
		const present = getAtPath(inputData, path).length > 0;
		if (!present && field.required !== true) continue;
		if (seen.has(path)) continue;
		seen.add(path);
		const rawTargets = (field as { relationTo?: unknown }).relationTo;
		const targets = Array.isArray(rawTargets)
			? rawTargets.filter((item): item is string => typeof item === 'string')
			: typeof rawTargets === 'string'
				? [rawTargets]
				: [];
		if (targets.length === 0) continue;
		hints.push(
			`Field '${path}' references ${relatedTargetLabels(targets, config)}. Resolve candidate IDs with content_find before writing; never invent IDs.`,
		);
	}
	return hints;
}

interface ResolvedReference {
	target: string;
	id: string | number;
}

async function validateReferenceFields(args: {
	fields: readonly CollectionField[];
	data: Record<string, unknown>;
	operation: 'create' | 'update';
	config: FlexiCmsConfig;
	ctx: FlexiToolExecutionContext;
	localization: { locale?: string; fallbackLocale?: string | false };
	missing: Set<string>;
	invalid: PreflightIssue[];
}): Promise<void> {
	const { fields, data, operation, config, ctx, localization, missing, invalid } = args;
	for (const { path, field } of flattenFieldPaths(fields)) {
		if (field.type !== 'relationship' && field.type !== 'upload') continue;
		if (field.hidden === true || (field as { writeProtected?: unknown }).writeProtected === true) {
			continue;
		}
		const isRelation = field.type === 'relationship';
		const isMany = field.hasMany === true;
		const occurrences = getAtPath(data, path);
		if (occurrences.length === 0) {
			// Paridad con update parcial de la Local API: solo los campos
			// enviados en el patch se validan; el resto conserva el existente.
			if (operation === 'create' && isRelation && field.required === true && !path.includes('.')) missing.add(path);
			continue;
		}
		const rawTargets = (field as { relationTo?: unknown }).relationTo;
		const allowedTargets = Array.isArray(rawTargets)
			? rawTargets.filter((item): item is string => typeof item === 'string')
			: typeof rawTargets === 'string'
				? [rawTargets]
				: [];
		const polymorphic = Array.isArray(rawTargets);
		for (const value of occurrences) {
			if (
				value === null ||
				value === undefined ||
				value === '' ||
				(Array.isArray(value) && value.length === 0)
			) {
				if (field.required === true) missing.add(path);
				continue;
			}
			if (isMany && !Array.isArray(value)) {
				if (isRelation) {
					invalid.push({ field: path, message: 'hasMany requires an array of IDs' });
				}
				continue;
			}
			if (!isMany && Array.isArray(value)) {
				if (isRelation) {
					invalid.push({ field: path, message: 'a single relation requires one ID' });
				}
				continue;
			}
			const rawRefs: unknown[] = Array.isArray(value) ? value : [value];
			if (rawRefs.length === 0) {
				if (field.required === true) missing.add(path);
				continue;
			}
			const refs: ResolvedReference[] = [];
			let malformed = false;
			for (const rawRef of rawRefs) {
				let target: unknown = rawTargets;
				let id: unknown = rawRef;
				if (polymorphic) {
					if (!rawRef || typeof rawRef !== 'object' || Array.isArray(rawRef)) {
						malformed = true;
						continue;
					}
					const reference = rawRef as Record<string, unknown>;
					target = reference.relationTo;
					id = reference.value;
				} else if (rawRef && typeof rawRef === 'object') {
					malformed = true;
					continue;
				}
				const validID =
					(typeof id === 'string' && id.trim() !== '') ||
					(typeof id === 'number' && Number.isFinite(id));
				if (
					typeof target !== 'string' ||
					!allowedTargets.includes(target) ||
					!validID
				) {
					malformed = true;
					continue;
				}
				refs.push({ target, id: id as string | number });
			}
			if (malformed) {
				if (isRelation || refs.length === 0) {
					invalid.push({
						field: path,
						message:
							'each reference must have an allowed target and a valid ID (string or number)',
					});
				}
			}
			if (refs.length === 0) continue;
			const byTarget = new Map<string, Set<string | number>>();
			for (const ref of refs) {
				if (!byTarget.has(ref.target)) byTarget.set(ref.target, new Set());
				byTarget.get(ref.target)!.add(ref.id);
			}
			for (const [target, idsSet] of byTarget) {
				const targetCollection = getCollection(config, target);
				if (!targetCollection) {
					invalid.push({ field: path, message: `unknown related collection '${target}'` });
					continue;
				}
				const ids = [...idsSet];
				try {
					const found = await ctx.flexicms.find({
						collection: target,
						where: { id: { in: ids } } as never,
						limit: Math.max(ids.length, 1),
						depth: 0,
						select: { id: true },
						disableErrors: true,
						...localizationArgs(localization),
						...baseOperationArgs(ctx),
					});
					const known = new Set(
						(((found as { docs?: Array<{ id?: unknown }> } | undefined)?.docs) ?? []).map(
							(doc) => String(doc?.id),
						),
					);
					const unknown = ids.filter((id) => !known.has(String(id))).map(String);
					if (unknown.length > 0) {
						invalid.push({
							field: path,
							message: `unknown or inaccessible related IDs: ${unknown.join(', ')}`,
						});
					}
				} catch {
					invalid.push({ field: path, message: 'could not verify related IDs' });
				}
			}
		}
	}
}

async function preflightDocument(args: {
	collection: Collection;
	config: FlexiCmsConfig;
	input: {
		id?: string | number;
		data: Record<string, unknown>;
		draft?: boolean;
		locale?: string;
	};
	ctx: FlexiToolExecutionContext;
}): Promise<PreflightResult> {
	const { collection, config, input, ctx } = args;
	const hints = referenceHints(collection, input.data, config);
	if (draftsEnabled(collection, 'collection')) {
		hints.push(
			`Drafts is enabled for '${collection.slug}': create documents with draft: true (or let the user publish from the form).`,
		);
	}
	const missing = new Set<string>();
	const invalid: PreflightIssue[] = [];

	let data: Record<string, unknown>;
	try {
		data = assertDataShape(collection.fields, input.data, 'data');
	} catch (error) {
		if (error instanceof AiToolError) {
			return {
				valid: false,
				missing: [],
				invalid: [{ field: 'data', message: error.message }],
				hints,
			};
		}
		throw error;
	}

	let operation: 'create' | 'update' = 'create';
	if (input.id !== undefined) {
		operation = 'update';
		let existing: unknown;
		try {
			existing = await ctx.flexicms.findByID({
				collection: collection.slug,
				id: input.id,
				depth: 0,
				...(input.draft !== undefined ? { draft: input.draft } : {}),
				...localizationArgs(input),
				...baseOperationArgs(ctx),
			});
		} catch (error) {
			toAiToolError(error);
		}
		if (!existing) {
			toolError(`Document '${input.id}' not found`);
		}
	}

	validateStructuralFields({
		fields: collection.fields,
		node: data,
		rootData: data,
		operation,
		prefix: '',
		user: ctx.user,
		missing,
		invalid,
	});
	await validateReferenceFields({
		fields: collection.fields,
		data,
		operation,
		config,
		ctx,
		localization: input,
		missing,
		invalid,
	});
	const missingList = [...missing];
	return {
		valid: missingList.length === 0 && invalid.length === 0,
		missing: missingList,
		invalid,
		hints,
	};
}

function candidateLabel(doc: Record<string, unknown>, collection: Collection): string {
	const titleField = (collection.admin as CollectionAdminLike | undefined)?.useAsTitle;
	const rawTitle =
		typeof titleField === 'string' && titleField !== ''
			? doc[titleField]
			: undefined;
	const id = doc.id;
	const title =
		typeof rawTitle === 'string' || typeof rawTitle === 'number'
			? String(rawTitle)
			: undefined;
	return title ? `${String(id)} (${title})` : String(id);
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
	const trashCollectionSlugs = collectionSlugs.filter(
		(slug) => getCollection(config, slug)?.trash === true,
	);
	const trashCollectionEnum =
		trashCollectionSlugs.length > 0 ? collectionEnumSchema(trashCollectionSlugs) : null;
	const globalEnum = globalSlugs.length > 0 ? collectionEnumSchema(globalSlugs) : null;

	if (resolved.read) {
		tools.content_describe = defineFlexiTool({
			description:
				'Inspect the content schema of allowed collections/globals. Without arguments returns only lightweight collection/global summaries (slug, useAsTitle, defaultColumns, admin.tree, trash) WITHOUT fields; use this to answer questions like which collections have trash. Pass collection or global (mutually exclusive) to get that object\'s compact field metadata (name, type, required, localized, options, relationTo, blocks; join fields include read-only join metadata with a write hint). Collections with soft delete include trash: true. Hidden fields and fields without read access are omitted. Read-only.',
			// agent-flows R1.1: scope por objeto, mutuamente excluyente y
			// validado contra el scope de `contentTools` (enums de slugs).
			inputSchema: z
				.strictObject({
					...(collectionEnum ? { collection: collectionEnum.optional() } : {}),
					...(globalEnum ? { global: globalEnum.optional() } : {}),
				})
				.refine((input) => !(input.collection !== undefined && input.global !== undefined), {
					message: 'collection and global are mutually exclusive; pass exactly one',
				}),
			execute: async (rawInput, ctx) => {
				const input = rawInput as { collection?: string; global?: string };
				// Sin scope: catálogo ligero (sin campos) para no volcar todo el
				// schema cuando solo se pregunta por metadatos de colecciones.
				const includeFields = input.collection !== undefined || input.global !== undefined;
				const scopedCollections =
					input.collection !== undefined
						? [input.collection]
						: input.global !== undefined
							? []
							: collectionSlugs;
				const scopedGlobals =
					input.global !== undefined
						? [input.global]
						: input.collection !== undefined
							? []
							: globalSlugs;
				const collections: Array<Record<string, unknown>> = [];
				for (const slug of scopedCollections) {
					const collection = getCollection(config, slug);
					if (!collection) continue;
					collections.push({
						...collectionDisplayMeta(collection),
						...(includeFields
							? { fields: await describeFields(collection, collection.fields, config, ctx) }
							: {}),
					});
				}
				const globals: Array<Record<string, unknown>> = [];
				for (const slug of scopedGlobals) {
					const global = getGlobal(config, slug);
					if (!global) continue;
					globals.push({
						slug: global.slug,
						...(includeFields
							? { fields: await describeFields(global, global.fields, config, ctx) }
							: {}),
					});
				}
				const localization = config.localization
					? {
							locales: configLocales(config).map((locale) => locale.code),
							defaultLocale: config.localization.defaultLocale,
						}
					: undefined;
				return {
					...(localization ? { localization } : {}),
					collections,
					globals,
				};
			},
		});

		if (collectionEnum) {
			// agent-flows R2.4: el preflight no escribe y no requiere aprobación;
			// comparte scope/access/errores con las tools de lectura.
			tools.content_validate = defineFlexiTool({
				description:
					'Validate a draft document against the structural schema of an allowed collection without writing anything or requiring approval. Without id it validates a complete create payload; with id it validates a partial update over the existing document (the latest draft version by default when Drafts is enabled). Checks required fields, field types, select/radio options, hasMany cardinality and resolution of relationship/upload IDs via the Local API with access control. Business hooks and custom field validators are NOT executed here (they still run on create/update). Returns { valid, missing, invalid, hints }, where hints include target useAsTitle + content_find guidance for relation fields and a draft: true hint when Drafts is enabled.',
				inputSchema: z.strictObject({
					collection: collectionEnum,
					id: z.union([z.string().min(1), z.number()]).optional(),
					data: buildDataSchema(),
					draft: z.boolean().optional(),
					locale: localeSchema(),
				}),
				execute: async (input, ctx) => {
					const collection = requireCollection(ctx.flexicms, input.collection);
					assertDraftAllowed(collection, 'collection', input.draft);
					const draft = effectiveReadDraft(collection, 'collection', input.draft);
					// Access de lectura de la colección con las mismas reglas que las
					// tools de lectura (`overrideAccess: false`, user y req).
					try {
						await ctx.flexicms.count({
							collection: input.collection,
							...localizationArgs(input),
							...baseOperationArgs(ctx),
						});
					} catch (error) {
						toAiToolError(error);
					}
					const ownerConfig = ctx.flexicms.config ?? config;
					return await preflightDocument({
						collection,
						config: ownerConfig,
						input: {
							...input,
							...(draft !== undefined ? { draft } : {}),
						} as {
							id?: string | number;
							data: Record<string, unknown>;
							draft?: boolean;
							locale?: string;
						},
						ctx,
					});
				},
			});

			tools.content_find = defineFlexiTool({
				description: `List documents of an allowed collection. Trashed documents are excluded by default; use content_findTrash for documents in trash (never filter by deletedAt here). limit default ${CONTENT_TOOL_LIMITS.defaultLimit} (max ${CONTENT_TOOL_LIMITS.maxLimit}), depth 0-${CONTENT_TOOL_LIMITS.maxDepth} (default 0). sort accepts a field or '-field' (e.g. 'title' or '-createdAt'). Field names in where/sort/select must be real non-hidden fields: call content_describe for the collection first and never guess field names. When Drafts is enabled this reads the latest version by default (including unpublished draft changes).`,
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
					draft: readDraftSchema(),
				}),
				execute: async (input, ctx) => {
					const collection = requireCollection(ctx.flexicms, input.collection);
					assertDraftAllowed(collection, 'collection', input.draft);
					const draft = effectiveReadDraft(collection, 'collection', input.draft);
					const where = validateWhere(input.where, collection.fields, 0, collection);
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
							...(draft !== undefined ? { draft } : {}),
							...baseOperationArgs(ctx),
						});
						return {
							...(compactFindOutput(result) as Record<string, unknown>),
							collection: collectionDisplayMeta(collection),
						};
					} catch (error) {
						toAiToolError(error);
					}
				},
				toModelOutput: ({ output }) => modelOutput(compactFindOutput(output)),
			});

			if (trashCollectionEnum) {
				tools.content_findTrash = defineFlexiTool({
					description: `List only the documents currently in trash (deletedAt set) of an allowed collection with trash enabled. Same options as content_find: where/sort/select use real non-hidden data fields (never deletedAt). Returns { docs, totalDocs, limit, page, totalPages }; docs keep their deletedAt timestamp. Read-only.`,
					inputSchema: z.strictObject({
						collection: trashCollectionEnum,
						where: z.record(z.string(), z.unknown()).optional(),
						sort: z.union([z.string(), z.array(z.string())]).optional(),
						limit: limitSchema(),
						page: z.number().int().optional(),
						depth: depthSchema(),
						select: selectSchema,
						locale: localeSchema(),
						fallbackLocale: fallbackLocaleSchema(),
						draft: readDraftSchema(),
					}),
					execute: async (input, ctx) => {
						const collection = requireCollection(ctx.flexicms, input.collection);
						assertTrashEnabled(collection);
						assertDraftAllowed(collection, 'collection', input.draft);
						const draft = effectiveReadDraft(collection, 'collection', input.draft);
						const where = validateWhere(input.where, collection.fields, 0, collection);
						const sort = parseSort(input.sort, collection.fields);
						assertSelectAllowed(collection, input.select);
						try {
							const result = await ctx.flexicms.find({
								collection: input.collection,
								trash: true,
								where: trashedOnlyWhere(where),
								...(sort ? { sort } : {}),
								limit: ensureLimit(input.limit),
								page: ensurePage(input.page),
								depth: ensureDepth(input.depth),
								...(input.select ? { select: input.select as any } : {}),
								...localizationArgs(input),
								...(draft !== undefined ? { draft } : {}),
								...baseOperationArgs(ctx),
							});
							return {
								...(compactFindOutput(result) as Record<string, unknown>),
								collection: collectionDisplayMeta(collection),
							};
						} catch (error) {
							toAiToolError(error);
						}
					},
					toModelOutput: ({ output }) => modelOutput(compactFindOutput(output)),
				});
			}

			tools.content_findByID = defineFlexiTool({
				description: `Read a document by ID in an allowed collection. Trashed documents are not returned here: use content_findTrash to inspect documents in trash. depth 0-${CONTENT_TOOL_LIMITS.maxDepth} (default 0). Returns the document or null. When Drafts is enabled this reads the latest version by default.`,
				inputSchema: z.strictObject({
					collection: collectionEnum,
					id: z.union([z.string().min(1), z.number()]),
					depth: depthSchema(),
					select: selectSchema,
					locale: localeSchema(),
					fallbackLocale: fallbackLocaleSchema(),
					draft: readDraftSchema(),
				}),
				execute: async (input, ctx) => {
					const collection = requireCollection(ctx.flexicms, input.collection);
					assertDraftAllowed(collection, 'collection', input.draft);
					assertSelectAllowed(collection, input.select);
					const draft = effectiveReadDraft(collection, 'collection', input.draft);
					try {
						return await ctx.flexicms.findByID({
							collection: input.collection,
							id: input.id,
							depth: ensureDepth(input.depth),
							...(input.select ? { select: input.select as any } : {}),
							...localizationArgs(input),
							...(draft !== undefined ? { draft } : {}),
							...baseOperationArgs(ctx),
						});
					} catch (error) {
						toAiToolError(error);
					}
				},
			});

			tools.content_count = defineFlexiTool({
				description:
					'Count documents matching an optional filter in an allowed collection. Returns { totalDocs } for collections without trash. When the collection has trash enabled, returns { totalDocs, trashedDocs }: totalDocs counts active documents matching the filter (same set content_find returns) and trashedDocs counts documents currently in trash matching the same filter. Use these counters for trash questions; never filter by deletedAt.',
				inputSchema: z.strictObject({
					collection: collectionEnum,
					where: z.record(z.string(), z.unknown()).optional(),
					locale: localeSchema(),
					fallbackLocale: fallbackLocaleSchema(),
				}),
				execute: async (input, ctx) => {
					const collection = requireCollection(ctx.flexicms, input.collection);
					const where = validateWhere(input.where, collection.fields, 0, collection);
					try {
						const result = await ctx.flexicms.count({
							collection: input.collection,
							...(where ? { where } : {}),
							...localizationArgs(input),
							...baseOperationArgs(ctx),
						});
						if (collection.trash !== true) return { totalDocs: result.totalDocs };
						const trashed = await ctx.flexicms.count({
							collection: input.collection,
							trash: true,
							where: trashedOnlyWhere(where),
							...localizationArgs(input),
							...baseOperationArgs(ctx),
						});
						return { totalDocs: result.totalDocs, trashedDocs: trashed.totalDocs };
					} catch (error) {
						toAiToolError(error);
					}
				},
			});

			tools.content_findDistinct = defineFlexiTool({
				description: `Distinct values of a real data field of an allowed collection. Trashed documents are excluded by default (use content_findTrash and content_count for trash). limit default ${CONTENT_TOOL_LIMITS.defaultLimit} (max ${CONTENT_TOOL_LIMITS.maxLimit}).`,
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
					assertRealField(collection.fields, input.field, collection);
					const where = validateWhere(input.where, collection.fields, 0, collection);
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
				description: `Read an allowed global by slug. depth 0-${CONTENT_TOOL_LIMITS.maxDepth} (default 0). When Drafts is enabled this reads the latest version by default.`,
				inputSchema: z.strictObject({
					slug: globalEnum,
					depth: depthSchema(),
					select: selectSchema,
					locale: localeSchema(),
					fallbackLocale: fallbackLocaleSchema(),
					draft: readDraftSchema(),
				}),
				execute: async (input, ctx) => {
					const global = requireGlobal(ctx.flexicms, input.slug);
					assertDraftAllowed(global, 'global', input.draft);
					assertSelectAllowed(global, input.select);
					const draft = effectiveReadDraft(global, 'global', input.draft);
					try {
						return await ctx.flexicms.findGlobal({
							slug: input.slug,
							depth: ensureDepth(input.depth),
							...(input.select ? { select: input.select as any } : {}),
							...localizationArgs(input),
							...(draft !== undefined ? { draft } : {}),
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
						const created = await ctx.flexicms.create({
							collection: input.collection,
							data,
							...localizationArgs(input),
							...(input.draft !== undefined ? { draft: input.draft } : {}),
							...baseOperationArgs(ctx),
						});
						// agent-flows R4.1: solo una escritura efectiva marca el objetivo.
						ctx.markChanged?.({ collection: input.collection });
						return created;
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

			tools.content_findOrCreate = defineFlexiTool({
				description:
					'Find one document in an allowed collection by match { field, value } and create it from data only when no document matches. Requires explicit user approval. Matching uses the latest draft version by default when Drafts is enabled (pass draft: false only to match published content). match.field must be a real field; prefer unique fields (slug, name, sku) to avoid ambiguous matches. If exactly one document matches, returns { created: false, doc } without modifying it; if none matches, creates data and returns { created: true, doc }; if several match, fails safely with the candidate list instead of choosing silently.',
				inputSchema: z.strictObject({
					collection: collectionEnum,
					match: z.strictObject({
						field: z.string().min(1).max(128),
						value: z.union([z.string().min(1).max(500), z.number(), z.boolean()]),
					}),
					data: buildDataSchema(),
					draft: z.boolean().optional(),
					locale: localeSchema(),
				}),
				needsApproval: true,
				execute: async (input, ctx) => {
					const collection = requireCollection(ctx.flexicms, input.collection);
					assertDraftAllowed(collection, 'collection', input.draft);
					assertRealField(collection.fields, input.match.field, collection);
					const data = assertDataShape(collection.fields, input.data);
					const draft = effectiveReadDraft(collection, 'collection', input.draft);
					let found: { docs?: Array<Record<string, unknown>> };
					try {
						found = await ctx.flexicms.find({
							collection: input.collection,
							where: {
								[input.match.field]: { equals: input.match.value },
							} as never,
							limit: 5,
							depth: 0,
							joins: false,
							...(draft !== undefined ? { draft } : {}),
							...localizationArgs(input),
							...baseOperationArgs(ctx),
						});
					} catch (error) {
						toAiToolError(error);
					}
					const docs = found.docs ?? [];
					if (docs.length === 1) {
						return { created: false, doc: docs[0] };
					}
					if (docs.length > 1) {
						const candidates = docs
							.slice(0, 5)
							.map((doc) => candidateLabel(doc, collection))
							.join(', ');
						toolError(
							`Multiple documents match ${input.match.field}=${JSON.stringify(input.match.value)} in '${input.collection}': ${candidates}. Refusing to choose; ask the user which one they mean.`,
						);
					}
					try {
						const created = await ctx.flexicms.create({
							collection: input.collection,
							data,
							...(draft !== undefined ? { draft } : {}),
							...localizationArgs(input),
							...baseOperationArgs(ctx),
						});
						ctx.markChanged?.({ collection: input.collection });
						return { created: true, doc: created as Record<string, unknown> };
					} catch (error) {
						toAiToolError(error);
					}
				},
				toModelOutput: ({ output }) => {
					const result = output as { created?: unknown; doc?: unknown } | undefined;
					return modelOutput({
						created: result?.created === true,
						id: documentIdOf(result?.doc),
					});
				},
			});

			tools.content_update = defineFlexiTool({
				description:
					"Update an existing document in an allowed collection. Requires explicit user approval. data is a partial document object without system fields. For Drafts-enabled collections, set status: 'published' to publish the latest draft or status: 'draft' to unpublish (data may be empty when only changing status).",
				inputSchema: z.strictObject({
					collection: collectionEnum,
					id: z.union([z.string().min(1), z.number()]),
					data: buildDataSchema(),
					draft: z.boolean().optional(),
					status: statusSchema(),
					locale: localeSchema(),
					autosave: z.boolean().optional(),
				}),
				needsApproval: true,
				execute: async (input, ctx) => {
					const collection = requireCollection(ctx.flexicms, input.collection);
					assertDraftAllowed(collection, 'collection', input.draft);
					assertStatusAllowed(collection, 'collection', input.status, input.autosave);
					assertAutosaveAllowed(collection, 'collection', input.autosave);
					const partial = assertDataShape(collection.fields, input.data);
					const writeDraft = draftWriteMode(input.status, input.draft);
					try {
						const data = input.status === 'published'
							? await publishPayload({
									flexicms: ctx.flexicms,
									owner: collection,
									target: { collection: input.collection, id: input.id },
									partial,
									ctx,
								})
							: applyStatus(partial, input.status);
						const updated = await ctx.flexicms.update({
							collection: input.collection,
							id: input.id,
							data,
							...localizationArgs(input),
							...(writeDraft !== undefined ? { draft: writeDraft } : {}),
							...(input.status === undefined && input.autosave !== undefined
								? { autosave: input.autosave }
								: {}),
							// agent-flows R4.5: respeta el lock de otro usuario (423).
							overrideLock: false,
							...baseOperationArgs(ctx),
						});
						ctx.markChanged?.({ collection: input.collection });
						return updated;
					} catch (error) {
						toAiToolError(error);
					}
				},
				toModelOutput: ({ input }) =>
					modelOutput({
						updated: true,
						collection: input.collection,
						id: input.id,
						...(input.status !== undefined ? { status: input.status } : {}),
					}),
			});
		}

		if (globalEnum) {
			tools.content_updateGlobal = defineFlexiTool({
				description:
					"Update an allowed global. Requires explicit user approval. data is a partial global object without system fields. For Drafts-enabled globals, set status: 'published' to publish the latest draft or status: 'draft' to unpublish (data may be empty when only changing status).",
				inputSchema: z.strictObject({
					slug: globalEnum,
					data: buildDataSchema(),
					draft: z.boolean().optional(),
					status: statusSchema(),
					locale: localeSchema(),
					autosave: z.boolean().optional(),
				}),
				needsApproval: true,
				execute: async (input, ctx) => {
					const global = requireGlobal(ctx.flexicms, input.slug);
					assertDraftAllowed(global, 'global', input.draft);
					assertStatusAllowed(global, 'global', input.status, input.autosave);
					assertAutosaveAllowed(global, 'global', input.autosave);
					const partial = assertDataShape(global.fields, input.data);
					const writeDraft = draftWriteMode(input.status, input.draft);
					try {
						const data = input.status === 'published'
							? await publishPayload({
									flexicms: ctx.flexicms,
									owner: global,
									target: { slug: input.slug },
									partial,
									ctx,
								})
							: applyStatus(partial, input.status);
						const updated = await ctx.flexicms.updateGlobal({
							slug: input.slug,
							data,
							...localizationArgs(input),
							...(writeDraft !== undefined ? { draft: writeDraft } : {}),
							...(input.status === undefined && input.autosave !== undefined
								? { autosave: input.autosave }
								: {}),
							// agent-flows R4.5: respeta el lock de otro usuario (423).
							overrideLock: false,
							...baseOperationArgs(ctx),
						});
						ctx.markChanged?.({ global: input.slug });
						return updated;
					} catch (error) {
						toAiToolError(error);
					}
				},
				toModelOutput: ({ input }) =>
					modelOutput({
						updated: true,
						global: input.slug,
						...(input.status !== undefined ? { status: input.status } : {}),
					}),
			});
		}

		if (collectionEnum) {
			tools.content_createMany = defineFlexiTool({
				description: `Create 1-${MAX_BATCH_DOCS} documents in an allowed collection with explicit data (never where filters). Requires a single explicit approval for the whole batch. Validates every document; all-or-nothing in a transactional window (if the adapter cannot use transactions, stops on first error and reports partial created documents + failed index).`,
				inputSchema: z.strictObject({
					collection: collectionEnum,
					docs: z.array(buildDataSchema()).min(1).max(MAX_BATCH_DOCS),
					draft: z.boolean().optional(),
					locale: localeSchema(),
				}),
				needsApproval: true,
				execute: async (input, ctx) => {
					const collection = requireCollection(ctx.flexicms, input.collection);
					assertDraftAllowed(collection, 'collection', input.draft);
					const items = input.docs.map((doc, index) => ({
						data: assertDataShape(collection.fields, doc, `docs.${index}`),
					}));
					let outcome;
					try {
						outcome = await runBatchWrite({
							flexicms: ctx.flexicms,
							req: ctx.req as never,
							items,
							run: async (item, _index, req) =>
								(await ctx.flexicms.create({
									collection: input.collection,
									data: item.data,
									...localizationArgs(input),
									...(input.draft !== undefined ? { draft: input.draft } : {}),
									...baseOperationArgs(ctx, req),
								})) as Record<string, unknown>,
						});
					} catch (error) {
						toAiToolError(error);
					}
					if (outcome.results.length > 0) {
						ctx.markChanged?.({ collection: input.collection });
					}
					return outcome.ok
						? { created: outcome.results, collection: collectionDisplayMeta(collection) }
						: {
								created: outcome.results,
								failed: outcome.failed,
								collection: collectionDisplayMeta(collection),
							};
				},
				toModelOutput: ({ output }) => {
					const result = output as {
						created?: Array<Record<string, unknown>>;
						failed?: { index: number; error: string };
					};
					const docs = Array.isArray(result?.created) ? result.created : [];
					return modelOutput({
						created: docs.length,
						ids: docs.map((doc) => documentIdOf(doc)),
						...(result?.failed ? { failed: result.failed } : {}),
					});
				},
			});

			tools.content_updateMany = defineFlexiTool({
				description: `Update 1-${MAX_BATCH_DOCS} documents in an allowed collection by explicit IDs (never where filters). Requires a single explicit approval for the whole batch. Updates is [{ id, data }] with partial data per document; autosave is only accepted when Drafts autosave is enabled. For Drafts-enabled collections, set status: 'published' to publish the latest drafts or status: 'draft' to unpublish them (data may be empty when only changing status). All-or-nothing in a transactional window; if the adapter cannot use transactions, stops on first error and reports partial updated documents + failed index.`,
				inputSchema: z.strictObject({
					collection: collectionEnum,
					updates: z
						.array(
							z.strictObject({
								id: z.union([z.string().min(1), z.number()]),
								data: buildDataSchema(),
							}),
						)
						.min(1)
						.max(MAX_BATCH_DOCS),
					draft: z.boolean().optional(),
					status: statusSchema(),
					locale: localeSchema(),
					autosave: z.boolean().optional(),
				}),
				needsApproval: true,
				execute: async (input, ctx) => {
					const collection = requireCollection(ctx.flexicms, input.collection);
					assertDraftAllowed(collection, 'collection', input.draft);
					assertStatusAllowed(collection, 'collection', input.status, input.autosave);
					assertAutosaveAllowed(collection, 'collection', input.autosave);
					const items = input.updates.map((update, index) => ({
						id: update.id,
						data: assertDataShape(collection.fields, update.data, `updates.${index}.data`),
					}));
					const writeDraft = draftWriteMode(input.status, input.draft);
					let outcome;
					try {
						outcome = await runBatchWrite({
							flexicms: ctx.flexicms,
							req: ctx.req as never,
							items,
							run: async (item, _index, req) => {
								const data = input.status === 'published'
									? await publishPayload({
											flexicms: ctx.flexicms,
											owner: collection,
											target: { collection: input.collection, id: item.id },
											partial: item.data,
											ctx,
											req,
										})
									: applyStatus(item.data, input.status);
								return (await ctx.flexicms.update({
									collection: input.collection,
									id: item.id,
									data,
									...localizationArgs(input),
									...(writeDraft !== undefined ? { draft: writeDraft } : {}),
									...(input.status === undefined && input.autosave !== undefined
										? { autosave: input.autosave }
										: {}),
									overrideLock: false,
									...baseOperationArgs(ctx, req),
								})) as Record<string, unknown>;
							},
						});
					} catch (error) {
						toAiToolError(error);
					}
					if (outcome.results.length > 0) {
						ctx.markChanged?.({ collection: input.collection });
					}
					return outcome.ok
						? { updated: outcome.results, collection: collectionDisplayMeta(collection) }
						: {
								updated: outcome.results,
								failed: outcome.failed,
								collection: collectionDisplayMeta(collection),
							};
				},
				toModelOutput: ({ input, output }) => {
					const result = output as {
						updated?: unknown[];
						failed?: { index: number; error: string };
					};
					const docs = Array.isArray(result?.updated) ? result.updated : [];
					return modelOutput({
						updated: docs.length,
						...(input.status !== undefined ? { status: input.status } : {}),
						...(result?.failed ? { failed: result.failed } : {}),
					});
				},
			});
		}
	}

	if (resolved.delete && collectionEnum) {
		tools.content_delete = defineFlexiTool({
			description:
				'Delete a document by ID in an allowed collection. Requires explicit user approval. In collections with trash enabled this moves the document to trash by default; pass permanent: true to delete it permanently (irreversible). Bulk delete is not supported.',
			inputSchema: z.strictObject({
				collection: collectionEnum,
				id: z.union([z.string().min(1), z.number()]),
				permanent: z
					.boolean()
					.optional()
					.describe('Pass true to permanently delete instead of moving to trash. Irreversible.'),
			}),
			needsApproval: true,
			execute: async (input, ctx) => {
				requireCollection(ctx.flexicms, input.collection);
				try {
					const deleted = await ctx.flexicms.delete({
						collection: input.collection,
						id: input.id,
						...(input.permanent === true ? { trash: false } : {}),
						// agent-flows R4.5: respeta el lock de otro usuario (423).
						overrideLock: false,
						...baseOperationArgs(ctx),
					});
					ctx.markChanged?.({ collection: input.collection });
					return deleted;
				} catch (error) {
					toAiToolError(error);
				}
			},
			toModelOutput: ({ input }) => {
				const collection = getCollection(config, input.collection);
				return modelOutput({
					deleted: true,
					collection: input.collection,
					id: input.id,
					...(collection?.trash === true
						? input.permanent === true
							? { permanent: true }
							: { trashed: true }
						: {}),
				});
			},
		});

		tools.content_deleteMany = defineFlexiTool({
			description: `Delete 1-${MAX_BATCH_DOCS} documents in an allowed collection by explicit IDs (never where filters). Requires a single explicit approval for the whole batch. In collections with trash enabled this moves the documents to trash by default; pass permanent: true to delete them permanently (irreversible). All-or-nothing in a transactional window; if the adapter cannot use transactions, stops on first error and reports partial deleted IDs + failed index.`,
			inputSchema: z.strictObject({
				collection: collectionEnum,
				ids: z
					.array(z.union([z.string().min(1), z.number()]))
					.min(1)
					.max(MAX_BATCH_DOCS),
				permanent: z
					.boolean()
					.optional()
					.describe('Pass true to permanently delete instead of moving to trash. Irreversible.'),
			}),
			needsApproval: true,
			execute: async (input, ctx) => {
				const collection = requireCollection(ctx.flexicms, input.collection);
				const labels = await loadDocumentLabels(ctx, collection, input.ids);
				let outcome;
				try {
					outcome = await runBatchWrite({
						flexicms: ctx.flexicms,
						req: ctx.req as never,
						items: input.ids,
						run: async (id, _index, req) => {
							const deleted = await ctx.flexicms.delete({
								collection: input.collection,
								id,
								...(input.permanent === true ? { trash: false } : {}),
								// agent-flows R4.5: respeta el lock de otro usuario (423).
								overrideLock: false,
								...baseOperationArgs(ctx, req),
							});
							return String(documentIdOf(deleted) ?? id);
						},
					});
				} catch (error) {
					toAiToolError(error);
				}
				if (outcome.results.length > 0) {
					ctx.markChanged?.({ collection: input.collection });
				}
				return outcome.ok
					? {
							deleted: outcome.results,
							collection: collectionDisplayMeta(collection),
							...(labels ? { labels } : {}),
						}
					: {
							deleted: outcome.results,
							failed: outcome.failed,
							collection: collectionDisplayMeta(collection),
							...(labels ? { labels } : {}),
						};
			},
			toModelOutput: ({ input, output }) => {
				const result = output as {
					deleted?: unknown[];
					failed?: { index: number; error: string };
				};
				const ids = Array.isArray(result?.deleted)
					? result.deleted.map((id) => String(id))
					: [];
				const collection = getCollection(config, input.collection);
				return modelOutput({
					deleted: ids.length,
					ids,
					...(collection?.trash === true
						? input.permanent === true
							? { permanent: true }
							: { trashed: true }
						: {}),
					...(result?.failed ? { failed: result.failed } : {}),
				});
			},
		});

		if (trashCollectionEnum) {
			tools.content_restore = defineFlexiTool({
				description:
					'Restore a document from trash (clears deletedAt) by ID in an allowed collection with trash enabled. Requires explicit user approval. Restore runs the update pipeline and keeps the previous publish status unless restoreAsPublished is true.',
				inputSchema: z.strictObject({
					collection: trashCollectionEnum,
					id: z.union([z.string().min(1), z.number()]),
					restoreAsPublished: z
						.boolean()
						.optional()
						.describe('Pass true to leave the restored document published.'),
				}),
				needsApproval: true,
				execute: async (input, ctx) => {
					const collection = requireCollection(ctx.flexicms, input.collection);
					assertTrashEnabled(collection);
					try {
						const restored = await ctx.flexicms.restore({
							collection: input.collection,
							id: input.id,
							...(input.restoreAsPublished === true ? { restoreAsPublished: true } : {}),
							...baseOperationArgs(ctx),
						});
						ctx.markChanged?.({ collection: input.collection });
						return restored;
					} catch (error) {
						toAiToolError(error);
					}
				},
				toModelOutput: ({ input }) =>
					modelOutput({
						restored: true,
						collection: input.collection,
						id: input.id,
						...(input.restoreAsPublished === true ? { restoreAsPublished: true } : {}),
					}),
			});

			tools.content_restoreMany = defineFlexiTool({
				description: `Restore 1-${MAX_BATCH_DOCS} documents from trash in an allowed collection with trash enabled by explicit IDs (never where filters). Requires a single explicit approval for the whole batch. All-or-nothing in a transactional window; if the adapter cannot use transactions, stops on first error and reports partial restored IDs + failed index.`,
				inputSchema: z.strictObject({
					collection: trashCollectionEnum,
					ids: z
						.array(z.union([z.string().min(1), z.number()]))
						.min(1)
						.max(MAX_BATCH_DOCS),
				}),
				needsApproval: true,
				execute: async (input, ctx) => {
					const collection = requireCollection(ctx.flexicms, input.collection);
					assertTrashEnabled(collection);
					const labels = await loadDocumentLabels(ctx, collection, input.ids);
					let outcome;
					try {
						outcome = await runBatchWrite({
							flexicms: ctx.flexicms,
							req: ctx.req as never,
							items: input.ids,
							run: async (id, _index, req) => {
								const restored = await ctx.flexicms.restore({
									collection: input.collection,
									id,
									...baseOperationArgs(ctx, req),
								});
								return String(documentIdOf(restored) ?? id);
							},
						});
					} catch (error) {
						toAiToolError(error);
					}
					if (outcome.results.length > 0) {
						ctx.markChanged?.({ collection: input.collection });
					}
					return outcome.ok
						? {
								restored: outcome.results,
								collection: collectionDisplayMeta(collection),
								...(labels ? { labels } : {}),
							}
						: {
								restored: outcome.results,
								failed: outcome.failed,
								collection: collectionDisplayMeta(collection),
								...(labels ? { labels } : {}),
							};
				},
				toModelOutput: ({ output }) => {
					const result = output as {
						restored?: unknown[];
						failed?: { index: number; error: string };
					};
					const ids = Array.isArray(result?.restored)
						? result.restored.map((id) => String(id))
						: [];
					return modelOutput({
						restored: ids.length,
						ids,
						...(result?.failed ? { failed: result.failed } : {}),
					});
				},
			});

			tools.content_emptyTrash = defineFlexiTool({
				description:
					'Permanently delete every document currently in trash (deletedAt set) of an allowed collection with trash enabled. Requires explicit user approval; irreversible. Returns { deleted } with the permanently deleted IDs.',
				inputSchema: z.strictObject({
					collection: trashCollectionEnum,
				}),
				needsApproval: true,
				execute: async (input, ctx) => {
					const collection = requireCollection(ctx.flexicms, input.collection);
					assertTrashEnabled(collection);
					let result;
					try {
						result = await ctx.flexicms.delete({
							collection: input.collection,
							where: { deletedAt: { exists: true } } as never,
							// Solo la papelera y borrado definitivo.
							trash: false,
							overrideLock: false,
							...baseOperationArgs(ctx),
						});
					} catch (error) {
						toAiToolError(error);
					}
					const many = result as { docs?: Array<Record<string, unknown>>; errors?: unknown[] };
					const docs = Array.isArray(many?.docs) ? many.docs : [];
					const errors = Array.isArray(many?.errors) ? many.errors : [];
					const ids = docs.map((doc) => String(doc.id));
					const labels = labelsFromDocuments(collection, docs);
					if (ids.length > 0) {
						ctx.markChanged?.({ collection: input.collection });
					}
					return {
						deleted: ids,
						collection: collectionDisplayMeta(collection),
						...(labels ? { labels } : {}),
						...(errors.length > 0 ? { errors: errors.slice(0, 10) } : {}),
					};
				},
				toModelOutput: ({ input, output }) => {
					const result = output as { deleted?: unknown[]; errors?: unknown[] };
					const ids = Array.isArray(result?.deleted) ? result.deleted : [];
					return modelOutput({
						emptied: ids.length,
						collection: input.collection,
						...(Array.isArray(result?.errors) && result.errors.length > 0
							? { errors: result.errors.slice(0, 3) }
							: {}),
					});
				},
			});
		}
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

