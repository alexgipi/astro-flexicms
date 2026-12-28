import type { AdminChatDescriptor } from './types';
import type { FieldAiFieldOptions } from './field-ai/types';
import type {} from '@flexicms/core/flexi/types';

declare module '@flexicms/core/flexi/types' {
	interface AdminConfig {
		chat?: AdminChatDescriptor;
	}
	interface FieldBase {
		/** Acciones de IA en el Admin para este campo (spec ai/field-ai). */
		ai?: false | FieldAiFieldOptions;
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
	MAX_BATCH_DOCS,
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
	CHANGED_DATA_PART_NAME,
	CHANGED_DATA_PART_TYPE,
	isChangedContentPayload,
} from './changes';
export type { ChangedContentPayload } from './changes';
export {
	CONTENT_FLOW_INSTRUCTIONS,
	buildContentFlowInstructions,
} from './flow-instructions';
export {
	ADMIN_CLIENT_TOOLS,
	ADMIN_NAVIGATE_TOOL_NAME,
	ADMIN_OPEN_PREVIEW_TOOL_NAME,
	ADMIN_READ_FORM_FIELDS_TOOL_NAME,
	ADMIN_READ_VIEW_CONTEXT_TOOL_NAME,
	ADMIN_REFRESH_FORM_TOOL_NAME,
	ADMIN_RICHTEXT_PROPOSE_TOOL_NAME,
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
	adminRefreshFormInputSchema,
	adminRefreshFormTool,
	adminRichTextProposeInputSchema,
	adminRichTextProposeTool,
	adminSetFormFieldsInputSchema,
	adminSetFormFieldsTool,
	richTextContentSchema,
	richTextOperationSchema,
} from './admin-tools';
export type {
	AdminClientToolDefinition,
	AdminNavigateInput,
	AdminOpenPreviewInput,
	AdminReadFormFieldsInput,
	AdminReadViewContextInput,
	AdminRefreshFormInput,
	AdminRichTextProposeInput,
	AdminSetFormFieldsInput,
	AdminToolName,
	RichTextContentInput,
	RichTextOperationInput,
} from './admin-tools';
export type { LanguageModel, ToolSet, UIMessage } from 'ai';
export {
	ADMIN_FIELD_AI_ENDPOINT,
	AI_FIELD_AI_LIMITS,
} from './field-ai/types';
export type {
	FieldAiActionContext,
	FieldAiActionDefinition,
	FieldAiActionDescriptor,
	FieldAiActionDescriptorMap,
	FieldAiActionInputDescriptor,
	FieldAiActionInputField,
	FieldAiActionOverride,
	FieldAiActionResult,
	FieldAiContextArgs,
	FieldAiContextOptions,
	FieldAiContextResolver,
	FieldAiErrorEvent,
	FieldAiFieldOptions,
	FieldAiInputOption,
	FieldAiInputType,
	FieldAiOptions,
	FieldAiRequest,
	FieldAiScope,
	FieldAiSnapshot,
	FieldAiStreamEvent,
	FieldAiTarget,
} from './field-ai/types';
export {
	BUILTIN_FIELD_AI_ACTIONS,
	BUILTIN_FIELD_AI_IDS,
	isConfiguredLabel,
	validateFieldAiActionId,
	validateFieldAiInputValue,
	validateFieldAiScopes,
} from './field-ai/actions';
export type { BuiltinFieldAiAction, BuiltinFieldAiId } from './field-ai/actions';
export type {
	CompiledFieldAiAction,
	CompiledFieldAiField,
	CompiledFieldAiRegistry,
	NormalizedFieldAiGlobal,
} from './field-ai/config';
