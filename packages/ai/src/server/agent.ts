import {
	isStepCount,
	ToolLoopAgent,
	type LanguageModel,
} from 'ai';
import {
	resolveFlexiTools,
	type AssistantToolSet,
	type FlexiToolRuntime,
} from './tool';

export interface CreateAgentOptions {
	model: LanguageModel;
	instructions?: string;
	tools?: AssistantToolSet;
	/** Runtime inyectado en las tools creadas con `defineFlexiTool`. */
	runtime?: FlexiToolRuntime;
	/** Máximo de pasos del loop de tools. Default `10`. */
	maxSteps?: number;
	/** Configuración de aprobaciones de tools (AI SDK `toolApproval`). */
	toolApproval?: unknown;
}

/**
 * Crea el agente que comparten el chat del Admin y las tasks/jobs del servidor.
 * Cada consumidor decide cómo ejecutarlo: `createAgentUIStreamResponse` para
 * UI, o `generate()`/`stream()` para jobs.
 */
export function createFlexiAgent(options: CreateAgentOptions) {
	const tools = resolveFlexiTools(options.tools, options.runtime);
	return new ToolLoopAgent({
		model: options.model,
		...(options.instructions ? { instructions: options.instructions } : {}),
		...(tools ? { tools } : {}),
		...(options.toolApproval !== undefined
			? { toolApproval: options.toolApproval as any }
			: {}),
		stopWhen: isStepCount(options.maxSteps ?? 10),
	});
}

export type FlexiAgent = ReturnType<typeof createFlexiAgent>;
