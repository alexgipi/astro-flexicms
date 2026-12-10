import type { FormFieldMeta } from './form-meta';
import { formatFieldLabel, resolveConfiguredLabel } from '../flexi/labels';

const scalarFieldTypes = new Set([
	'text', 'slug', 'email', 'textarea', 'code', 'number', 'date', 'checkbox', 'select', 'radio', 'point',
]);

/** Tipos requeridos que la subida rápida no puede editar: bloquean el create (F5). */
const blockedFieldTypes = new Set(['array', 'blocks', 'group', 'relationship', 'upload']);

/**
 * Motivo por el que la subida rápida no puede completar el campo requerido, o
 * `undefined` si el campo tiene control compatible. Los tipos complejos se
 * bloquean en lugar de ofrecerse como JSON: el documento destino debe crearse
 * desde su propia colección y luego seleccionarse en el picker.
 */
export function requiredFieldBlockReason(field: FormFieldMeta): string | undefined {
	if (!blockedFieldTypes.has(field.type)) return undefined;
	return `«${resolveConfiguredLabel(field.label, 'en', 'en', formatFieldLabel(field.name))}» es de tipo ${field.type} y no se puede completar desde la subida rápida. Créalo desde su colección y selecciónalo aquí.`;
}

export function usesJsonRequiredFieldEditor(field: FormFieldMeta): boolean {
	if (blockedFieldTypes.has(field.type)) return false;
	if (field.type === 'json') return true;
	return !scalarFieldTypes.has(field.type);
}

export function requiredFieldJsonHint(field: FormFieldMeta): string {
	return 'Introduce un valor JSON válido con la forma que espera este campo.';
}

function getAtPath(data: Record<string, unknown>, path: string): unknown {
	return path.split('.').filter(Boolean).reduce<unknown>((current, part) => {
		if (!current || typeof current !== 'object' || Array.isArray(current)) return undefined;
		return (current as Record<string, unknown>)[part];
	}, data);
}

function setAtPath(data: Record<string, unknown>, path: string, value: unknown): void {
	const parts = path.split('.').filter(Boolean);
	if (parts.length === 0) return;
	let current = data;
	for (const part of parts.slice(0, -1)) {
		const existing = current[part];
		if (!existing || typeof existing !== 'object' || Array.isArray(existing)) current[part] = {};
		current = current[part] as Record<string, unknown>;
	}
	current[parts[parts.length - 1]] = value;
}

function parseJsonValue(value: unknown): unknown {
	if (typeof value !== 'string') return value;
	return JSON.parse(value) as unknown;
}

function cloneData(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(cloneData);
	if (isRecord(value)) return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, cloneData(child)]));
	return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

export function serializeRequiredCreateFields(
	fields: readonly FormFieldMeta[],
	data: Record<string, unknown>,
): { data?: Record<string, unknown>; errors: string[] } {
	const serialized = cloneData(data) as Record<string, unknown>;
	const errors: string[] = [];
	for (const field of fields) {
		if (requiredFieldBlockReason(field) || !usesJsonRequiredFieldEditor(field)) continue;
		const value = getAtPath(serialized, field.name);
		if (value === undefined || value === null || value === '') continue;
		let parsed: unknown;
		try {
			parsed = parseJsonValue(value);
		} catch {
			errors.push(`${resolveConfiguredLabel(field.label, 'en', 'en', formatFieldLabel(field.name))}: introduce un JSON válido.`);
			continue;
		}
		setAtPath(serialized, field.name, parsed);
	}
	return errors.length > 0 ? { errors } : { data: serialized, errors };
}
