import type { FormFieldMeta } from '@flexicms/core/admin/form-meta';
import {
	formatDraftValue,
	validateFieldMeta,
	type DraftFmt,
} from '@flexicms/core/admin/field-form';
import { getDocFormBridge } from './admin-docform-bridge';
import { normalizeRichTextFieldValue, readDraftPathValue } from './admin-form-context';

export interface FieldAiSnapshotData {
	value: unknown;
	siblingData: Record<string, unknown>;
	document: Record<string, unknown>;
	revision: string;
}

export type ApplyFieldAiValueResult =
	| { applied: true }
	| { conflict: true }
	| { applied: false; error: string };

const SIMPLE_FMT: DraftFmt = {
	stringify: (value) => (value === null || value === undefined ? '' : String(value)),
	resolveDefault: (value) => (value === null || value === undefined ? '' : String(value)),
};

function canonicalRevisionValue(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(canonicalRevisionValue);
	if (value && typeof value === 'object') {
		const record = value as Record<string, unknown>;
		const out: Record<string, unknown> = {};
		for (const key of Object.keys(record).sort()) {
			const entry = record[key];
			if (entry === undefined) continue;
			out[key] = canonicalRevisionValue(entry);
		}
		return out;
	}
	return value;
}

/** Revisión estable del valor de un campo (FNV-1a de su JSON canónico). */
export function fieldAiRevision(value: unknown): string {
	let text: string;
	try {
		text = JSON.stringify(canonicalRevisionValue(value ?? null));
	} catch {
		text = String(value);
	}
	let hash = 0x811c9dc5;
	for (let i = 0; i < text.length; i += 1) {
		hash ^= text.charCodeAt(i);
		hash = Math.imul(hash, 0x01000193) >>> 0;
	}
	return `fi-${hash.toString(16).padStart(8, '0')}`;
}

function parentPath(path: string): string {
	const parts = path.split('.');
	parts.pop();
	return parts.join('.');
}

function draftDocumentForLocale(locale?: string): Record<string, unknown> {
	const bridge = getDocFormBridge();
	if (!bridge) return {};
	const view = bridge.getDraftView?.(locale);
	if (view && typeof view === 'object' && !Array.isArray(view)) return view;
	return {};
}

/** R7.5: snapshot { value, siblingData, document, revision } del campo abierto. */
export function getFieldAiSnapshot(
	path: string,
	locale?: string,
): FieldAiSnapshotData | null {
	if (typeof path !== 'string' || path.trim() === '') return null;
	const bridge = getDocFormBridge();
	if (!bridge) return null;
	if (bridge.validatePath && !bridge.validatePath(path)) return null;
	const value = bridge.getFieldValue?.(path, locale);
	const document = draftDocumentForLocale(locale);
	const parent = parentPath(path);
	const candidate = parent ? readDraftPathValue(document, parent) : document;
	const siblingData =
		candidate && typeof candidate === 'object' && !Array.isArray(candidate)
			? (candidate as Record<string, unknown>)
			: document;
	return {
		value,
		siblingData,
		document,
		revision: fieldAiRevision(value),
	};
}

function metaForPath(path: string): FormFieldMeta | undefined {
	const bridge = getDocFormBridge();
	if (!bridge) return undefined;
	const meta = bridge.getFieldMeta?.(path);
	if (meta) return meta;
	// Fallback mínimo para mocks con `getFields`.
	return undefined;
}

function normalizeValueForApply(
	meta: FormFieldMeta | undefined,
	path: string,
	value: unknown,
	locale: string | undefined,
	mode: 'create' | 'edit',
	document: Record<string, unknown>,
	siblingData: Record<string, unknown>,
): { ok: true; value: unknown } | { ok: false; error: string } {
	const bridge = getDocFormBridge();
	if (meta?.type === 'richText') {
		try {
			const next = bridge?.normalizeRichTextFieldValue
				? bridge.normalizeRichTextFieldValue(path, value, locale)
				: normalizeRichTextFieldValue(meta, value, mode, SIMPLE_FMT);
			return { ok: true, value: next };
		} catch (error) {
			return {
				ok: false,
				error: error instanceof Error ? error.message : 'Invalid richText value.',
			};
		}
	}
	let next = value;
	if (meta) {
		try {
			next = formatDraftValue(meta, value, mode, SIMPLE_FMT, false);
		} catch {
			next = value;
		}
		const error = validateFieldMeta(
			meta,
			next,
			path,
			{
				mode,
				id: bridge?.document?.id,
				root: document,
				event: 'onChange',
			},
			siblingData,
		);
		if (error) return { ok: false, error };
		return { ok: true, value: next };
	}
	return { ok: true, value: next };
}

/** R7.5: aplica un valor propuesto al draft con control de revisión. */
export function applyFieldAiValue(
	path: string,
	value: unknown,
	expectedRevision: string,
	locale?: string,
): ApplyFieldAiValueResult {
	if (typeof path !== 'string' || path.trim() === '') {
		return { applied: false, error: 'Invalid field path.' };
	}
	const bridge = getDocFormBridge();
	if (!bridge) {
		return { applied: false, error: 'No document form is currently open.' };
	}
	try {
		if (bridge.validatePath && !bridge.validatePath(path)) {
			return { applied: false, error: `Unknown form field path "${path}".` };
		}
		if (locale !== undefined) {
			if (!bridge.updateDraftPathForLocale) {
				return { applied: false, error: 'Localized form edits are not supported by the open form.' };
			}
			const locales = bridge.getAvailableLocales?.();
			if (Array.isArray(locales) && locales.length > 0 && !locales.includes(locale)) {
				return {
					applied: false,
					error: `Unknown locale "${locale}". Available locales: ${locales.join(', ')}.`,
				};
			}
		}
		const current = bridge.getFieldValue?.(path, locale);
		if (expectedRevision && fieldAiRevision(current) !== expectedRevision) {
			return { conflict: true };
		}
		const meta = metaForPath(path);
		const mode = bridge.mode ?? 'edit';
		const document = draftDocumentForLocale(locale);
		const parent = parentPath(path);
		const candidate = parent ? readDraftPathValue(document, parent) : document;
		const siblingData =
			candidate && typeof candidate === 'object' && !Array.isArray(candidate)
				? (candidate as Record<string, unknown>)
				: document;
		const normalized = normalizeValueForApply(
			meta,
			path,
			value,
			locale,
			mode,
			document,
			siblingData,
		);
		if (!normalized.ok) return { applied: false, error: normalized.error };
		bridge.beginAiWrites?.();
		try {
			const result =
				locale !== undefined
					? bridge.updateDraftPathForLocale?.(path, normalized.value, locale)
					: bridge.updateDraftPath(path, normalized.value);
			if (result === false) {
				return { applied: false, error: `Unknown form field path "${path}".` };
			}
			return { applied: true };
		} catch (error) {
			return {
				applied: false,
				error: error instanceof Error ? error.message : 'Could not apply the field value.',
			};
		} finally {
			bridge.endAiWrites?.();
		}
	} catch (error) {
		return {
			applied: false,
			error: error instanceof Error ? error.message : 'Could not apply the field value.',
		};
	}
}
