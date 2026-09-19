import type { CollectionField, ValidateContext } from '../flexi/types';
import { rehydrateFieldFunction, type SerializedFieldFunction } from '../flexi/client-field';
import { defaultValidateType } from '../validation';
import type { FormFieldMeta } from './form-meta';
import { rowKey } from './path';

/** Formateo de defaults compartido por los formularios del Admin. */
export interface DraftFmt {
	stringify(def: unknown): string;
	resolveDefault(def: unknown): string;
}

export function formatDatetime(value: unknown): string {
	if (value === null || value === undefined) return '';
	const d = new Date(value as string | number);
	if (Number.isNaN(d.getTime())) return '';
	const s = d.toISOString();
	return s.length >= 16 ? s.slice(0, 16) : s;
}

export function relationIds(value: unknown): string {
	const pick = (v: unknown): string => {
		if (v === null || v === undefined) return '';
		if (typeof v === 'object') {
			const id = (v as Record<string, unknown>).id;
			return id === null || id === undefined ? '' : String(id);
		}
		return String(v);
	};
	if (Array.isArray(value)) return value.map(pick).filter((s) => s.length > 0).join(', ');
	return pick(value);
}

export function jsonDraftValue(value: unknown): string {
	if (value === null || value === undefined || value === '') return '';
	if (typeof value === 'string') return value;
	try {
		return JSON.stringify(value, null, 2);
	} catch {
		return String(value);
	}
}

/** Valor draft formateado de un campo (`false`, `''`, datetime-local, comma IDs, …). */
export function formatDraftValue(
	field: CollectionField | FormFieldMeta,
	raw: unknown,
	mode: 'create' | 'edit',
	fmt: DraftFmt,
	applyDefaults: boolean = mode === 'create',
): unknown {
	if ((field as { kind?: 'password' }).kind === 'password') return '';
	switch (field.type) {
		case 'array': {
			const arrayField = field as { fields?: (CollectionField | FormFieldMeta)[] };
			const rows = Array.isArray(raw) ? raw : [];
			return rows
				.map((row) => formatArrayRow(arrayField, row, mode, fmt, applyDefaults))
				.filter((row) => row !== null);
		}
		case 'group': {
			const groupField = field as { fields?: (CollectionField | FormFieldMeta)[] };
			const obj =
				raw !== null && typeof raw === 'object' && !Array.isArray(raw)
					? (raw as Record<string, unknown>)
					: {};
			const out: Record<string, unknown> = {};
			for (const nested of groupField.fields ?? []) {
				out[nested.name] = formatDraftValue(nested, obj[nested.name], mode, fmt, applyDefaults);
			}
			return out;
		}
		case 'blocks': {
			const blocksField = field as { blocks?: Array<{ slug: string; fields: (CollectionField | FormFieldMeta)[]; disableBlockName?: boolean; label?: string }> };
			const rows = Array.isArray(raw) ? raw : [];
			return rows
				.map((row) => formatBlockRow(blocksField, row, mode, fmt, applyDefaults))
				.filter((row) => row !== null);
		}
		case 'checkbox':
			return Boolean(raw);
		case 'date':
			return formatDatetime(raw);
		case 'relationship':
			return relationIds(raw);
		case 'select':
			if (field.hasMany === true) {
				if (Array.isArray(raw)) return raw.map((v) => String(v));
				if (raw === null || raw === undefined || raw === '') return [];
				return [String(raw)];
			}
			return raw === null || raw === undefined || raw === '' ? '' : String(raw);
		case 'json': {
			const value =
				raw === null || raw === undefined || raw === ''
					? applyDefaults && field.defaultValue !== undefined
						? fmt.resolveDefault(field.defaultValue)
						: ''
					: raw;
			return jsonDraftValue(value);
		}
		default:
			if (raw === null || raw === undefined || raw === '') {
				return applyDefaults && field.defaultValue !== undefined
					? fmt.resolveDefault(field.defaultValue)
					: '';
			}
			return String(raw);
	}
}

function formatArrayRow(
	field: { fields?: (CollectionField | FormFieldMeta)[] },
	row: unknown,
	mode: 'create' | 'edit',
	fmt: DraftFmt,
	applyDefaults: boolean,
): Record<string, unknown> | null {
	if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
	const source = row as Record<string, unknown>;
	const out: Record<string, unknown> = { _key: (source._key as string) ?? rowKey() };
	for (const nested of field.fields ?? []) {
		out[nested.name] = formatDraftValue(nested, source[nested.name], mode, fmt, applyDefaults);
	}
	return out;
}

function formatBlockRow(
	field: { blocks?: Array<{ slug: string; fields: (CollectionField | FormFieldMeta)[]; disableBlockName?: boolean; label?: string }> },
	row: unknown,
	mode: 'create' | 'edit',
	fmt: DraftFmt,
	applyDefaults: boolean,
): Record<string, unknown> | null {
	if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
	const source = row as Record<string, unknown>;
	const out: Record<string, unknown> = { _key: (source._key as string) ?? rowKey() };
	const blockType = source.blockType;
	const block = (field.blocks ?? []).find((b) => b.slug === String(blockType ?? ''));
	for (const nested of block?.fields ?? []) {
		out[nested.name] = formatDraftValue(nested, source[nested.name], mode, fmt, applyDefaults);
	}
	out[blockType === undefined || blockType === null ? '' : 'blockType'] =
		blockType === undefined || blockType === null ? '' : String(blockType);
	if (!block?.disableBlockName) {
		out.blockName = source.blockName === undefined ? '' : String(source.blockName);
	}
	return out;
}

/** Serializa el valor draft hacia el body de API (espejo de `castField` server). */
export function serializeDraftValue(field: CollectionField | FormFieldMeta, raw: unknown): unknown {
	switch (field.type) {
		case 'array': {
			const arrayField = field as { fields?: (CollectionField | FormFieldMeta)[] };
			if (!Array.isArray(raw)) return [];
			return raw
				.map((row) => serializeArrayRow(arrayField, row))
				.filter((row) => row !== null);
		}
		case 'group': {
			const groupField = field as { fields?: (CollectionField | FormFieldMeta)[] };
			if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
			const source = raw as Record<string, unknown>;
			const out: Record<string, unknown> = {};
			for (const nested of groupField.fields ?? []) {
				if (nested.name === '_key') continue;
				if (source[nested.name] === undefined) continue;
				out[nested.name] = serializeDraftValue(nested, source[nested.name]);
			}
			return out;
		}
		case 'blocks': {
			const blocksField = field as { blocks?: Array<{ slug: string; fields: (CollectionField | FormFieldMeta)[]; disableBlockName?: boolean; label?: string }> };
			if (!Array.isArray(raw)) return [];
			return raw
				.map((row) => serializeBlockRow(blocksField, row))
				.filter((row) => row !== null);
		}
		case 'checkbox':
			return Boolean(raw);
		case 'number':
			return raw === '' || raw === null || raw === undefined ? null : Number(raw);
		case 'date': {
			if (raw === '' || raw === null || raw === undefined) return null;
			const date = new Date(String(raw));
			return Number.isNaN(date.getTime()) ? null : date.toISOString();
		}
		case 'relationship':
			if (field.hasMany === true) {
				return String(raw ?? '')
					.split(',')
					.map((s) => s.trim())
					.filter((s) => s.length > 0);
			}
			return raw === '' || raw === null || raw === undefined ? null : String(raw);
		case 'select':
			if (field.hasMany === true) {
				return Array.isArray(raw)
					? raw.map((v) => String(v)).filter((s) => s.length > 0)
					: [];
			}
			return raw === '' || raw === null || raw === undefined ? null : String(raw);
		case 'json': {
			const text = String(raw ?? '').trim();
			if (text === '') return null;
			try {
				return JSON.parse(text);
			} catch {
				return text;
			}
		}
		default:
			return String(raw ?? '');
	}
}

function serializeArrayRow(
	field: { fields?: (CollectionField | FormFieldMeta)[] },
	row: unknown,
): Record<string, unknown> | null {
	if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
	const source = row as Record<string, unknown>;
	const out: Record<string, unknown> = {};
	for (const nested of field.fields ?? []) {
		if (nested.name === '_key') continue;
		if (source[nested.name] === undefined) continue;
		out[nested.name] = serializeDraftValue(nested, source[nested.name]);
	}
	return out;
}

function serializeBlockRow(
	field: { blocks?: Array<{ slug: string; fields: (CollectionField | FormFieldMeta)[]; disableBlockName?: boolean; label?: string }> },
	row: unknown,
): Record<string, unknown> | null {
	if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
	const source = row as Record<string, unknown>;
	const out: Record<string, unknown> = {};
	const blockType = String(source.blockType ?? '');
	const block = (field.blocks ?? []).find((b) => b.slug === blockType);
	if (blockType !== '') out.blockType = blockType;
	if (!block?.disableBlockName && source.blockName !== undefined && String(source.blockName) !== '') {
		out.blockName = String(source.blockName);
	}
	if (block) {
		for (const nested of block.fields) {
			if (nested.name === '_key' || nested.name === 'blockType' || nested.name === 'blockName') continue;
			if (source[nested.name] === undefined) continue;
			out[nested.name] = serializeDraftValue(nested, source[nested.name]);
		}
	} else {
		for (const [key, value] of Object.entries(source)) {
			if (key === '_key' || key === 'blockType' || key === 'blockName') continue;
			out[key] = value;
		}
	}
	return out;
}

/** Evalúa `admin.condition` con `data`/`siblingData` (R4); `true` si no hay condición. */
export function evalFieldCondition(
	field: { condition?: SerializedFieldFunction | null },
	root: Record<string, unknown>,
	sibling: Record<string, unknown>,
	operation: 'create' | 'update',
	path: string,
): boolean {
	if (!field.condition) return true;
	const fn = rehydrateFieldFunction<
		(data: Record<string, unknown>, siblingData: Record<string, unknown>, options?: unknown) => boolean
	>(field.condition);
	if (!fn) return true;
	try {
		return Boolean(fn(root, sibling, { operation, path, user: null }));
	} catch {
		return true;
	}
}

export interface CollectErrorsArgs {
	mode: 'create' | 'edit';
	id?: unknown;
	root: Record<string, unknown>;
	event?: 'onChange' | 'submit';
}

/** Valida un campo (default de tipo + custom serializada) con `ctx` por path. */
export function validateFieldMeta(
	field: CollectionField | FormFieldMeta,
	value: unknown,
	path: string,
	args: CollectErrorsArgs,
	sibling: Record<string, unknown>,
): string | undefined {
	const ctx: ValidateContext = {
		data: args.root,
		siblingData: sibling,
		operation: args.mode === 'create' ? 'create' : 'update',
		path,
		id: (args.id === null || args.id === undefined ? undefined : args.id) as string | number,
		event: args.event,
	};
	if (field.validate) {
		const fn = rehydrateFieldFunction<(
			value: unknown,
			ctx: ValidateContext,
		) => true | string>(field.validate);
		if (fn) {
			try {
				const result = fn(value, ctx);
				return result === true ? undefined : typeof result === 'string' ? result : undefined;
			} catch {
				return undefined;
			}
		}
	}
	const result = defaultValidateType(field as CollectionField, value);
	return result === true ? undefined : result;
}

/**
 * Recorre el árbol de campos (arrays recursivamente) validando por path
 * (`gallery`, `gallery.0.url`). Devuelve `Record<path, mensaje>`.
 */
export function collectErrors(
	fields: readonly FormFieldMeta[],
	data: Record<string, unknown>,
	args: CollectErrorsArgs,
): Record<string, string> {
	const errors: Record<string, string> = {};
	walkFields(fields, data, '', args, errors);
	return errors;
}

function walkFields(
	fields: readonly FormFieldMeta[],
	holder: Record<string, unknown>,
	parentPath: string,
	args: CollectErrorsArgs,
	out: Record<string, string>,
): void {
	for (const field of fields) {
		const path = parentPath ? `${parentPath}.${field.name}` : field.name;
		if (
			!evalFieldCondition(field, args.root, holder, args.mode === 'create' ? 'create' : 'update', path)
		) {
			continue;
		}
		const value = holder[field.name];
		const err = validateFieldMeta(field, value, path, args, holder);
		if (err) out[path] = err;
		if (field.type === 'array' && Array.isArray(value)) {
			value.forEach((row, index) => {
				if (!row || typeof row !== 'object' || Array.isArray(row)) return;
				walkFields(field.fields ?? [], row as Record<string, unknown>, `${path}.${index}`, args, out);
			});
		}
		if (field.type === 'group' && value && typeof value === 'object' && !Array.isArray(value)) {
			walkFields(field.fields ?? [], value as Record<string, unknown>, path, args, out);
		}
		if (field.type === 'blocks' && Array.isArray(value) && !out[path]) {
			if (field.filterOptions) {
				const fn = rehydrateFieldFunction<
					(args: { siblingData: Record<string, unknown> }) => string[] | true
				>(field.filterOptions);
				if (fn) {
					try {
						const allowed = fn({ siblingData: holder });
						if (allowed !== true && Array.isArray(allowed)) {
							const bad = value.some(
								(item) =>
									item &&
									typeof item === 'object' &&
									!Array.isArray(item) &&
									!allowed.includes(String((item as Record<string, unknown>).blockType ?? '')),
							);
							if (bad) out[path] = `El campo ${field.label ?? field.name} contiene un bloque no permitido según filterOptions`;
						}
					} catch {
						/* rehydration/ejecución fallan => se permite */
					}
				}
			}
			if (!out[path]) {
				value.forEach((item, index) => {
					if (!item || typeof item !== 'object' || Array.isArray(item)) return;
					const block = (field.blocks ?? []).find((b) => b.slug === String((item as Record<string, unknown>).blockType ?? ''));
					if (!block) return;
					walkFields(block.fields, item as Record<string, unknown>, `${path}.${index}`, args, out);
				});
			}
		}
	}
}