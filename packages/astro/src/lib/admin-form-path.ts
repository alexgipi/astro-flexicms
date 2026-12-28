import type { FormFieldMeta } from '@flexicms/core/admin/form-meta';
import { effectiveFields } from '@flexicms/core/admin/field-form';

const FORBIDDEN_PATH_NAMES = new Set(['id', 'createdAt', 'updatedAt', 'deletedAt', '_status']);
const FORBIDDEN_FIELD_TYPES = new Set(['join', 'ui']);

function isAllowedField(field: FormFieldMeta): boolean {
	if (!field.name) return false;
	if (FORBIDDEN_PATH_NAMES.has(field.name)) return false;
	if (FORBIDDEN_FIELD_TYPES.has(field.type)) return false;
	return true;
}

function walkFieldPath(
	fields: readonly FormFieldMeta[],
	draftValue: unknown,
	segments: readonly string[],
): boolean {
	if (segments.length === 0) return false;
	const [head, ...rest] = segments;
	const field = effectiveFields(fields).find((candidate) => candidate.name === head);
	if (!field || !isAllowedField(field)) return false;
	if (rest.length === 0) return true;

	const container =
		draftValue && typeof draftValue === 'object' && !Array.isArray(draftValue)
			? (draftValue as Record<string, unknown>)[head]
			: undefined;

	if (field.type === 'group') {
		// Grupos ausentes se pueden crear con updateDraftPath; los presentes se
		// validan por sus campos.
		const next =
			container && typeof container === 'object' && !Array.isArray(container)
				? container
				: {};
		return walkFieldPath(field.fields ?? [], next, rest);
	}

	if (field.type === 'array') {
		if (!/^\d+$/.test(rest[0])) return false;
		if (!Array.isArray(container)) return false;
		const index = Number(rest[0]);
		if (!Number.isInteger(index) || index < 0 || index >= container.length) return false;
		const row = container[index];
		return walkFieldPath(field.fields ?? [], row, rest.slice(1));
	}

	if (field.type === 'blocks') {
		if (!/^\d+$/.test(rest[0])) return false;
		if (!Array.isArray(container)) return false;
		const index = Number(rest[0]);
		if (!Number.isInteger(index) || index < 0 || index >= container.length) return false;
		const item = container[index];
		const blocks = field.blocks ?? [];
		const blockType =
			item && typeof item === 'object' && !Array.isArray(item)
				? (item as Record<string, unknown>).blockType
				: undefined;
		const matching =
			typeof blockType === 'string'
				? blocks.find((block) => block.slug === blockType)
				: undefined;
		const blockFields = matching
			? matching.fields
			: blocks.flatMap((block) => block.fields);
		return walkFieldPath(blockFields, item, rest.slice(1));
	}

	return false;
}

/**
 * Valida un path punteado contra el árbol de campos del formulario y el draft
 * actual (R4.10): layouts transparentes no aparecen, groups con nombre sí,
 * arrays/blocks exigen índice numérico de una fila existente y se rechazan
 * campos de sistema/join/ui.
 */
export function validateFormFieldPath(
	fields: readonly FormFieldMeta[],
	draft: Record<string, unknown> | null | undefined,
	path: string,
): boolean {
	if (typeof path !== 'string' || path.trim() === '' || path !== path.trim()) return false;
	if (path.length > 500) return false;
	const segments = path.split('.');
	if (segments.some((segment) => segment === '' || /^\s|\s$/.test(segment))) return false;
	return walkFieldPath(fields, draft ?? {}, segments);
}

function resolveFieldMetaPath(
	fields: readonly FormFieldMeta[],
	draftValue: unknown,
	segments: readonly string[],
): FormFieldMeta | undefined {
	if (segments.length === 0) return undefined;
	const [head, ...rest] = segments;
	const field = effectiveFields(fields).find((candidate) => candidate.name === head);
	if (!field || !isAllowedField(field)) return undefined;
	if (rest.length === 0) return field;
	const container =
		draftValue && typeof draftValue === 'object' && !Array.isArray(draftValue)
			? (draftValue as Record<string, unknown>)[head]
			: undefined;
	if (field.type === 'group') {
		const next =
			container && typeof container === 'object' && !Array.isArray(container)
				? container
				: {};
		return resolveFieldMetaPath(field.fields ?? [], next, rest);
	}
	if (field.type === 'array') {
		if (!/^\d+$/.test(rest[0])) return undefined;
		if (!Array.isArray(container)) return undefined;
		const index = Number(rest[0]);
		if (!Number.isInteger(index) || index < 0 || index >= container.length) return undefined;
		return resolveFieldMetaPath(field.fields ?? [], container[index], rest.slice(1));
	}
	if (field.type === 'blocks') {
		if (!/^\d+$/.test(rest[0])) return undefined;
		if (!Array.isArray(container)) return undefined;
		const index = Number(rest[0]);
		if (!Number.isInteger(index) || index < 0 || index >= container.length) return undefined;
		const item = container[index];
		const blocks = field.blocks ?? [];
		const blockType =
			item && typeof item === 'object' && !Array.isArray(item)
				? (item as Record<string, unknown>).blockType
				: undefined;
		const matching =
			typeof blockType === 'string'
				? blocks.find((block) => block.slug === blockType)
				: undefined;
		const blockFields = matching
			? matching.fields
			: blocks.flatMap((block) => block.fields);
		return resolveFieldMetaPath(blockFields, item, rest.slice(1));
	}
	return undefined;
}

/** Resuelve la meta del campo destino de un path (para validar/normalizar). */
export function resolveFormFieldMeta(
	fields: readonly FormFieldMeta[],
	draft: Record<string, unknown> | null | undefined,
	path: string,
): FormFieldMeta | undefined {
	if (typeof path !== 'string' || path.trim() === '' || path !== path.trim()) return undefined;
	if (path.length > 500) return undefined;
	const segments = path.split('.');
	if (segments.some((segment) => segment === '' || /^\s|\s$/.test(segment))) return undefined;
	return resolveFieldMetaPath(fields, draft ?? {}, segments);
}
