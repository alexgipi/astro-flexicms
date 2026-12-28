import {
	AI_DEFAULTS,
	type AiChatContext,
	type AiFieldContext,
} from '@flexicms/ai';
import type { FormFieldMeta } from '@flexicms/core/admin/form-meta';
import { normalizeRichTextFieldValue } from './admin-form-context';
import { hasMountedRichTextEditor } from './admin-richtext-bridge';

/**
 * Puerto del `updateDraftPath` de DocForm hacia la isla AdminChat (R4.10/R10.3).
 * Las islas Svelte no comparten contexto: DocForm registra su función al montar
 * y la libera al desmontar; sin puente activo la tool devuelve error seguro.
 */
export interface DocFormBridge {
	updateDraftPath: (path: string, value: unknown) => boolean | void;
	/** Valida un path contra los campos y el draft actuales del formulario. */
	validatePath?: (path: string) => boolean;
	/** Snapshot/restore del draft para aplicar un lote de cambios atómicamente. */
	snapshot?: () => unknown;
	restore?: (snapshot: unknown) => void;
	document?: { collection?: string; global?: string; id?: string };
	/** Modo del formulario abierto. */
	mode?: 'create' | 'edit';
	/** `true` cuando el draft local difiere de lo persistido. */
	isDirty?: () => boolean;
	/** URL de preview/Live Preview ya resuelta por el Admin, si existe. */
	getPreviewUrl?: () => string | undefined;
	/** Locale de contenido activo en el formulario (para tools localized). */
	getLocale?: () => string | undefined;
	/** Persiste el borrador pendiente antes de una operación externa (chat). */
	flushDraft?: () => Promise<void> | void;
	/** Esquema compacto de campos editables del formulario (R13.1). */
	getFields?: () => AiFieldContext[];
	/** Meta del campo en un path (para validar/normalizar richText y bloques). */
	getFieldMeta?: (path: string) => FormFieldMeta | undefined;
	/** Normaliza un valor richText con la config real del campo (opcional). */
	normalizeRichTextFieldValue?: (
		path: string,
		value: unknown,
		locale?: string,
	) => unknown;
	/** Valor actual del draft en un path (R13.1); con `locale`, el draft de ese locale. */
	getFieldValue?: (path: string, locale?: string) => unknown;
	/** Valores por locale del draft actual de un path localized. */
	getFieldValuesByLocale?: (path: string) => Record<string, unknown> | undefined;
	/** Vista del draft completo para un locale (activo por defecto); field-ai R7.5. */
	getDraftView?: (locale?: string) => Record<string, unknown> | undefined;
	/** Locales de contenido disponibles en el Admin (localeContext). */
	getAvailableLocales?: () => string[];
	/** Locale por defecto de contenido (localeContext). */
	getDefaultLocale?: () => string | undefined;
	/** Escribe un path localized en el borrador local de un locale concreto. */
	updateDraftPathForLocale?: (path: string, value: unknown, locale: string) => boolean | void;
	/** Último campo editable enfocado dentro del formulario (R13.1). */
	getActiveField?: () => string | undefined;
	/** Revisión global de ediciones del usuario en el draft (R13.1/R14.2). */
	getRevision?: () => number;
	/** Revisión de usuario de un path concreto del draft (R13.1/R14.2). */
	getFieldRevision?: (path: string) => number;
	/**
	 * Marca el inicio/fin de una escritura aplicada por la IA para que no
	 * cuente como edición de usuario en las revisiones (R13.1).
	 */
	beginAiWrites?: () => void;
	endAiWrites?: () => void;
	/** Recarga las opciones de relationship/join del formulario abierto (R4.3/R4.4). */
	refreshForm?: () => void | Promise<void>;
	/** Recarga los datos del documento abierto sin recargar la página (R4.3). */
	refreshDocument?: () => void | Promise<void>;
	/** Colecciones destino referenciadas por campos relationship/upload/join del formulario. */
	getReferencedCollections?: () => string[];
}

type Listener = (active: boolean) => void;

let currentBridge: DocFormBridge | null = null;
const listeners = new Set<Listener>();

function notify(active: boolean): void {
	for (const listener of listeners) {
		try {
			listener(active);
		} catch {
			// un listener no debe romper el montaje del formulario
		}
	}
}

export function registerDocFormBridge(bridge: DocFormBridge): () => void {
	currentBridge = bridge;
	notify(true);
	return () => {
		if (currentBridge === bridge) {
			currentBridge = null;
			notify(false);
		}
	};
}

export function getDocFormBridge(): DocFormBridge | null {
	return currentBridge;
}

export function hasDocFormBridge(): boolean {
	return currentBridge !== null;
}

export interface ApplyFormFieldChangesOptions {
	/** Revisión de usuario capturada al iniciar el turno (R14.2). */
	sinceRevision?: number;
}

export interface ApplyFormFieldChangesResult {
	applied: number;
	/** Locales tocados por cambios con `locale` (para confirmar al usuario). */
	locales?: string[];
	/** `true` si el usuario editó algún path objetivo durante el turno. */
	conflict?: true;
	/** Paths en conflicto (solo nombres, nunca valores). */
	paths?: string[];
}

export interface ApplyFormFieldChange {
	path: string;
	value: unknown;
	/** Locale de contenido destino para campos localized; omitido = locale activo. */
	locale?: string;
}

/**
 * Aplica `changes` sobre el formulario montado de forma atómica (R4.10):
 * valida todos los paths antes de mutar y delega cada escritura en el
 * `updateDraftPath` real de DocForm (sin duplicar la lógica de paths). Si se
 * pasa `sinceRevision` y el usuario editó algún path objetivo después de esa
 * revisión, rechaza el lote completo con `{ applied: 0, conflict: true, paths }`
 * sin tocar el draft (R14.2).
 */
export function applyFormFieldChanges(
	changes: Array<ApplyFormFieldChange>,
	options?: ApplyFormFieldChangesOptions,
): ApplyFormFieldChangesResult {
	const bridge = currentBridge;
	if (!bridge) {
		throw new Error('No document form is currently open.');
	}
	if (!Array.isArray(changes) || changes.length === 0) {
		throw new Error('changes must be a non-empty list.');
	}
	if (changes.length > AI_DEFAULTS.maxChanges) {
		throw new Error(`changes cannot exceed ${AI_DEFAULTS.maxChanges} items.`);
	}
	const normalized: ApplyFormFieldChange[] = [];
	const availableLocales = bridge.getAvailableLocales?.();
	const locales = new Set<string>();
	for (const change of changes) {
		if (!change || typeof change !== 'object' || Array.isArray(change)) {
			throw new Error('Invalid change entry.');
		}
		const { path } = change;
		let { value } = change;
		if (typeof path !== 'string' || path.trim() === '') {
			throw new Error('Invalid form field path.');
		}
		if (!Object.prototype.hasOwnProperty.call(change, 'value')) {
			throw new Error('Change value is required.');
		}
		let locale: string | undefined;
		if (change.locale !== undefined) {
			if (typeof change.locale !== 'string' || change.locale.trim() === '') {
				throw new Error('Invalid locale.');
			}
			locale = change.locale.trim();
			if (!bridge.updateDraftPathForLocale) {
				throw new Error('Localized form edits are not supported by the open form.');
			}
			if (
				Array.isArray(availableLocales) &&
				availableLocales.length > 0 &&
				!availableLocales.includes(locale)
			) {
				throw new Error(
					`Unknown locale "${locale}". Available locales: ${availableLocales.join(', ')}.`,
				);
			}
			locales.add(locale);
		}
		if (bridge.validatePath && !bridge.validatePath(path)) {
			throw new Error(`Unknown form field path "${path}".`);
		}
		const fieldMeta = bridge.getFieldMeta?.(path);
		const aiField = fieldMeta
			? undefined
			: bridge.getFields?.().find((field) => field.name === path);
		const isRichText = fieldMeta?.type === 'richText' || aiField?.type === 'richText';
		const effectiveLocale = locale ?? bridge.getLocale?.();
		// R1.4: con el editor richText montado no se escribe el draft a ciegas:
		// la IA debe proponer cambios revisables sobre el documento del editor.
		if (hasMountedRichTextEditor(path, effectiveLocale)) {
			throw new Error(
				`Field "${path}" is a richText field with a mounted editor; use admin_richtext_propose to propose changes for review instead of admin_set_form_fields.`,
			);
		}
		if (isRichText) {
			if (bridge.normalizeRichTextFieldValue) {
				value = bridge.normalizeRichTextFieldValue(path, value, locale);
			} else if (fieldMeta && fieldMeta.type === 'richText') {
				value = normalizeRichTextFieldValue(fieldMeta, value, bridge.mode ?? 'edit');
			} else {
				const synthetic: FormFieldMeta = {
					name: path,
					type: 'richText',
					label: '',
					required: false,
					allowedCreate: true,
					allowedUpdate: true,
					allowedRead: true,
				};
				value = normalizeRichTextFieldValue(synthetic, value, bridge.mode ?? 'edit');
			}
		}
		normalized.push({ path, value, ...(locale !== undefined ? { locale } : {}) });
	}
	// Si el puente no expone validación (p. ej. mocks mínimos), se exige al
	// menos una forma de path válida.
	if (!bridge.validatePath) {
		for (const change of normalized) {
			const segments = change.path.split('.');
			if (segments.some((segment) => segment === '')) {
				throw new Error(`Unknown form field path "${change.path}".`);
			}
		}
	}
	if (
		options?.sinceRevision !== undefined &&
		bridge &&
		typeof bridge.getFieldRevision === 'function'
	) {
		const conflicts: string[] = [];
		for (const change of normalized) {
			const revision = bridge.getFieldRevision(change.path);
			if (typeof revision === 'number' && revision > options.sinceRevision) {
				conflicts.push(change.path);
			}
		}
		if (conflicts.length > 0) {
			return { applied: 0, conflict: true, paths: [...new Set(conflicts)] };
		}
	}
	const snapshot = bridge.snapshot?.();
	bridge.beginAiWrites?.();
	try {
		for (const change of normalized) {
			const result =
				change.locale !== undefined
					? bridge.updateDraftPathForLocale?.(change.path, change.value, change.locale)
					: bridge.updateDraftPath(change.path, change.value);
			if (result === false) {
				throw new Error(`Unknown form field path "${change.path}".`);
			}
		}
	} catch (error) {
		if (bridge.restore) bridge.restore(snapshot);
		throw error;
	} finally {
		bridge.endAiWrites?.();
	}
	return {
		applied: normalized.length,
		...(locales.size > 0 ? { locales: [...locales] } : {}),
	};
}

export function subscribeDocFormBridge(listener: Listener): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/** Contexto de chat con los datos del formulario montado, si los hay. */
export function bridgeChatContext(): AiChatContext | undefined {
	const bridge = currentBridge;
	if (!bridge) return undefined;
	const locale = bridge.getLocale?.();
	const locales = bridge.getAvailableLocales?.();
	const defaultLocale = bridge.getDefaultLocale?.();
	return {
		formMounted: true,
		...(bridge.document?.collection ? { collection: bridge.document.collection } : {}),
		...(bridge.document?.global ? { global: bridge.document.global } : {}),
		...(bridge.document?.id ? { docId: bridge.document.id } : {}),
		...(locale ? { locale } : {}),
		...(locales && locales.length > 0 ? { locales } : {}),
		...(defaultLocale ? { defaultLocale } : {}),
		...(bridge.mode ? { mode: bridge.mode } : {}),
		...(bridge.isDirty?.() ? { dirty: true } : {}),
	};
}
