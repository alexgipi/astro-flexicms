import type { Component } from 'svelte';
import type { UIMessage } from 'ai';

export type { UIMessage };

export type FlexiChatStatus = 'submitted' | 'streaming' | 'ready' | 'error';

/** Vista estructural de una parte de tool independiente del set de tools. */
export interface ChatToolPart {
	type: string;
	toolCallId: string;
	state: string;
	input?: unknown;
	output?: unknown;
	errorText?: string;
	toolName?: string;
	approval?: {
		id: string;
		approved?: boolean;
		reason?: string;
		requestReason?: string;
	};
}

/** Etiquetas de la UI del chat; el host las provee por props. */
export interface ChatLabels {
	toolCall: string;
	toolRunning: string;
	toolDone: string;
	toolError: string;
	approvalRequested: string;
	approve: string;
	deny: string;
	approved: string;
	denied: string;
	stop: string;
	loading: string;
	showErrorDetails: string;
	hideErrorDetails: string;
}

export const DEFAULT_CHAT_LABELS: ChatLabels = {
	toolCall: 'Tool',
	toolRunning: 'Running…',
	toolDone: 'Done',
	toolError: 'Error',
	approvalRequested: 'Approval required',
	approve: 'Approve',
	deny: 'Deny',
	approved: 'Approved',
	denied: 'Denied',
	stop: 'Stop',
	loading: 'Thinking…',
	showErrorDetails: 'Show details',
	hideErrorDetails: 'Hide details',
};

export function isToolMessagePart(part: { type: string }): part is ChatToolPart {
	return part.type.startsWith('tool-') || part.type === 'dynamic-tool';
}

export function getToolPartName(part: ChatToolPart): string {
	if (part.type === 'dynamic-tool') return part.toolName ?? 'dynamic-tool';
	return part.type.startsWith('tool-') ? part.type.slice('tool-'.length) : part.toolName ?? part.type;
}

export function isApprovalPart(part: ChatToolPart): boolean {
	return (
		part.state === 'approval-requested' ||
		part.state === 'approval-responded' ||
		part.state === 'output-denied'
	);
}

/** Componente Svelte que pinta el resultado final de una tool. */
export type ChatToolWidget = Component<{ part: ChatToolPart }>;

/** Mapa `nombre de tool -> widget` para renderizar resultados de tools. */
export type ChatToolWidgets = Record<string, ChatToolWidget>;

/** Handler de una client tool ejecutado en el navegador (R4.5). */
export type FlexiChatToolHandler<Input = any, Output = any> = (
	input: Input,
	context: { toolCallId: string; toolName: string; signal?: AbortSignal },
) => Output | Promise<Output>;

export interface FlexiChatToolEntry<Input = any, Output = any> {
	/** Definición isomorfa (para validar args); el nombre debe coincidir con la clave. */
	definition?: {
		name: string;
		input: {
			safeParse: (
				value: unknown,
			) => { success: true; data: Input } | { success: false; error?: unknown };
		};
	};
	handler: FlexiChatToolHandler<Input, Output>;
}

export type FlexiChatToolConfig = Record<string, FlexiChatToolHandler | FlexiChatToolEntry>;

/** Data part recibido por `onData` (custom `data-*` del UI message stream). */
export interface FlexiChatDataPart {
	type: string;
	data?: unknown;
	id?: string;
	transient?: boolean;
}

export interface FlexiChatOptions {
	endpoint: string;
	id?: string;
	messages?: UIMessage[];
	/** Contexto validado enviado en el body (p. ej. flags Admin). */
	context?: Record<string, unknown> | (() => Record<string, unknown> | undefined);
	headers?: Record<string, string> | (() => Record<string, string> | undefined);
	/** Client tools ejecutadas en el navegador vía `onToolCall`/`addToolOutput`. */
	tools?: FlexiChatToolConfig;
	/** Recibe cada data part custom del stream (p. ej. `data-flexicms-changed`). */
	onData?: (dataPart: FlexiChatDataPart) => void;
	credentials?: RequestCredentials;
	onError?: (error: Error) => void;
	onFinish?: (options: {
		message: UIMessage;
		messages: UIMessage[];
		isAbort: boolean;
		isError: boolean;
	}) => void;
	/** Inyectable para tests. */
	transport?: ChatTransportLike;
}

export interface ChatTransportLike {
	sendMessages: (...args: any[]) => Promise<any>;
	reconnectToStream?: (...args: any[]) => Promise<any>;
}

export interface FlexiChat {
	readonly id: string;
	readonly messages: UIMessage[];
	readonly status: FlexiChatStatus;
	readonly error: Error | undefined;
	sendMessage: (input: string | { text: string }) => Promise<void>;
	stop: () => Promise<void>;
	addToolOutput: (args: any) => unknown;
	addToolApprovalResponse: (args: { id: string; approved: boolean; reason?: string }) => unknown;
	dispose: () => Promise<void>;
}
