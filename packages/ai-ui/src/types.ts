import type { UIMessage } from 'ai';
import type { Snippet } from 'svelte';
import type { AiChatContext } from '@flexicms/ai';

export type { UIMessage };

export type ChatRole = 'user' | 'assistant' | 'system';
export type ChatMessageStatus = 'streaming' | 'done' | 'error';
export type FlexiChatStatus = 'submitted' | 'streaming' | 'ready' | 'error';

/** Vista estructural de una parte de reasoning (UIMessage). */
export interface ChatReasoningPart {
	type: 'reasoning';
	text?: string;
	state?: string;
	id?: string;
}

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

/** Etiquetas de la UI del chat; el host las provee por props (R7.6/R11.2). */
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
	reasoning: string;
	showErrorDetails: string;
	hideErrorDetails: string;
	removeReference: string;
	mentions: string;
	noMentions: string;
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
	reasoning: 'Reasoning',
	showErrorDetails: 'Show details',
	hideErrorDetails: 'Hide details',
	removeReference: 'Remove reference',
	mentions: 'Fields',
	noMentions: 'No matching fields',
};

export type ResolvedChatLabels = ChatLabels;

export interface ChatToolSnippetProps {
	part: ChatToolPart;
	toolName: string;
	labels: ChatLabels;
}

export interface ChatApprovalSnippetProps extends ChatToolSnippetProps {
	onApprove?: (approvalId: string, approved: boolean) => void;
}

export type ChatToolSnippet = Snippet<[ChatToolSnippetProps]>;
export type ChatApprovalSnippet = Snippet<[ChatApprovalSnippetProps]>;

export function isToolMessagePart(part: { type: string }): part is ChatToolPart {
	return part.type.startsWith('tool-') || part.type === 'dynamic-tool';
}

export function isReasoningMessagePart(part: { type: string }): part is ChatReasoningPart {
	return part.type === 'reasoning';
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

/** Handler de una client tool ejecutado en el host (R4.5). */
export type FlexiChatToolHandler<Input = any, Output = any> = (
	input: Input,
	context: { toolCallId: string; toolName: string; signal?: AbortSignal },
) => Output | Promise<Output>;

export interface FlexiChatToolEntry<Input = any, Output = any> {
	/** Definición isomorfa (para validar args); el nombre debe coincidir con la clave. */
	definition?: {
		name: string;
		input: { safeParse: (value: unknown) => { success: true; data: Input } | { success: false; error?: unknown } };
	};
	handler: FlexiChatToolHandler<Input, Output>;
}

export type FlexiChatToolConfig = Record<
	string,
	FlexiChatToolHandler | FlexiChatToolEntry
>;

export interface FlexiChatOptions {
	endpoint: string;
	tools?: FlexiChatToolConfig;
	id?: string;
	context?: AiChatContext | (() => AiChatContext | undefined);
	messages?: UIMessage[];
	headers?: Record<string, string> | (() => Record<string, string>);
	credentials?: RequestCredentials;
	body?: Record<string, unknown> | (() => Record<string, unknown>);
	onError?: (error: Error) => void;
	onFinish?: (options: { message: UIMessage; messages: UIMessage[]; isAbort: boolean; isError: boolean }) => void;
	/** Inyectable para tests (transporte alternativo). */
	transport?: ChatTransportLike;
}

export interface ChatTransportLike {
	sendMessages: (...args: any[]) => Promise<any>;
	reconnectToStream?: (...args: any[]) => Promise<any>;
}

export interface FlexiChat {
	readonly chat: unknown;
	readonly id: string;
	readonly messages: UIMessage[];
	readonly status: FlexiChatStatus;
	readonly error: Error | undefined;
	sendMessage: (input: string | { text: string }) => Promise<void>;
	stop: () => Promise<void>;
	regenerate: (options?: { messageId?: string }) => Promise<void>;
	setMessages: (messages: UIMessage[]) => void;
	addToolOutput: (...args: any[]) => unknown;
	addToolApprovalResponse: (args: { id: string; approved: boolean; reason?: string }) => unknown;
	dispose: () => Promise<void>;
}
