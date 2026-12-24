import type { FlexiChatToolConfig, FlexiChatToolEntry, FlexiChatToolHandler } from './types';

const SAFE_TOOL_ERROR = 'Tool call failed';
const TOOL_NOT_AVAILABLE = 'Tool is not available in this client.';
const INVALID_TOOL_INPUT = 'Invalid tool input.';

interface ToolCallLike {
	toolName: string;
	toolCallId: string;
	input?: unknown;
	dynamic?: boolean;
}

function resolveToolEntry(
	config: FlexiChatToolConfig | undefined,
	name: string,
): FlexiChatToolEntry | null {
	if (!config || !Object.prototype.hasOwnProperty.call(config, name)) return null;
	const raw = config[name];
	if (typeof raw === 'function') {
		return { handler: raw as FlexiChatToolHandler };
	}
	if (raw && typeof raw === 'object' && typeof raw.handler === 'function') {
		return raw;
	}
	return null;
}

/**
 * Ejecuta el handler de una client tool con validación de schema y errores
 * controlados (R4.5/R4.6): devuelve `{ output }` o `{ errorText }`.
 */
export async function executeClientToolHandler(
	toolCall: Pick<ToolCallLike, 'toolName' | 'toolCallId' | 'input'>,
	tools: FlexiChatToolConfig | undefined,
	signal?: AbortSignal,
): Promise<
	{ output: unknown; errorText?: undefined } | { output?: undefined; errorText: string }
> {
	const entry = resolveToolEntry(tools, toolCall.toolName);
	if (!entry) {
		return { errorText: TOOL_NOT_AVAILABLE };
	}
	let input = toolCall.input;
	if (entry.definition) {
		if (entry.definition.name !== toolCall.toolName) {
			return { errorText: SAFE_TOOL_ERROR };
		}
		const parsed = entry.definition.input.safeParse(input);
		if (!parsed.success) {
			return { errorText: INVALID_TOOL_INPUT };
		}
		input = parsed.data;
	}
	try {
		const output = await entry.handler(input, {
			toolCallId: toolCall.toolCallId,
			toolName: toolCall.toolName,
			signal,
		});
		return { output };
	} catch (error) {
		const message =
			error &&
			typeof error === 'object' &&
			typeof (error as { safe?: unknown }).safe === 'boolean' &&
			(error as { safe: boolean }).safe &&
			typeof (error as { message?: unknown }).message === 'string'
				? (error as { message: string }).message
				: SAFE_TOOL_ERROR;
		return { errorText: message };
	}
}
