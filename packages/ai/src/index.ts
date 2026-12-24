import type { AdminChatDescriptor } from './types';
import type {} from '@flexicms/core/flexi/types';

declare module '@flexicms/core/flexi/types' {
	interface AdminConfig {
		chat?: AdminChatDescriptor;
	}
}

export {
	AI_API_VERSION,
	AI_DEFAULTS,
	isCompatibleAdminChatDescriptor,
	serializeAiFieldValue,
} from './types';
export type {
	AdminChatCapabilities,
	AdminChatDescriptor,
	AdminChatToolWidgets,
	AiApiVersion,
	AiBlockContext,
	AiChatContext,
	AiFieldContext,
	AiFieldOption,
	AiFieldReference,
} from './types';
export {
	ADMIN_TOOL_LIMITS,
	CONTENT_TOOL_LIMITS,
	RESERVED_TOOL_NAME_PREFIXES,
	isReservedToolName,
} from './content-options';
export type { AdminToolsOptions, ContentToolsOptions } from './content-options';
export {
	DEFAULT_TOOL_WIDGET_KEYS,
	DEFAULT_WIDGET_RESPONSE_INSTRUCTIONS,
	PREDEFINED_TOOL_WIDGETS,
	getDefaultWidgetResponseInstructions,
	hasDefaultToolWidget,
} from './tool-widget-instructions';
export type { PredefinedToolWidgetManifestEntry } from './tool-widget-instructions';
export {
	ADMIN_CLIENT_TOOLS,
	ADMIN_NAVIGATE_TOOL_NAME,
	ADMIN_OPEN_PREVIEW_TOOL_NAME,
	ADMIN_READ_FORM_FIELDS_TOOL_NAME,
	ADMIN_READ_VIEW_CONTEXT_TOOL_NAME,
	ADMIN_SET_FORM_FIELDS_TOOL_NAME,
	ALL_ADMIN_TOOL_NAMES,
	adminNavigateInputSchema,
	adminNavigateTool,
	adminOpenPreviewInputSchema,
	adminOpenPreviewTool,
	adminReadFormFieldsInputSchema,
	adminReadFormFieldsTool,
	adminReadViewContextInputSchema,
	adminReadViewContextTool,
	adminSetFormFieldsInputSchema,
	adminSetFormFieldsTool,
} from './admin-tools';
export type {
	AdminClientToolDefinition,
	AdminNavigateInput,
	AdminOpenPreviewInput,
	AdminReadFormFieldsInput,
	AdminReadViewContextInput,
	AdminSetFormFieldsInput,
	AdminToolName,
} from './admin-tools';
export type { LanguageModel, ToolSet, UIMessage } from 'ai';
