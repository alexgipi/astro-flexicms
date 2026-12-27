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

export function summarizeApprovalInput(toolName: string, input: unknown): ApprovalSummary | null {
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
		return {
			title: `Delete ${record.ids.length} document(s) from '${collection}'`,
			rows: ids.map((id, index) => `#${index + 1}: ${scalarText(id) ?? '—'}`),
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
