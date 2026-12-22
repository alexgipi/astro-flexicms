import {
	DefaultChatTransport,
	lastAssistantMessageIsCompleteWithApprovalResponses,
	lastAssistantMessageIsCompleteWithToolCalls,
	type ChatTransport,
	type UIMessage,
} from 'ai';
import { Chat } from '@ai-sdk/svelte';
import { executeClientToolHandler } from './client-tools';
import type {
	FlexiChat,
	FlexiChatOptions,
	FlexiChatStatus,
} from './types';

interface ToolCallLike {
	toolName: string;
	toolCallId: string;
	input?: unknown;
	dynamic?: boolean;
}

interface MutableChatState {
	replaceMessage?: (index: number, message: UIMessage) => void;
	pushMessage?: (message: UIMessage) => void;
	setMessages?: (messages: UIMessage[]) => void;
}

/**
 * El AI SDK v7 muta `message.parts` en sitio y reemplaza el mismo objeto de
 * mensaje en cada delta; el `$state` de Svelte no detecta esas mutaciones
 * sobre el objeto crudo. Clonamos mensaje/partes al entrar en el estado para
 * que texto, reasoning y tools se pinten en streaming token a token.
 */
function cloneUIMessageForState(message: UIMessage): UIMessage {
	if (!message || typeof message !== 'object') return message;
	const parts = Array.isArray(message.parts)
		? message.parts.map((part) =>
				part && typeof part === 'object' ? ({ ...part } as typeof part) : part,
			)
		: message.parts;
	return { ...message, ...(parts !== undefined ? { parts } : {}) } as UIMessage;
}

function makeChatStateReactive(chat: unknown): void {
	const state = (chat as { state?: MutableChatState } | null)?.state;
	if (!state) return;
	if (typeof state.replaceMessage === 'function') {
		const original = state.replaceMessage;
		state.replaceMessage = (index, message) =>
			original.call(state, index, cloneUIMessageForState(message));
	}
	if (typeof state.pushMessage === 'function') {
		const original = state.pushMessage;
		state.pushMessage = (message) =>
			original.call(state, cloneUIMessageForState(message));
	}
	if (typeof state.setMessages === 'function') {
		const original = state.setMessages;
		state.setMessages = (messages) =>
			original.call(
				state,
				messages.map((message) => cloneUIMessageForState(message)),
			);
	}
}

/**
 * Binding de navegador sobre `Chat` de `@ai-sdk/svelte` (R7.3/R4.5):
 * transporte HTTP con `DefaultChatTransport`, handlers de client tools con
 * `addToolOutput` y continuación automática con `sendAutomaticallyWhen`.
 */
export function createFlexiChat(options: FlexiChatOptions): FlexiChat {
	if (!options || typeof options.endpoint !== 'string' || options.endpoint.trim() === '') {
		throw new Error('[flexicms:ai-ui] createFlexiChat requiere endpoint');
	}
	const resolveContext = () =>
		typeof options.context === 'function' ? options.context() : options.context;
	const resolveHeaders = () =>
		typeof options.headers === 'function' ? options.headers() : options.headers;
	const resolveExtraBody = () =>
		typeof options.body === 'function' ? options.body() : options.body;

	const transport =
		(options.transport as unknown as ChatTransport<UIMessage> | undefined) ??
		new DefaultChatTransport<UIMessage>({
			api: options.endpoint,
			credentials: options.credentials,
			headers: resolveHeaders as any,
			prepareSendMessagesRequest: ({ id, messages, headers }) => {
				const context = resolveContext();
				const extra = resolveExtraBody();
				return {
					body: {
						...(extra ?? {}),
						id,
						messages,
						...(context ? { context } : {}),
					},
					headers:
						(headers as Record<string, string> | undefined) ??
						resolveHeaders(),
					credentials: options.credentials,
				};
			},
		});

	let chatRef: Chat<UIMessage>;
	const addToolOutput = (args: any) => chatRef.addToolOutput(args);
	const deferredUnknownToolCalls = new Map<string, { toolName: string; toolCallId: string }>();
	const chatId =
		options.id ??
		(typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
			? crypto.randomUUID()
			: `chat-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);

	const chat = new Chat<UIMessage>({
		id: chatId,
		messages: options.messages,
		transport,
		onError: (error) => {
			options.onError?.(error);
		},
		onFinish: (event) => {
			// Las tools de servidor (content_*, etc.) también disparan onToolCall
			// en el cliente antes de que llegue su tool-output-available. Si el
			// nombre no está registrado como client tool, esperamos al final del
			// stream: si sigue sin resultado es una client tool sin handler y
			// entonces sí devolvemos el error controlado para continuar el loop.
			if (deferredUnknownToolCalls.size > 0) {
				const last = event.messages[event.messages.length - 1];
				const parts =
					last?.role === 'assistant' && Array.isArray(last.parts) ? last.parts : [];
				for (const [toolCallId, info] of [...deferredUnknownToolCalls]) {
					const part = parts.find((candidate) => {
						const record = candidate as {
							type?: string;
							toolCallId?: string;
						};
						return (
							record.toolCallId === toolCallId &&
							(record.type === `tool-${info.toolName}` || record.type === 'dynamic-tool')
						);
					}) as { state?: string } | undefined;
					if (part && (part.state === 'input-available' || part.state === 'input-streaming')) {
						void addToolOutput({
							state: 'output-error',
							tool: info.toolName,
							toolCallId,
							errorText: 'Tool is not available in this client.',
						});
					}
					deferredUnknownToolCalls.delete(toolCallId);
				}
			}
			options.onFinish?.({
				message: event.message,
				messages: event.messages,
				isAbort: event.isAbort,
				isError: event.isError,
			});
		},
		sendAutomaticallyWhen: ({ messages }) =>
			lastAssistantMessageIsCompleteWithToolCalls({ messages }) ||
			lastAssistantMessageIsCompleteWithApprovalResponses({ messages }),
		onToolCall: async ({ toolCall }) => {
			const call = toolCall as unknown as ToolCallLike;
			const registered =
				options.tools !== undefined &&
				Object.prototype.hasOwnProperty.call(options.tools, call.toolName);
			if (!registered) {
				// Puede ser una tool de servidor (su output llega por el stream) o
				// una client tool sin handler: se decide en onFinish.
				deferredUnknownToolCalls.set(call.toolCallId, {
					toolName: call.toolName,
					toolCallId: call.toolCallId,
				});
				return;
			}
			// Los handlers son opcionales; si falla, el error vuelve al modelo
			// para que el loop continúe (R4.5). `processUIMessageStream` espera
			// este callback, así que el handler se resuelve antes de que termine
			// el stream; `addToolOutput` se encola sin await (await aquí
			// bloquearía el SerialJobExecutor del Chat).
			const result = await executeClientToolHandler(call, options.tools);
			if (result.errorText !== undefined) {
				void addToolOutput({
					state: 'output-error',
					tool: call.toolName,
					toolCallId: call.toolCallId,
					errorText: result.errorText,
				});
			} else {
				void addToolOutput({
					state: 'output-available',
					tool: call.toolName,
					toolCallId: call.toolCallId,
					output: result.output,
				});
			}
		},
	});
	makeChatStateReactive(chat);
	chatRef = chat;

	const flexiChat: FlexiChat = {
		get chat() {
			return chat;
		},
		get id() {
			return chat.id;
		},
		get messages() {
			return chat.messages;
		},
		get status() {
			return chat.status as FlexiChatStatus;
		},
		get error() {
			return chat.error;
		},
		sendMessage: async (input) => {
			if (typeof input === 'string') {
				await chat.sendMessage({ text: input });
			} else {
				await chat.sendMessage(input);
			}
		},
		stop: () => chat.stop(),
		regenerate: (opts) => chat.regenerate(opts),
		setMessages: (messages) => {
			chat.messages = messages;
		},
		addToolOutput: (args) => chat.addToolOutput(args),
		addToolApprovalResponse: (args) => chat.addToolApprovalResponse(args),
		dispose: () => chat.dispose(),
	};
	return flexiChat;
}
