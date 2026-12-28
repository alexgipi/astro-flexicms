import {
	ADMIN_FIELD_AI_ENDPOINT,
	type FieldAiActionResult,
	type FieldAiScope,
	type FieldAiSnapshot,
} from '@flexicms/ai';
import { getDocFormBridge } from './admin-docform-bridge';
import { getFieldAiSnapshot } from './admin-field-ai-bridge';

export interface FieldAiTargetPayload {
	collection?: string;
	global?: string;
	docId?: string | number;
	locale?: string;
}

export interface RunFieldAiActionOptions {
	fieldPath: string;
	actionId: string;
	mode: FieldAiScope;
	target?: FieldAiTargetPayload;
	snapshot: FieldAiSnapshot;
	input?: Record<string, unknown>;
	endpoint?: string;
	signal?: AbortSignal;
	onDelta?: (text: string) => void;
	fetchImpl?: typeof fetch;
}

function safeError(message: string): Error {
	const error = new Error(message);
	(error as Error & { safe?: boolean }).safe = true;
	return error;
}

export function fieldAiTargetFromBridge(locale?: string): FieldAiTargetPayload {
	const bridge = getDocFormBridge();
	if (!bridge) return {};
	const doc = bridge.document ?? {};
	const resolvedLocale = locale ?? bridge.getLocale?.();
	return {
		...(doc.collection ? { collection: doc.collection } : {}),
		...(doc.global ? { global: doc.global } : {}),
		...(doc.id !== undefined ? { docId: doc.id } : {}),
		...(resolvedLocale ? { locale: resolvedLocale } : {}),
	};
}

/**
 * Construye el body de `/api/admin/ai/field` leyendo el draft actual del
 * formulario. Para richText acepta `outline/markdown/nodeRef/selectionText`
 * adicionales que vienen del puente del editor.
 */
export function buildFieldAiRequest(args: {
	fieldPath: string;
	actionId: string;
	mode: FieldAiScope;
	selectionText?: string;
	nodeRef?: string;
	outline?: unknown;
	markdown?: string;
	revision?: string;
	fieldValue?: unknown;
	target?: FieldAiTargetPayload;
	locale?: string;
	input?: Record<string, unknown>;
}): {
	target: FieldAiTargetPayload;
	fieldPath: string;
	actionId: string;
	mode: FieldAiScope;
	snapshot: FieldAiSnapshot;
	input?: Record<string, unknown>;
} | null {
	const bridge = getDocFormBridge();
	const snap = getFieldAiSnapshot(args.fieldPath, args.locale);
	if (!bridge || !snap) return null;
	const target = {
		...fieldAiTargetFromBridge(args.locale),
		...(args.target ?? {}),
	};
	const snapshot: FieldAiSnapshot = {
		revision: args.revision ?? snap.revision,
		fieldValue: args.fieldValue !== undefined ? args.fieldValue : snap.value,
		document: snap.document,
		siblingData: snap.siblingData,
		...(bridge.mode ? { formMode: bridge.mode } : {}),
		...(bridge.document?.id !== undefined ? { id: bridge.document.id } : {}),
		...(args.selectionText !== undefined ? { selectionText: args.selectionText } : {}),
		...(args.nodeRef !== undefined ? { nodeRef: args.nodeRef } : {}),
		...(args.outline !== undefined ? { outline: args.outline } : {}),
		...(args.markdown !== undefined ? { markdown: args.markdown } : {}),
	};
	return {
		target,
		fieldPath: args.fieldPath,
		actionId: args.actionId,
		mode: args.mode,
		snapshot,
		...(args.input ? { input: args.input } : {}),
	};
}

async function readSseResult(
	response: Response,
	onDelta?: (text: string) => void,
): Promise<FieldAiActionResult> {
	const reader = response.body?.getReader();
	if (!reader) throw safeError('Empty response from the field AI endpoint.');
	const decoder = new TextDecoder();
	let buffer = '';
	let result: FieldAiActionResult | undefined;
	let errorMessage: string | undefined;
	const handleEvent = (raw: string) => {
		const line = raw
			.split(/\r?\n/)
			.map((entry) => entry.trim())
			.find((entry) => entry.startsWith('data:'));
		if (!line) return;
		const payload = line.slice('data:'.length).trim();
		if (!payload) return;
		let event: any;
		try {
			event = JSON.parse(payload);
		} catch {
			return;
		}
		if (event?.type === 'delta' && typeof event.text === 'string') {
			onDelta?.(event.text);
		} else if (event?.type === 'result' && event.result) {
			result = event.result as FieldAiActionResult;
		} else if (event?.type === 'error') {
			errorMessage = typeof event.message === 'string' ? event.message : 'Field AI action failed.';
		}
	};
	while (true) {
		const { done, value } = await reader.read();
		if (done) break;
		buffer += decoder.decode(value, { stream: true });
		let separator = buffer.indexOf('\n\n');
		while (separator !== -1) {
			const block = buffer.slice(0, separator);
			buffer = buffer.slice(separator + 2);
			handleEvent(block);
			separator = buffer.indexOf('\n\n');
		}
	}
	buffer += decoder.decode();
	if (buffer.trim() !== '') handleEvent(buffer);
	if (result) return result;
	throw safeError(errorMessage ?? 'The field AI action returned no result.');
}

/**
 * Ejecuta una acción de campo contra `/api/admin/ai/field` (streaming SSE o
 * JSON para acciones `run`) con AbortSignal. Devuelve el resultado normalizado.
 */
export async function runFieldAiAction(
	options: RunFieldAiActionOptions,
): Promise<FieldAiActionResult> {
	const fetcher = options.fetchImpl ?? fetch;
	const endpoint = options.endpoint ?? ADMIN_FIELD_AI_ENDPOINT;
	const body = {
		target: options.target ?? {},
		fieldPath: options.fieldPath,
		actionId: options.actionId,
		mode: options.mode,
		snapshot: options.snapshot,
		...(options.input ? { input: options.input } : {}),
	};
	let response: Response;
	try {
		response = await fetcher(endpoint, {
			method: 'POST',
			credentials: 'same-origin',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(body),
			...(options.signal ? { signal: options.signal } : {}),
		});
	} catch (error) {
		if (options.signal?.aborted) {
			const aborted = safeError('Cancelled.');
			aborted.name = 'AbortError';
			throw aborted;
		}
		throw safeError(
			error instanceof Error && error.name === 'AbortError'
				? 'Cancelled.'
				: 'Could not reach the field AI endpoint.',
		);
	}
	if (!response.ok) {
		let message = `Field AI request failed (HTTP ${response.status}).`;
		try {
			const data = (await response.json()) as { error?: unknown };
			if (typeof data?.error === 'string' && data.error.trim() !== '') {
				message = data.error;
			}
		} catch {
			// cuerpo no JSON
		}
		throw safeError(message);
	}
	const contentType = response.headers.get('content-type') ?? '';
	if (contentType.includes('text/event-stream')) {
		return readSseResult(response, options.onDelta);
	}
	let data: any;
	try {
		data = await response.json();
	} catch {
		throw safeError('Invalid response from the field AI endpoint.');
	}
	if (data?.error) throw safeError(String(data.error));
	if (!data?.result) throw safeError('The field AI action returned no result.');
	return data.result as FieldAiActionResult;
}
