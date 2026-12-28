import type { RichTextOperation } from './admin-richtext-operations';
import type { FormFieldMeta } from '@flexicms/core/admin/form-meta';
import {
	AI_RICHTEXT_LIMITS,
	isRichTextDoc,
	type RichTextDoc,
} from '@flexicms/richtext/server';
import { applyFormFieldChanges, getDocFormBridge } from './admin-docform-bridge';
import { normalizeRichTextFieldValue, richTextBlockValidationOptions } from './admin-form-context';
import {
	getRichTextFieldBridge,
	richTextRevision,
	type RichTextProposalResult,
} from './admin-richtext-bridge';
import { prepareRichTextOperations } from './admin-richtext-operations';

export interface RichTextProposeToolInput {
	path: string;
	locale?: string;
	summary: string;
	baseRevision?: string;
	operations: RichTextOperation[];
}

export type RichTextProposeToolResult = RichTextProposalResult;

function safeToolError(message: string): Error {
	const error = new Error(message);
	(error as Error & { safe?: boolean }).safe = true;
	return error;
}

function resolveFieldMeta(
	getFieldMeta: ((path: string) => FormFieldMeta | undefined) | undefined,
	path: string,
	validatePath: ((path: string) => boolean) | undefined,
): FormFieldMeta | undefined {
	const meta = getFieldMeta?.(path);
	if (meta) {
		if (meta.type !== 'richText') {
			throw safeToolError(`Field "${path}" is not a richText field.`);
		}
		return meta;
	}
	if (validatePath && !validatePath(path)) {
		throw safeToolError(`Unknown form field path "${path}".`);
	}
	return undefined;
}

function normalizedLocale(
	meta: FormFieldMeta | undefined,
	input: RichTextProposeToolInput,
	docBridge: NonNullable<ReturnType<typeof getDocFormBridge>>,
): string | undefined {
	const requested = typeof input.locale === 'string' ? input.locale.trim() : undefined;
	const localized = meta?.localized === true;
	if (requested !== undefined && meta && !localized) {
		throw safeToolError(`Field "${input.path}" is not localized; omit locale.`);
	}
	if (requested !== undefined) {
		const locales = docBridge.getAvailableLocales?.();
		if (Array.isArray(locales) && locales.length > 0 && !locales.includes(requested)) {
			throw safeToolError(
				`Unknown locale "${requested}". Available locales: ${locales.join(', ')}.`,
			);
		}
	}
	if (localized) {
		return requested ?? docBridge.getLocale?.();
	}
	return undefined;
}

function valueToDoc(
	meta: FormFieldMeta | undefined,
	raw: unknown,
	mode: 'create' | 'edit',
): RichTextDoc | null {
	if (raw === null || raw === undefined) return null;
	if (isRichTextDoc(raw)) {
		const valid = meta
			? normalizeRichTextFieldValue(meta, raw, mode)
			: raw;
		return valid;
	}
	if (meta) return normalizeRichTextFieldValue(meta, raw, mode);
	if (typeof raw === 'string') return normalizeRichTextFieldValue(
		{
			name: '',
			type: 'richText',
			label: '',
			required: false,
			allowedCreate: true,
			allowedUpdate: true,
			allowedRead: true,
		},
		raw,
		mode,
	);
	throw safeToolError('The current richText draft value is not a valid document.');
}

/**
 * Ejecuta la client tool `admin_richtext_propose` (rich-text-editing R3):
 * crea una propuesta revisable en el puente del editor montado y espera la
 * decisión del usuario; sin editor montado aplica al draft con normalización.
 */
export async function runRichTextProposeTool(
	input: RichTextProposeToolInput,
	options: { signal?: AbortSignal } = {},
): Promise<RichTextProposeToolResult> {
	if (!input || typeof input !== 'object') {
		throw safeToolError('Invalid richText proposal input.');
	}
	const path = typeof input.path === 'string' ? input.path.trim() : '';
	if (!path) throw safeToolError('Field path is required.');
	const summary =
		typeof input.summary === 'string' ? input.summary.trim() : '';
	if (!summary) throw safeToolError('Proposal summary is required.');
	if (summary.length > AI_RICHTEXT_LIMITS.maxProposalSummaryChars) {
		throw safeToolError(
			`Proposal summary cannot exceed ${AI_RICHTEXT_LIMITS.maxProposalSummaryChars} characters.`,
		);
	}
	if (!Array.isArray(input.operations) || input.operations.length === 0) {
		throw safeToolError('operations must contain at least one operation.');
	}
	if (input.operations.length > AI_RICHTEXT_LIMITS.maxOperations) {
		throw safeToolError(`operations cannot exceed ${AI_RICHTEXT_LIMITS.maxOperations} items.`);
	}
	const docBridge = getDocFormBridge();
	if (!docBridge) {
		throw safeToolError('No document form is currently open.');
	}
	const meta = resolveFieldMeta(docBridge.getFieldMeta, path, docBridge.validatePath);
	const locale = normalizedLocale(meta, input, docBridge);
	const mode = docBridge.mode ?? 'edit';
	const baseRevision =
		typeof input.baseRevision === 'string' && input.baseRevision.trim() !== ''
			? input.baseRevision.trim()
			: undefined;

	const richBridge = getRichTextFieldBridge(path, locale);
	if (richBridge) {
		const snapshot = richBridge.getSnapshot();
		if (!snapshot) {
			throw safeToolError(`No mounted richText editor snapshot for field "${path}".`);
		}
		if (baseRevision && baseRevision !== snapshot.revision) {
			return {
				status: 'stale',
				appliedOperations: 0,
				summary,
				revision: snapshot.revision,
				message: 'The content changed; request a new proposal.',
			};
		}
		const proposed = richBridge.propose({
			summary,
			...(baseRevision !== undefined ? { baseRevision } : {}),
			operations: input.operations,
		});
		if (!proposed.ok) {
			if (proposed.stale) {
				return {
					status: 'stale',
					appliedOperations: 0,
					summary,
					revision: proposed.revision,
					message: 'The content changed; request a new proposal.',
				};
			}
			throw safeToolError(proposed.error);
		}
		const outcome = await richBridge.waitForDecision(proposed.proposal.id, options.signal);
		return {
			...outcome,
			summary: outcome.summary || summary,
		};
	}

	// R2.4: sin editor montado (campo condicional/oculto u otro locale) se
	// valida y aplica al draft del locale indicado con el normalizador común.
	const rawCurrent = docBridge.getFieldValue?.(path, locale);
	const currentDoc = valueToDoc(meta, rawCurrent, mode);
	const currentRevision = richTextRevision(currentDoc);
	if (baseRevision && baseRevision !== currentRevision) {
		return {
			status: 'stale',
			appliedOperations: 0,
			summary,
			revision: currentRevision,
			message: 'The content changed; request a new proposal.',
		};
	}
	const syntheticMeta: FormFieldMeta = meta ?? {
		name: path,
		type: 'richText',
		label: '',
		required: false,
		allowedCreate: true,
		allowedUpdate: true,
		allowedRead: true,
	};
	const validationOptions = richTextBlockValidationOptions(syntheticMeta, mode);
	const prepared = prepareRichTextOperations(currentDoc, input.operations, validationOptions);
	if (!prepared.ok) {
		throw safeToolError(prepared.error);
	}
	const nextDoc = normalizeRichTextFieldValue(syntheticMeta, prepared.doc, mode);
	const activeLocale = docBridge.getLocale?.();
	const change =
		locale !== undefined && locale !== activeLocale
			? { path, value: nextDoc, locale }
			: { path, value: nextDoc };
	try {
		applyFormFieldChanges([change]);
	} catch (error) {
		if (error instanceof Error) throw safeToolError(error.message);
		throw safeToolError('Could not apply the richText proposal to the draft.');
	}
	const after = docBridge.getFieldValue?.(path, locale);
	const revision = richTextRevision(isRichTextDoc(after) ? after : nextDoc);
	return {
		status: 'accepted',
		appliedOperations: prepared.operations.length,
		summary,
		revision,
		message: 'Applied to the draft (no mounted richText editor).',
	};
}

export function isRichTextProposeSafeError(error: unknown): error is Error {
	return (
		error instanceof Error &&
		(error as Error & { safe?: boolean }).safe === true
	);
}
