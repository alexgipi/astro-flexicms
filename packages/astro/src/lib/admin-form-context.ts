import {
	AI_DEFAULTS,
	serializeAiFieldValue,
	type AiBlockContext,
	type AiFieldContext,
	type AiFieldOption,
	type AiFieldReference,
} from '@flexicms/ai';
import {
	AI_RICHTEXT_LIMITS,
	RichTextConversionError,
	buildRichTextOutline,
	filterRichTextOutline,
	limitRichTextOutline,
	markdownToRichTextDoc,
	richTextDocFingerprint,
	richTextDocToMarkdown,
	isRichTextDoc,
	isEmptyDoc,
	filterRichTextDocByRefs,
	validateRichTextDoc,
	validateRichTextForField,
	type RichTextBlockSchema,
	type RichTextBlockValidationOptions,
	type RichTextDoc,
	type RichTextOutlineNode,
} from '@flexicms/richtext/server';
import type { FormBlocksMeta, FormFieldMeta } from '@flexicms/core/admin/form-meta';
import {
	effectiveFields,
	formatDraftValue,
	validateFieldMeta,
	type DraftFmt,
} from '@flexicms/core/admin/field-form';
import { rowId } from '@flexicms/core/admin/path';
import { formatFieldLabel, resolveConfiguredLabel } from '@flexicms/core/flexi/labels';

const FORBIDDEN_PATH_NAMES = new Set(['id', 'createdAt', 'updatedAt', 'deletedAt', '_status']);
const FORBIDDEN_FIELD_TYPES = new Set(['join', 'ui']);
const MAX_LABEL_CHARS = 300;

function isAllowedField(field: FormFieldMeta): boolean {
	if (!field.name) return false;
	if (FORBIDDEN_PATH_NAMES.has(field.name)) return false;
	if (FORBIDDEN_FIELD_TYPES.has(field.type)) return false;
	return true;
}

interface FieldContextBudget {
	remaining: number;
}

function resolveLabelText(
	label: FormFieldMeta['label'],
	fallback: string,
	language: string | undefined,
	fallbackLanguage: string | undefined,
): string {
	const resolvedLanguage = language ?? 'en';
	const text = resolveConfiguredLabel(
		label,
		resolvedLanguage,
		fallbackLanguage ?? resolvedLanguage,
		fallback,
	);
	return text.length > MAX_LABEL_CHARS ? text.slice(0, MAX_LABEL_CHARS) : text;
}

function resolveContextLabel(
	field: FormFieldMeta,
	language: string | undefined,
	fallbackLanguage: string | undefined,
): string {
	return resolveLabelText(field.label, formatFieldLabel(field.name ?? ''), language, fallbackLanguage);
}

function collectBlockContexts(
	blocks: readonly FormBlocksMeta[],
	language: string | undefined,
	fallbackLanguage: string | undefined,
	budget: FieldContextBudget,
	inheritedLocalized = false,
): AiBlockContext[] {
	const out: AiBlockContext[] = [];
	for (const block of blocks) {
		if (budget.remaining <= 0) break;
		if (typeof block?.slug !== 'string' || block.slug.trim() === '') continue;
		if (budget.remaining <= 0) break;
		budget.remaining -= 1;
		const fields: AiFieldContext[] = [];
		collectFields(
			block.fields ?? [],
			'',
			language,
			fallbackLanguage,
			budget,
			fields,
			inheritedLocalized,
		);
		out.push({
			slug: block.slug,
			label: resolveLabelText(block.label, block.slug, language, fallbackLanguage),
			fields,
		});
	}
	return out;
}

function collectFields(
	fields: readonly FormFieldMeta[],
	prefix: string,
	language: string | undefined,
	fallbackLanguage: string | undefined,
	budget: FieldContextBudget,
	out: AiFieldContext[],
	inheritedLocalized = false,
): void {
	for (const field of effectiveFields(fields)) {
		if (budget.remaining <= 0) return;
		if (!isAllowedField(field)) continue;
		const path = prefix ? `${prefix}.${field.name}` : field.name;
		const localized = inheritedLocalized || field.localized === true;
		if (field.type === 'group') {
			const nestedFields = (field.fields ?? []) as FormFieldMeta[];
			const before = out.length;
			collectFields(
				nestedFields,
				path,
				language,
				fallbackLanguage,
				budget,
				out,
				localized,
			);
			// Un grupo vacío o solo con campos no editables sigue siendo un path válido.
			if (out.length === before && budget.remaining > 0) {
				budget.remaining -= 1;
				out.push(buildFieldContext(field, path, language, fallbackLanguage, localized));
			}
			continue;
		}
		if (budget.remaining <= 0) return;
		budget.remaining -= 1;
		if (field.type === 'blocks') {
			const blocks = collectBlockContexts(
				field.blocks ?? [],
				language,
				fallbackLanguage,
				budget,
				localized,
			);
			out.push({
				...buildFieldContext(field, path, language, fallbackLanguage, localized),
				...(blocks.length > 0 ? { blocks } : {}),
			});
			continue;
		}
		out.push(buildFieldContext(field, path, language, fallbackLanguage, localized));
	}
}

function collectFieldOptions(field: FormFieldMeta): AiFieldOption[] | undefined {
	if (!Array.isArray(field.options) || field.options.length === 0) return undefined;
	const options: AiFieldOption[] = [];
	for (const option of field.options.slice(0, AI_DEFAULTS.maxFieldOptions)) {
		if (!option || typeof option !== 'object') continue;
		if (typeof option.value !== 'string' || option.value === '') continue;
		const value =
			option.value.length > MAX_LABEL_CHARS
				? `${option.value.slice(0, MAX_LABEL_CHARS - 1)}…`
				: option.value;
		const rawLabel = typeof option.label === 'string' ? option.label : '';
		const label =
			rawLabel && rawLabel !== option.value
				? rawLabel.length > MAX_LABEL_CHARS
					? `${rawLabel.slice(0, MAX_LABEL_CHARS - 1)}…`
					: rawLabel
				: undefined;
		options.push({ value, ...(label !== undefined ? { label } : {}) });
	}
	return options.length > 0 ? options : undefined;
}

function buildFieldContext(
	field: FormFieldMeta,
	path: string,
	language: string | undefined,
	fallbackLanguage: string | undefined,
	inheritedLocalized = false,
): AiFieldContext {
	const options = collectFieldOptions(field);
	return {
		name: path,
		label: resolveContextLabel(field, language, fallbackLanguage),
		type: field.type,
		...(field.localized === true || inheritedLocalized ? { localized: true } : {}),
		...(field.hasMany === true ? { hasMany: true } : {}),
		...(field.relationTo !== undefined ? { relationTo: field.relationTo } : {}),
		...(options ? { options } : {}),
	};
}

/**
 * Resumen compacto de los campos editables del formulario (R13.1/R13.2): misma
 * notación de paths que `updateDraftPath`, layouts transparentes omitidos,
 * `group`/tab con nombre incluido en el path de sus hijos, y `array`/`blocks`/
 * `richText` como path contenedor (sin expandir filas). Se excluyen campos de
 * sistema, `join` y `ui`, y se acota al máximo de `AI_DEFAULTS.maxContextFields`.
 */
export function collectFormFieldContexts(
	fields: readonly FormFieldMeta[],
	language?: string,
	fallbackLanguage?: string,
	maxFields: number = AI_DEFAULTS.maxContextFields,
): AiFieldContext[] {
	const out: AiFieldContext[] = [];
	const limit = Math.max(0, Math.min(maxFields, AI_DEFAULTS.maxContextFields));
	collectFields(fields, '', language, fallbackLanguage, { remaining: limit }, out);
	return out;
}

/** Lee un path punteado (con índices numéricos para arrays) del draft actual. */
export function readDraftPathValue(draft: unknown, path: string): unknown {
	if (typeof path !== 'string' || path.trim() === '') return undefined;
	let current: unknown = draft;
	for (const segment of path.split('.')) {
		if (current === null || current === undefined) return undefined;
		if (Array.isArray(current)) {
			if (!/^\d+$/.test(segment)) return undefined;
			const index = Number(segment);
			if (!Number.isInteger(index) || index < 0 || index >= current.length) return undefined;
			current = current[index];
		} else if (typeof current === 'object') {
			current = (current as Record<string, unknown>)[segment];
		} else {
			return undefined;
		}
	}
	return current;
}

function collectRichTextText(value: unknown, out: string[]): void {
	if (typeof value === 'string') {
		if (value.trim() !== '') out.push(value.trim());
		return;
	}
	if (Array.isArray(value)) {
		for (const item of value) collectRichTextText(item, out);
		return;
	}
	if (!value || typeof value !== 'object') return;
	const node = value as Record<string, unknown>;
	if (typeof node.text === 'string' && node.text.trim() !== '') out.push(node.text.trim());
	for (const key of ['content', 'children']) {
		if (key in node) collectRichTextText(node[key], out);
	}
}

/**
 * Convierte el valor de un campo en texto compacto para el contexto del modelo:
 * `richText` se extrae como texto plano y el resto se serializa/trunca con
 * `serializeAiFieldValue` (R13.2).
 */
function compactBlocksValue(value: unknown): unknown {
	if (!Array.isArray(value)) return value;
	return value.map((item) => {
		if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
		const compact: Record<string, unknown> = {};
		for (const [key, entry] of Object.entries(item as Record<string, unknown>)) {
			// `id` se conserva para que el modelo lo devuelva al reescribir el
			// array y los bloques mantengan identidad; `_key` es efímera de UI.
			if (key === '_key') continue;
			compact[key] = entry;
		}
		return compact;
	});
}

export function compactFieldContextValue(
	fieldType: string | undefined,
	value: unknown,
	maxChars: number = AI_DEFAULTS.maxFieldRefChars,
): string | undefined {
	if (value === undefined) return undefined;
	if (fieldType === 'blocks') {
		return serializeAiFieldValue(compactBlocksValue(value), maxChars);
	}
	if (fieldType === 'richText') {
		const parts: string[] = [];
		collectRichTextText(value, parts);
		const text = parts.join('\n').replace(/\n{3,}/g, '\n\n').trim();
		if (text !== '') return serializeAiFieldValue(text, maxChars);
	}
	return serializeAiFieldValue(value, maxChars);
}

/**
 * Canonicaliza el campo top-level afectado por una edición de la IA (R4.10):
 * `formatDraftValue` asigna ids/`_key` estables y completa la forma de filas
 * de `array`/`blocks`/`richText`. Sin esto, un bloque nuevo sin `id` recibiría
 * un id aleatorio distinto en cada `toBody()`/autosave, cambiando la huella en
 * bucle y disparando guardados infinitos.
 */
export function formatAiFieldDraftValue(
	fields: readonly FormFieldMeta[],
	draft: Record<string, unknown>,
	path: string,
	mode: 'create' | 'edit',
	fmt: DraftFmt,
): { field: string; value: unknown } | null {
	const topName = path.split('.')[0];
	if (!topName) return null;
	const field = effectiveFields(fields).find((candidate) => candidate.name === topName);
	if (!field) return null;
	const value = formatDraftValue(field, draft[topName], mode, fmt, false);
	return { field: topName, value };
}

const SIMPLE_DRAFT_FMT: DraftFmt = {
	stringify: (value: unknown) => (value === null || value === undefined ? '' : String(value)),
	resolveDefault: (value: unknown) => (value === null || value === undefined ? '' : String(value)),
};

/** Esquema de bloques embebibles del campo richText para validar `flexiBlock`. */
export function richTextBlockValidationOptions(
	field: Pick<FormFieldMeta, 'blocks'>,
	mode: 'create' | 'edit',
	fmt: DraftFmt = SIMPLE_DRAFT_FMT,
): RichTextBlockValidationOptions {
	const blocks = Array.isArray(field.blocks) ? field.blocks : [];
	if (blocks.length === 0) return { blocks: [] };
	const schemas: RichTextBlockSchema[] = [];
	for (const block of blocks) {
		const fields = effectiveFields(block.fields ?? []);
		schemas.push({
			slug: block.slug,
			...(block.disableBlockName ? { disableBlockName: true } : {}),
			fields: fields
				.filter((nested) => typeof nested.name === 'string' && nested.name !== '')
				.map((nested) => ({
					name: nested.name,
					required: nested.required === true && nested.type !== 'checkbox',
				})),
		});
	}
	const bySlug = new Map(blocks.map((block) => [block.slug, block] as const));
	const validateBlock = (blockType: string, attrs: Record<string, unknown>): true | string => {
		const block = bySlug.get(blockType);
		if (!block) return `el bloque '${blockType}' no está permitido en este campo`;
		for (const nested of effectiveFields(block.fields ?? [])) {
			if (!nested.name) continue;
			const error = validateFieldMeta(
				nested,
				attrs[nested.name],
				`${blockType}.${nested.name}`,
				{ mode, root: attrs, event: 'onChange' },
				attrs,
			);
			if (error) return `el bloque '${blockType}' campo '${nested.name}': ${error}`;
		}
		return true;
	};
	return {
		blocks: schemas,
		validateBlock,
		normalizeBlock: (blockType, attrs) => {
			const block = bySlug.get(blockType);
			if (!block) return attrs;
			const out: Record<string, unknown> = { ...attrs };
			out.id = typeof attrs.id === 'string' && attrs.id !== '' ? attrs.id : rowId();
			for (const nested of effectiveFields(block.fields ?? [])) {
				if (!nested.name) continue;
				if (nested.name === '_key' || nested.name === 'blockType' || nested.name === 'blockName') continue;
				out[nested.name] = formatDraftValue(nested, attrs[nested.name], mode, fmt, false);
			}
			return out;
		},
	};
}

/**
 * Valida y canonicaliza el valor de un campo `richText` (R1.3/R1.4):
 * - `null`/`undefined`/texto vacío → `null`;
 * - string → Markdown del subconjunto soportado convertido a documento;
 * - objeto → debe ser un `RichTextDoc` válido con sus `flexiBlock` permitidos;
 * - cualquier otra forma (JSON inválido, array, número…) → error seguro.
 * Los ids/attrs de bloque se canonicalizan con `formatDraftValue`.
 */
export function normalizeRichTextFieldValue(
	field: FormFieldMeta,
	value: unknown,
	mode: 'create' | 'edit',
	fmt: DraftFmt = SIMPLE_DRAFT_FMT,
): RichTextDoc | null {
	const options = richTextBlockValidationOptions(field, mode, fmt);
	if (value === null || value === undefined) return null;
	let doc: RichTextDoc | null;
	if (typeof value === 'string') {
		const trimmed = value.trim();
		const looksLikeJson = trimmed.startsWith('{') || trimmed.startsWith('[');
		if (looksLikeJson) {
			let parsed: unknown;
			try {
				parsed = JSON.parse(trimmed);
			} catch {
				throw new RichTextConversionError(
					'Valor richText inválido: JSON inválido; envía un documento RichTextDoc o Markdown convertible.',
				);
			}
			if (!isRichTextDoc(parsed)) {
				throw new RichTextConversionError(
					'Valor richText inválido: el JSON no es un documento richText.',
				);
			}
			value = parsed;
		}
	}
	if (typeof value === 'string') {
		if (/<\/?[a-zA-Z][^>]*>/.test(value)) {
			throw new RichTextConversionError('El Markdown no admite HTML crudo.');
		}
		doc = markdownToRichTextDoc(value, { ...options, skipValidation: true });
		if (doc !== null) {
			const valid = validateRichTextForField(doc, options);
			if (valid !== true) {
				throw new RichTextConversionError(`Markdown inválido para richText: ${valid}.`);
			}
		}
	} else if (isRichTextDoc(value)) {
		const valid = validateRichTextForField(value, options);
		if (valid !== true) {
			throw new RichTextConversionError(`Valor richText inválido: ${valid}.`);
		}
		doc = value;
	} else {
		throw new RichTextConversionError(
			'Valor richText inválido: debe ser un documento richText o Markdown convertible.',
		);
	}
	if (doc === null) return null;
	const formatted = formatDraftValue(field, doc, mode, fmt, false);
	if (!isRichTextDoc(formatted)) {
		const valid = validateRichTextDoc(formatted);
		if (valid !== true) {
			throw new RichTextConversionError(`Valor richText inválido: ${valid}.`);
		}
		throw new RichTextConversionError('Valor richText inválido tras canonicalizar.');
	}
	return isEmptyDoc(formatted) ? null : formatted;
}

export interface FormFieldReader {
	getFields?: () => AiFieldContext[];
	getFieldValue?: (path: string, locale?: string) => unknown;
	getFieldValuesByLocale?: (path: string) => Record<string, unknown> | undefined;
	getAvailableLocales?: () => string[];
}

export interface ReadFormFieldRichTextContext {
	/** Revisión estable del documento: cambia con cualquier edición. */
	revision: string;
	/** Árbol direccionable de nodos (refs válidas solo para esta revisión). */
	outline?: RichTextOutlineNode[];
	/** Serialización al subconjunto Markdown soportado. */
	markdown?: string;
	/** `true` si el outline/markdown se truncó por límites. */
	truncated?: boolean;
}

export interface ReadFormFieldContextResult extends AiFieldContext {
	value?: string;
	/** Lectura estructurada (solo campos `richText`). */
	richtext?: ReadFormFieldRichTextContext;
	/** Locale solicitado cuando se leyó un campo localizado con `locale`. */
	locale?: string;
	/** Valores por locale cuando se pidió `allLocales` en un campo localizado. */
	valuesByLocale?: Record<string, string>;
}

export interface ReadFormFieldsResult {
	fields: ReadFormFieldContextResult[];
	notFound: string[];
}

export type RichTextReadFormat = 'outline' | 'markdown' | 'both';

export interface ReadFormFieldsOptions {
	maxPaths?: number;
	locale?: string;
	allLocales?: boolean;
	/** Para campos `richText`: qué representación estructurada devolver (default `both`). */
	richTextFormat?: RichTextReadFormat;
	/** Para campos `richText`: devolver solo estos nodos (y sus descendientes). */
	nodeRefs?: readonly string[];
}

function truncateText(text: string, maxChars: number): { text: string; truncated: boolean } {
	if (text.length <= maxChars) return { text, truncated: false };
	return { text: `${text.slice(0, Math.max(0, maxChars - 1))}…`, truncated: true };
}

function buildReadRichTextContext(
	raw: unknown,
	options: Pick<ReadFormFieldsOptions, 'richTextFormat' | 'nodeRefs'>,
): ReadFormFieldRichTextContext {
	const format = options.richTextFormat ?? 'both';
	const refs =
		Array.isArray(options.nodeRefs) && options.nodeRefs.length > 0
			? options.nodeRefs.map((ref) => String(ref))
			: undefined;
	const revision = richTextDocFingerprint(
		isRichTextDoc(raw) && isEmptyDoc(raw) ? null : (raw ?? null),
	);
	const context: ReadFormFieldRichTextContext = { revision };
	if (format === 'outline' || format === 'both') {
		let outline = buildRichTextOutline(isRichTextDoc(raw) ? raw : null);
		if (refs) outline = filterRichTextOutline(outline, refs);
		const limited = limitRichTextOutline(outline, AI_RICHTEXT_LIMITS.maxOutlineChars);
		context.outline = limited.outline;
		if (limited.truncated) context.truncated = true;
	}
	if (format === 'markdown' || format === 'both') {
		const source = refs && isRichTextDoc(raw) ? filterRichTextDocByRefs(raw, refs) : raw;
		const markdown = richTextDocToMarkdown(isRichTextDoc(source) ? source : null);
		const limited = truncateText(markdown, AI_RICHTEXT_LIMITS.maxMarkdownChars);
		context.markdown = limited.text;
		if (limited.truncated) context.truncated = true;
	}
	return context;
}

/**
 * Respuesta de `admin_read_form_fields` (R13.6): devuelve solo los campos
 * pedidos con su metadata (label/tipo/options/blocks) y el valor actual del
 * draft compactado; los paths desconocidos se reportan en `notFound`. En
 * campos `localized` acepta `locale` para leer otro locale del draft y
 * `allLocales` para devolver `valuesByLocale`.
 */
export function readFormFieldContexts(
	reader: FormFieldReader,
	paths: readonly string[],
	options: ReadFormFieldsOptions = {},
): ReadFormFieldsResult {
	const maxPaths = options.maxPaths ?? AI_DEFAULTS.maxFieldReadPaths;
	const requestedLocale =
		typeof options.locale === 'string' && options.locale.trim() !== ''
			? options.locale.trim()
			: undefined;
	if (requestedLocale !== undefined) {
		const locales = reader.getAvailableLocales?.();
		if (Array.isArray(locales) && locales.length > 0 && !locales.includes(requestedLocale)) {
			throw new Error(
				`Unknown locale "${requestedLocale}". Available locales: ${locales.join(', ')}.`,
			);
		}
	}
	const available = new Map(
		(reader.getFields?.() ?? []).map((field) => [field.name, field] as const),
	);
	const fields: ReadFormFieldContextResult[] = [];
	const notFound: string[] = [];
	const seen = new Set<string>();
	let processed = 0;
	for (const rawPath of paths) {
		if (processed >= maxPaths) break;
		const path = typeof rawPath === 'string' ? rawPath.trim() : '';
		if (!path || seen.has(path)) continue;
		seen.add(path);
		processed += 1;
		const field = available.get(path);
		if (!field) {
			notFound.push(path);
			continue;
		}
		const localized = field.localized === true;
		const raw =
			localized && requestedLocale !== undefined
				? reader.getFieldValue?.(path, requestedLocale)
				: reader.getFieldValue?.(path);
		const value = compactFieldContextValue(field.type, raw);
		const richtext =
			field.type === 'richText' ? buildReadRichTextContext(raw, options) : undefined;
		let valuesByLocale: Record<string, string> | undefined;
		if (localized && options.allLocales === true && reader.getFieldValuesByLocale) {
			const rawMap = reader.getFieldValuesByLocale(path) ?? {};
			const entries = Object.entries(rawMap)
				.map(([code, entryValue]) => {
					const compacted = compactFieldContextValue(field.type, entryValue);
					return compacted !== undefined ? ([code, compacted] as const) : undefined;
				})
				.filter((entry): entry is readonly [string, string] => entry !== undefined);
			if (entries.length > 0) valuesByLocale = Object.fromEntries(entries);
		}
		fields.push({
			...field,
			...(localized && requestedLocale !== undefined ? { locale: requestedLocale } : {}),
			...(value !== undefined ? { value } : {}),
			...(richtext ? { richtext } : {}),
			...(valuesByLocale ? { valuesByLocale } : {}),
		});
	}
	return { fields, notFound };
}

/** Construye una referencia de campo con su valor actual compactado. */
export function buildFieldReference(input: {
	path: string;
	label?: string;
	fieldType?: string;
	value?: unknown;
	maxChars?: number;
}): AiFieldReference {
	const value = compactFieldContextValue(input.fieldType, input.value, input.maxChars);
	return {
		path: input.path,
		...(input.label ? { label: input.label } : {}),
		...(input.fieldType ? { fieldType: input.fieldType } : {}),
		...(value !== undefined ? { value } : {}),
	};
}
