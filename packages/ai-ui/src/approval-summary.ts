/**
 * Resumen compacto de aprobación para las batch tools (agent-flows R6.5):
 * cada documento en una línea legible (título/campos clave), nunca el JSON
 * crudo del input.
 */
export interface ApprovalSummary {
	title: string;
	rows: string[];
}

const LABEL_KEYS = ['title', 'name', 'label', 'slug', 'email', 'sku'] as const;
const DETAIL_KEYS = ['slug', 'name', 'status', 'sku', 'email', 'category'] as const;

function scalarText(value: unknown): string | undefined {
	if (typeof value === 'string' && value.trim() !== '') return value.trim();
	if (typeof value === 'number' || typeof value === 'boolean') return String(value);
	return undefined;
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

export function summarizeApprovalInput(toolName: string, input: unknown): ApprovalSummary | null {
	if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
	const record = input as Record<string, unknown>;
	const collection = scalarText(record.collection) ?? 'collection';
	const maxRows = 25;

	if (toolName === 'content_createMany' && Array.isArray(record.docs)) {
		const docs = record.docs.slice(0, maxRows);
		return {
			title: `Create ${record.docs.length} document(s) in '${collection}'`,
			rows: docs.map((doc, index) => `#${index + 1}: ${describeDoc(doc)}`),
		};
	}
	if (toolName === 'content_updateMany' && Array.isArray(record.updates)) {
		const updates = record.updates.slice(0, maxRows);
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
		const ids = record.ids.slice(0, maxRows);
		return {
			title: `Delete ${record.ids.length} document(s) from '${collection}'`,
			rows: ids.map((id, index) => `#${index + 1}: ${scalarText(id) ?? '—'}`),
		};
	}
	return null;
}
