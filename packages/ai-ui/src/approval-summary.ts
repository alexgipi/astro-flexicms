import type { CollectionDisplayMeta, DocumentDisplayLabel } from './document-display';

/**
 * Resumen compacto de aprobación (agent-flows R6.5 y recipes de proyecto):
 * cada documento/entrada en una línea legible (título/campos clave), nunca el
 * JSON crudo del input. Los batches built-in tienen resumen propio; cualquier
 * tool de proyecto (`ensureVariantType`, `generateProductVariants`,
 * `setProductCategories` o tools app-level) recibe un resumen legible.
 */
export interface ApprovalSummary {
	title: string;
	rows: string[];
}

/** Índice de metadatos/etiquetas recolectado de los mensajes previos del chat. */
export interface ApprovalDisplayIndex {
	collections?: Record<string, CollectionDisplayMeta>;
	documents?: Record<string, DocumentDisplayLabel>;
}

const LABEL_KEYS = ['title', 'name', 'label', 'slug', 'email', 'sku'] as const;
const DETAIL_KEYS = ['slug', 'name', 'status', 'sku', 'email', 'category'] as const;
const MAX_ROWS = 25;
const MAX_LIST_ITEMS = 8;
const MAX_TEXT_LENGTH = 140;

function scalarText(value: unknown): string | undefined {
	if (typeof value === 'string' && value.trim() !== '') return value.trim();
	if (typeof value === 'number' || typeof value === 'boolean') return String(value);
	return undefined;
}

function truncate(text: string, max = MAX_TEXT_LENGTH): string {
	return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function readCollectionMeta(value: unknown): CollectionDisplayMeta | undefined {
	if (!isRecord(value)) return undefined;
	const meta: CollectionDisplayMeta = {};
	const slug = scalarText(value.slug);
	if (slug !== undefined) meta.slug = slug;
	const useAsTitle = scalarText(value.useAsTitle);
	if (useAsTitle !== undefined) meta.useAsTitle = useAsTitle;
	if (Array.isArray(value.defaultColumns)) {
		const columns = value.defaultColumns.filter(
			(entry): entry is string => typeof entry === 'string' && entry !== '',
		);
		if (columns.length > 0) meta.defaultColumns = columns;
	}
	const slugField = scalarText(value.slugField);
	if (slugField !== undefined) meta.slugField = slugField;
	if (typeof value.trash === 'boolean') meta.trash = value.trash;
	return Object.keys(meta).length > 0 ? meta : undefined;
}

function indexKey(collection: string, id: unknown): string {
	return `${collection}:${String(id)}`;
}

/**
 * Construye un índice a partir de resultados de tools ya presentes en la
 * conversación (`content_describe`, `content_find`, `content_findTrash`,
 * `content_findByID`, ...): colección -> metadata de presentación y
 * documento -> título/slug. Permite que las tarjetas de aprobación muestren el
 * título/slug en lugar del ID sin llamadas de red adicionales.
 */
export function collectApprovalDisplayIndex(
	messages: ReadonlyArray<{ parts?: ReadonlyArray<unknown> }>,
): ApprovalDisplayIndex {
	const collections: Record<string, CollectionDisplayMeta> = {};
	const pendingDocs: Array<{ collection: string; doc: Record<string, unknown> }> = [];
	for (const message of messages) {
		for (const part of message.parts ?? []) {
			if (!isRecord(part)) continue;
			const input = isRecord(part.input) ? part.input : undefined;
			const output = isRecord(part.output) ? part.output : undefined;
			if (!output) continue;
			if (Array.isArray(output.collections)) {
				for (const entry of output.collections) {
					if (!isRecord(entry)) continue;
					const slug = scalarText(entry.slug);
					if (!slug) continue;
					const meta = readCollectionMeta(entry);
					if (meta) collections[slug] = { ...collections[slug], ...meta };
				}
			}
			const collection = input ? scalarText(input.collection) : undefined;
			if (!collection) continue;
			const meta = readCollectionMeta(output.collection);
			if (meta) collections[collection] = { ...collections[collection], ...meta };
			if (Array.isArray(output.docs)) {
				for (const doc of output.docs) {
					if (isRecord(doc)) pendingDocs.push({ collection, doc });
				}
			} else if (!Array.isArray(output.deleted) && !Array.isArray(output.restored)) {
				if (isRecord(output) && output.id !== undefined) {
					pendingDocs.push({ collection, doc: output });
				}
			}
		}
	}
	const documents: Record<string, DocumentDisplayLabel> = {};
	for (const { collection, doc } of pendingDocs) {
		const id = scalarText(doc.id);
		if (!id) continue;
		const meta = collections[collection];
		let title: string | undefined;
		if (meta?.useAsTitle) title = scalarText(doc[meta.useAsTitle]);
		if (title === undefined) {
			for (const key of ['title', 'name', 'label', 'email', 'sku']) {
				title = scalarText(doc[key]);
				if (title !== undefined) break;
			}
		}
		const slugField = meta?.slugField ?? 'slug';
		const slug = scalarText(doc[slugField]) ?? scalarText(doc.slug);
		const entry: DocumentDisplayLabel = {};
		if (title !== undefined) entry.title = title;
		if (slug !== undefined) entry.slug = slug;
		if (entry.title !== undefined || entry.slug !== undefined) {
			documents[indexKey(collection, id)] = entry;
		}
	}
	return {
		...(Object.keys(collections).length > 0 ? { collections } : {}),
		...(Object.keys(documents).length > 0 ? { documents } : {}),
	};
}

function resolveApprovalRef(
	collection: string,
	id: unknown,
	displayIndex?: ApprovalDisplayIndex,
): { primary: string; secondary?: string } {
	const idText = scalarText(id) ?? '—';
	const doc = displayIndex?.documents?.[indexKey(collection, id)];
	const title = doc?.title;
	const slug = doc?.slug;
	if (title !== undefined) return { primary: title, secondary: slug ?? idText };
	if (slug !== undefined) return { primary: slug, secondary: idText };
	return { primary: idText };
}

function formatRefRow(prefix: string, ref: { primary: string; secondary?: string }): string {
	return ref.secondary !== undefined
		? `${prefix}${ref.primary}\n    ${ref.secondary}`
		: `${prefix}${ref.primary}`;
}

function describeDoc(doc: unknown): string {
	if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return String(doc ?? '—');
	const record = doc as Record<string, unknown>;
	let labelKey: string | undefined;
	let label: string | undefined;
	for (const key of LABEL_KEYS) {
		const text = scalarText(record[key]);
		if (text !== undefined) {
			labelKey = key;
			label = text;
			break;
		}
	}
	if (label === undefined) {
		label = scalarText(record.id) ?? '—';
	}
	const details: string[] = [];
	for (const key of DETAIL_KEYS) {
		if (key === labelKey) continue;
		const text = scalarText(record[key]);
		if (text !== undefined) details.push(`${key}: ${text}`);
		if (details.length >= 2) break;
	}
	return details.length > 0 ? `${label} (${details.join(', ')})` : label;
}

/** Formato inline legible de scalares, listas y objetos (sin JSON crudo). */
function formatInline(value: unknown, depth = 0): string | undefined {
	const scalar = scalarText(value);
	if (scalar !== undefined) return truncate(scalar);
	if (Array.isArray(value)) {
		const items: string[] = [];
		for (const item of value.slice(0, MAX_LIST_ITEMS)) {
			const text = formatInline(item, depth + 1);
			if (text !== undefined) items.push(text);
		}
		if (value.length > MAX_LIST_ITEMS) {
			items.push(`+${value.length - MAX_LIST_ITEMS} more`);
		}
		return items.length > 0 ? truncate(items.join(', ')) : undefined;
	}
	if (value && typeof value === 'object' && depth < 2) {
		const record = value as Record<string, unknown>;
		const labelKey = ['label', 'title', 'name'].find(
			(key) => scalarText(record[key]) !== undefined,
		);
		if (labelKey) {
			const label = scalarText(record[labelKey])!;
			const optionValue = scalarText(record.value);
			if (optionValue !== undefined && optionValue !== label) {
				return truncate(`${label} (${optionValue})`);
			}
			return truncate(label);
		}
		const pairs: string[] = [];
		for (const [key, nested] of Object.entries(record)) {
			if (nested === null || nested === undefined) continue;
			const text = formatInline(nested, depth + 1);
			if (text !== undefined) pairs.push(`${key}: ${text}`);
		}
		return pairs.length > 0 ? truncate(pairs.join(', ')) : undefined;
	}
	return undefined;
}

function formatList(items: readonly unknown[], formatter = (item: unknown) => formatInline(item)): string {
	const shown: string[] = [];
	for (const item of items.slice(0, MAX_LIST_ITEMS)) {
		const text = formatter(item);
		if (text !== undefined) shown.push(text);
	}
	if (items.length > MAX_LIST_ITEMS) {
		shown.push(`+${items.length - MAX_LIST_ITEMS} more`);
	}
	return shown.join(', ');
}

function summarizeGenericFields(record: Record<string, unknown>): string[] {
	const rows: string[] = [];
	for (const [key, value] of Object.entries(record)) {
		if (rows.length >= MAX_ROWS) break;
		if (value === null || value === undefined) continue;
		if (Array.isArray(value)) {
			const list = formatList(value);
			rows.push(`${key} (${value.length}): ${list || '—'}`);
			continue;
		}
		if (typeof value === 'object') {
			const entries = Object.entries(value as Record<string, unknown>);
			for (const [subKey, subValue] of entries) {
				if (rows.length >= MAX_ROWS) break;
				const text = formatInline(subValue);
				if (text !== undefined) rows.push(`${key}.${subKey}: ${text}`);
			}
			continue;
		}
		const text = scalarText(value);
		if (text !== undefined) rows.push(`${key}: ${truncate(text)}`);
	}
	return rows;
}

export function summarizeApprovalInput(
	toolName: string,
	input: unknown,
	displayIndex?: ApprovalDisplayIndex,
): ApprovalSummary | null {
	if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
	const record = input as Record<string, unknown>;
	const collection = scalarText(record.collection) ?? 'collection';

	if (toolName === 'content_createMany' && Array.isArray(record.docs)) {
		const docs = record.docs.slice(0, MAX_ROWS);
		return {
			title: `Create ${record.docs.length} document(s) in '${collection}'`,
			rows: docs.map((doc, index) => `#${index + 1}: ${describeDoc(doc)}`),
		};
	}
	if (toolName === 'content_updateMany' && Array.isArray(record.updates)) {
		const updates = record.updates.slice(0, MAX_ROWS);
		const status = scalarText(record.status);
		const action = status === 'published' ? 'Publish' : status === 'draft' ? 'Unpublish' : 'Update';
		return {
			title:
				action === 'Update'
					? `${action} ${record.updates.length} document(s) in '${collection}'`
					: `${action} ${record.updates.length} document(s) in '${collection}' (status: ${status})`,
			rows: updates.map((entry, index) => {
				if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
					return `#${index + 1}: ${describeDoc(entry)}`;
				}
				const update = entry as Record<string, unknown>;
				const id = scalarText(update.id) ?? '—';
				const described = describeDoc(update.data);
				const detail =
					described === '—' && status !== undefined
						? `status: ${status}`
						: described;
				return `#${index + 1}: ${id} → ${detail}`;
			}),
		};
	}
	if (toolName === 'content_deleteMany' && Array.isArray(record.ids)) {
		const ids = record.ids.slice(0, MAX_ROWS);
		const action = record.permanent === true ? 'Permanently delete' : 'Delete';
		return {
			title: `${action} ${record.ids.length} document(s) from '${collection}'`,
			rows: ids.map((id, index) =>
				formatRefRow(`#${index + 1}: `, resolveApprovalRef(collection, id, displayIndex)),
			),
		};
	}
	if (toolName === 'content_delete') {
		const action = record.permanent === true ? 'Permanently delete' : 'Delete';
		return {
			title: `${action} document from '${collection}'`,
			rows: [formatRefRow('', resolveApprovalRef(collection, record.id, displayIndex))],
		};
	}
	if (toolName === 'content_restore') {
		return {
			title: `Restore document from trash in '${collection}'`,
			rows: [
				formatRefRow('', resolveApprovalRef(collection, record.id, displayIndex)),
				...(record.restoreAsPublished === true ? ['Restore as published: yes'] : []),
			],
		};
	}
	if (toolName === 'content_restoreMany' && Array.isArray(record.ids)) {
		const ids = record.ids.slice(0, MAX_ROWS);
		return {
			title: `Restore ${record.ids.length} document(s) from trash in '${collection}'`,
			rows: ids.map((id, index) =>
				formatRefRow(`#${index + 1}: `, resolveApprovalRef(collection, id, displayIndex)),
			),
		};
	}
	if (toolName === 'content_emptyTrash') {
		return {
			title: `Permanently empty trash of '${collection}'`,
			rows: [],
		};
	}

	// Recipes app-level de producto (spec `ecommerce/ai-product-flows/`).
	if (toolName === 'ensureVariantType') {
		const name = scalarText(record.name);
		const label = scalarText(record.label);
		const display = label ?? name ?? '—';
		const title =
			label && name && label !== name
				? `Variant type '${truncate(display)}' (${truncate(name)})`
				: `Variant type '${truncate(display)}'`;
		const rows: string[] = [];
		if (Array.isArray(record.options)) {
			const list = formatList(record.options);
			rows.push(`Options (${record.options.length}): ${list || '—'}`);
		}
		if (rows.length === 0) rows.push(`name: ${name ?? '—'}`);
		return { title, rows };
	}
	if (toolName === 'generateProductVariants') {
		const product = scalarText(record.product) ?? '—';
		const rawSelections =
			record.selections && typeof record.selections === 'object' && !Array.isArray(record.selections)
				? Object.entries(record.selections as Record<string, unknown>)
				: [];
		const rows: string[] = [];
		for (const [typeId, options] of rawSelections.slice(0, MAX_ROWS)) {
			const list = Array.isArray(options) ? formatList(options) : formatInline(options);
			rows.push(`${truncate(typeId)}: ${list || '—'}`);
		}
		if (rawSelections.length > MAX_ROWS) {
			rows.push(`+${rawSelections.length - MAX_ROWS} more types`);
		}
		if (rows.length === 0) rows.push('selections: —');
		return { title: `Generate variants for product '${truncate(product)}'`, rows };
	}
	if (toolName === 'setProductCategories') {
		const product = scalarText(record.product) ?? '—';
		const categories = Array.isArray(record.categories) ? record.categories : [];
		const includeAncestors = record.includeAncestors !== false;
		const append = record.append === true;
		return {
			title: `Assign ${categories.length} ${categories.length === 1 ? 'category' : 'categories'} to product '${truncate(product)}'`,
			rows: [
				`Categories (${categories.length}): ${formatList(categories) || '—'}`,
				`Include ancestors: ${includeAncestors ? 'yes' : 'no'}`,
				`Append: ${append ? 'yes' : 'no'}`,
			],
		};
	}

	// Built-ins no batch conservan su card actual; tools app-level usan un
	// resumen genérico legible basado en el input (nunca JSON crudo).
	if (toolName.startsWith('content_') || toolName.startsWith('admin_')) return null;
	const rows = summarizeGenericFields(record);
	if (rows.length === 0) return null;
	return { title: 'Input summary', rows };
}
