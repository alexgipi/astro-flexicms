export { default as ChatPanel } from './components/ChatPanel.svelte';
export { default as ChatHeader } from './components/ChatHeader.svelte';
export { default as ChatMessages } from './components/ChatMessages.svelte';
export { default as ChatMessage } from './components/ChatMessage.svelte';
export { default as ChatReasoning } from './components/ChatReasoning.svelte';
export { default as ChatComposer } from './components/ChatComposer.svelte';
export { createFlexiChat } from './createFlexiChat';
export { executeClientToolHandler } from './client-tools';
export { renderMarkdown } from './markdown';
export { detectMentionTrigger, stripMentionTrigger } from './mentions';
export type { ChatMentionItem, ChatMentionSource, ChatReference } from './mentions';
export {
	DEFAULT_CHAT_LABELS,
	getToolPartName,
	isApprovalPart,
	isReasoningMessagePart,
	isToolMessagePart,
} from './types';
export type {
	ChatApprovalSnippet,
	ChatApprovalSnippetProps,
	ChatLabels,
	ChatMessageStatus,
	ChatReasoningPart,
	ChatRole,
	ChatToolPart,
	ChatToolSnippet,
	ChatToolSnippetProps,
	FlexiChat,
	FlexiChatOptions,
	FlexiChatStatus,
	FlexiChatToolConfig,
	FlexiChatToolEntry,
	FlexiChatToolHandler,
	ResolvedChatLabels,
	UIMessage,
} from './types';
