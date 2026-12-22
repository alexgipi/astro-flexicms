import type { AdminChatDescriptor } from './types';
import type {} from '@flexicms/core/flexi/types';

// Augmentación del config efectivo (R3.3). El descriptor es serializable y
// solo lo añade `@flexicms/plugin-ai` cuando `assistants.admin` está habilitado.
declare module '@flexicms/core/flexi/types' {
	interface AdminConfig {
		/** Descriptor de UI del chat de Admin (R3.3); ausente sin plugin/opt-in. */
		chat?: AdminChatDescriptor;
	}
}

export { AI_API_VERSION, AI_DEFAULTS } from './types';
export {
	ADMIN_READ_FORM_FIELDS_TOOL_NAME,
	ADMIN_SET_FORM_FIELDS_TOOL_NAME,
	adminReadFormFieldsInputSchema,
	adminReadFormFieldsTool,
	adminSetFormFieldsInputSchema,
	adminSetFormFieldsTool,
	aiChangesSchema,
	aiPathChangeSchema,
} from './client-tools';
export type {
	AdminReadFormFieldsInput,
	AdminSetFormFieldsInput,
	AiConfiguredTool,
	AiPathChange,
	AiServerToolLike,
} from './client-tools';
export type { LanguageModel, UIMessage } from 'ai';
export type {
	AdminChatDescriptor,
	AiAdminUiOptions,
	AiApiVersion,
	AiAssistantLimits,
	AiAssistantSurface,
	AiChatContext,
	AiBlockContext,
	AiChatRequestBody,
	AiClientToolDefinition,
	AiFieldContext,
	AiFieldOption,
	AiFieldReference,
	AiHistoryOptions,
	AiScope,
	AiToolDefinition,
	DefineClientToolOptions,
	ResolvedAiLimits,
} from './types';
export {
	assertToolScopeCompatibility,
	assertValidAdminChatDescriptor,
	defineClientTool,
	isCompatibleAdminChatDescriptor,
	isReservedToolName,
	isZodSchema,
	normalizeAiEndpoint,
	resolveAiLimits,
	serializeAiFieldValue,
	validateToolDescription,
	validateToolInputSchema,
	validateToolName,
	validateToolScope,
} from './types';
