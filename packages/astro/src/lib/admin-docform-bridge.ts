import {
	AI_DEFAULTS,
	type AiChatContext,
	type AiFieldContext,
} from '@flexicms/ai';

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
	/** Valor actual del draft en un path (R13.1). */
	getFieldValue?: (path: string) => unknown;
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
	/** `true` si el usuario editó algún path objetivo durante el turno. */
	conflict?: true;
	/** Paths en conflicto (solo nombres, nunca valores). */
	paths?: string[];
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
	changes: Array<{ path: string; value: unknown }>,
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
	const normalized: Array<{ path: string; value: unknown }> = [];
	for (const change of changes) {
		if (!change || typeof change !== 'object' || Array.isArray(change)) {
			throw new Error('Invalid change entry.');
		}
		const { path, value } = change;
		if (typeof path !== 'string' || path.trim() === '') {
			throw new Error('Invalid form field path.');
		}
		if (!Object.prototype.hasOwnProperty.call(change, 'value')) {
			throw new Error('Change value is required.');
		}
		if (bridge.validatePath && !bridge.validatePath(path)) {
			throw new Error(`Unknown form field path "${path}".`);
		}
		normalized.push({ path, value });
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
			const result = bridge.updateDraftPath(change.path, change.value);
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
	return { applied: normalized.length };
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
	return {
		formMounted: true,
		...(bridge.document?.collection ? { collection: bridge.document.collection } : {}),
		...(bridge.document?.global ? { global: bridge.document.global } : {}),
		...(bridge.document?.id ? { docId: bridge.document.id } : {}),
		...(locale ? { locale } : {}),
		...(bridge.mode ? { mode: bridge.mode } : {}),
		...(bridge.isDirty?.() ? { dirty: true } : {}),
	};
}
