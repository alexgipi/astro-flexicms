import {
	createAgentUIStream,
	createUIMessageStreamResponse,
	type UIMessage,
} from 'ai';
import type { FlexiCmsRequest } from '@flexicms/core/flexi/types';
import { getCollection, getGlobal } from '@flexicms/core/flexi/config-helpers';
import { draftsEnabled } from '@flexicms/core/versions/status';
import type { FlexiCms } from '@flexicms/core/local-api';
import { createFlexiAgent, type CreateAgentOptions } from './agent';
import {
	buildAdminContextInstructions,
	sanitizeAdminChatContext,
	type AdminChatContext,
} from './admin-tools';
import { buildContentFlowInstructions } from '../flow-instructions';
import type { AssistantToolSet, FlexiToolRuntime, FlexiToolSource } from './tool';
import { CHANGED_DATA_PART_TYPE, type ChangedContentPayload } from '../changes';

export interface ChatRequestBody {
	id?: string;
	messages: UIMessage[];
	/** Contexto validado enviado por el host (p. ej. flags Admin). */
	context?: unknown;
}

export type CreateChatHandlerOptions = Omit<CreateAgentOptions, 'runtime'> & {
	/** Construye el runtime de las FlexiTools por petición. */
	createRuntime?: (request: FlexiCmsRequest) => FlexiToolRuntime;
	/** `source` por defecto para las FlexiTools (default `'admin-chat'`). */
	source?: FlexiToolSource;
	/**
	 * Instructions aditivas de flujo guiado (agent-flows R5). Default: se
	 * incluyen cuando el ToolSet compuesto contiene tools built-in `content_*`.
	 */
	contentFlowInstructions?: boolean;
	/** Tools adicionales resueltas por petición (p. ej. `admin_*` según contexto). */
	getTools?: (args: {
		request: FlexiCmsRequest;
		body: ChatRequestBody;
		runtime: FlexiToolRuntime;
		context?: AdminChatContext;
	}) => AssistantToolSet | undefined;
};

export type ChatHandler = (request: Request) => Promise<Response>;

const STREAM_ERROR_TEXT = 'The AI assistant could not complete the request.';
const STREAM_ERROR_SEPARATOR = '\n\n';
const MAX_ERROR_DETAIL_CHARS = 600;

interface ChangedTracker {
	markChanged: (target: { collection?: string; global?: string }) => void;
	payload: () => ChangedContentPayload;
}

function createChangedTracker(): ChangedTracker {
	const collections = new Set<string>();
	const globals = new Set<string>();
	return {
		markChanged: (target) => {
			if (target.collection) collections.add(target.collection);
			if (target.global) globals.add(target.global);
		},
		payload: () => ({
			collections: [...collections],
			globals: [...globals],
		}),
	};
}

/**
 * Inserta el custom data part `flexicms-changed` en el UI message stream antes
 * del `finish` (transient: no ensucia el historial). Solo si hubo escrituras
 * efectivas en esta respuesta.
 */
function injectChangedDataPart<T extends { type: string }>(
	stream: ReadableStream<T>,
	payload: () => ChangedContentPayload | null,
): ReadableStream<T> {
	let emitted = false;
	const emit = (controller: TransformStreamDefaultController<T>) => {
		if (emitted) return;
		const data = payload();
		if (!data || (data.collections.length === 0 && data.globals.length === 0)) return;
		emitted = true;
		controller.enqueue({
			type: CHANGED_DATA_PART_TYPE,
			data,
			transient: true,
		} as unknown as T);
	};
	return stream.pipeThrough(
		new TransformStream<T, T>({
			transform(chunk, controller) {
				if (chunk.type === 'finish' || chunk.type === 'abort') emit(controller);
				controller.enqueue(chunk);
			},
			flush(controller) {
				emit(controller);
			},
		}),
	);
}

function sanitizeErrorDetail(value: string): string {
	let text = value.replace(/\r?\n\s*at\s+.*/g, ' ');
	text = text.replace(/\r?\n|\r/g, ' ').trim();
	text = text
		.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]')
		.replace(/\b(?:sk|gsk|xai|pk|rk)-[A-Za-z0-9_-]{6,}\b/gi, '[redacted]')
		.replace(
			/\b(?:https?|postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|file):\/\/[^\s]+/gi,
			'[url]',
		)
		.replace(/\b(api[_-]?key|secret|password|token)\s*[:=]\s*[^\s,;]+/gi, '$1=[redacted]')
		.replace(/\b[A-Za-z]:\\[^\s]+/g, '[path]')
		.replace(/\b[A-Za-z0-9+/=_-]{32,}\b/g, '[redacted]');
	text = text.replace(/\s+/g, ' ').trim();
	if (text.length > MAX_ERROR_DETAIL_CHARS) {
		text = `${text.slice(0, MAX_ERROR_DETAIL_CHARS - 1)}…`;
	}
	return text;
}

/**
 * Extrae un detalle diagnóstico seguro del error (sin stack, rutas, URLs ni
 * claves): status HTTP, código del proveedor y mensaje saneado. El cliente lo
 * muestra plegado tras el mensaje genérico.
 */
export function formatStreamError(error: unknown, depth = 0): string {
	if (depth > 3) return STREAM_ERROR_TEXT;
	if (!error || typeof error !== 'object') {
		const safe = typeof error === 'string' ? sanitizeErrorDetail(error) : '';
		return safe && safe !== STREAM_ERROR_TEXT
			? `${STREAM_ERROR_TEXT}${STREAM_ERROR_SEPARATOR}${safe}`
			: STREAM_ERROR_TEXT;
	}
	const candidate = error as Error & {
		lastError?: unknown;
		statusCode?: unknown;
		status?: unknown;
		code?: unknown;
		responseBody?: unknown;
		safe?: unknown;
		data?: { error?: { message?: unknown; code?: unknown; type?: unknown } };
	};
	if (candidate.name === 'AiToolError' || candidate.safe === true) {
		const toolMessage = sanitizeErrorDetail(
			typeof candidate.message === 'string' ? candidate.message : '',
		);
		return toolMessage || 'Tool execution failed';
	}
	if (typeof candidate.name === 'string' && candidate.name.includes('ToolInput')) {
		return 'Invalid tool input.';
	}
	if (candidate.lastError !== undefined && candidate.lastError !== null) {
		return formatStreamError(candidate.lastError, depth + 1);
	}
	let status: number | undefined;
	if (typeof candidate.statusCode === 'number') status = candidate.statusCode;
	else if (typeof candidate.status === 'number') status = candidate.status;
	let code = typeof candidate.code === 'string' && candidate.code ? candidate.code : undefined;
	let message = typeof candidate.message === 'string' ? candidate.message : '';
	if (typeof candidate.responseBody === 'string' && candidate.responseBody.trim() !== '') {
		try {
			const parsed = JSON.parse(candidate.responseBody) as {
				error?: { message?: unknown; code?: unknown; type?: unknown };
				message?: unknown;
			};
			const providerMessage = parsed?.error?.message ?? parsed?.message;
			if (typeof providerMessage === 'string' && providerMessage.trim() !== '') {
				message = providerMessage;
			}
			const providerCode = parsed?.error?.code ?? parsed?.error?.type;
			if (!code && typeof providerCode === 'string' && providerCode) code = providerCode;
		} catch {
			// responseBody no JSON: se conserva el mensaje del error
		}
	} else if (candidate.data?.error && typeof candidate.data.error === 'object') {
		const dataError = candidate.data.error;
		if (typeof dataError.message === 'string' && dataError.message.trim() !== '') {
			message = dataError.message;
		}
		const providerCode = dataError.code ?? dataError.type;
		if (!code && typeof providerCode === 'string' && providerCode) code = providerCode;
	}
	if (message === STREAM_ERROR_TEXT) return STREAM_ERROR_TEXT;
	const safeMessage = sanitizeErrorDetail(message);
	const parts: string[] = [];
	if (status !== undefined) parts.push(`HTTP ${status}`);
	if (code) parts.push(code);
	if (parts.length === 0 && candidate.name && candidate.name !== 'Error') {
		parts.push(candidate.name);
	}
	if (safeMessage && safeMessage !== candidate.name) parts.push(safeMessage);
	if (parts.length === 0) return STREAM_ERROR_TEXT;
	return `${STREAM_ERROR_TEXT}${STREAM_ERROR_SEPARATOR}${parts.join(' · ')}`;
}

function createRequestRuntime(
	request: Request,
	source: FlexiToolSource,
): FlexiToolRuntime {
	const candidate = request as Partial<FlexiCmsRequest>;
	const flexicmsRequest = candidate.flexicms ? (request as FlexiCmsRequest) : undefined;
	return {
		...(flexicmsRequest ? { flexicms: flexicmsRequest.flexicms, req: flexicmsRequest } : {}),
		...(candidate.user !== undefined ? { user: candidate.user } : {}),
		source,
	};
}

function hasDraftsForContext(
	flexicms: FlexiCms | undefined,
	context: AdminChatContext,
): boolean {
	if (!flexicms?.config || context.formMounted !== true) return false;
	try {
		if (context.collection) {
			const collection = getCollection(flexicms.config, context.collection);
			if (collection && draftsEnabled(collection, 'collection')) return true;
		}
		if (context.global) {
			const global = getGlobal(flexicms.config, context.global);
			if (global && draftsEnabled(global, 'global')) return true;
		}
	} catch {
		// Config simulada o incompleta: sin guía de draft.
	}
	return false;
}

export function createChatHandler(options: CreateChatHandlerOptions): ChatHandler {
	const {
		createRuntime,
		source = 'admin-chat',
		getTools,
		contentFlowInstructions,
		...agentOptions
	} = options;

	return async (request) => {
		const body = (await request.json()) as ChatRequestBody;
		if (!body || !Array.isArray(body.messages)) {
			return Response.json(
				{ errors: [{ message: 'Invalid chat request body' }] },
				{ status: 400, headers: { 'Cache-Control': 'no-store' } },
			);
		}
		const baseRuntime = createRuntime
			? createRuntime(request as FlexiCmsRequest)
			: createRequestRuntime(request, source);
		const tracker = createChangedTracker();
		const previousMarkChanged = baseRuntime.markChanged;
		const runtime: FlexiToolRuntime = {
			...baseRuntime,
			markChanged: (target) => {
				tracker.markChanged(target);
				previousMarkChanged?.(target);
			},
		};
		const context = sanitizeAdminChatContext(body.context);
		const extraTools = getTools
			? getTools({ request: request as FlexiCmsRequest, body, runtime, context })
			: undefined;
		const tools =
			agentOptions.tools || extraTools
				? { ...(agentOptions.tools ?? {}), ...(extraTools ?? {}) }
				: undefined;
		const contextInstructions = buildAdminContextInstructions(context, {
			draftsAvailable: hasDraftsForContext(runtime.flexicms, context),
		});
		const hasContentBuiltins = Boolean(
			tools && Object.keys(tools).some((name) => name.startsWith('content_')),
		);
		const includeFlowInstructions = contentFlowInstructions ?? hasContentBuiltins;
		const flowInstructions = includeFlowInstructions
			? buildContentFlowInstructions()
			: undefined;
		const instructions = [
			agentOptions.instructions,
			contextInstructions,
			flowInstructions,
		]
			.filter((part): part is string => typeof part === 'string' && part.trim() !== '')
			.join('\n\n');
		const agent = createFlexiAgent({
			...agentOptions,
			...(instructions ? { instructions } : {}),
			...(tools ? { tools } : {}),
			runtime,
		});

		const agentStream = await createAgentUIStream({
			agent,
			uiMessages: body.messages,
			abortSignal: request.signal,
			originalMessages: body.messages,
			onError: (error) => formatStreamError(error),
		});
		const stream = injectChangedDataPart(agentStream, () => {
			const payload = tracker.payload();
			return payload.collections.length > 0 || payload.globals.length > 0 ? payload : null;
		});
		return createUIMessageStreamResponse({ stream: stream as any });
	};
}
