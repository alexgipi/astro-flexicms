import { tool, type Tool } from 'ai';
import type { z } from 'zod';
import type { FlexiCms } from '@flexicms/core/local-api/types';
import type { FlexiCmsRequest } from '@flexicms/core/flexi/types';
import {
	AI_DEFAULTS,
	validateToolDescription,
	validateToolInputSchema,
	validateToolName,
	validateToolScope,
	type AiScope,
} from '../types';

/** Runtime de sesión que recibe cada tool de servidor (R4.1/R4.2). */
export interface AiToolRuntime {
	/** Instancia de la Local API ligada a la petición. */
	flexicms: FlexiCms;
	/** Request de FlexiCMS (con `user`, `config`, `routeParams`). */
	req: FlexiCmsRequest;
	/** Usuario admin autenticado de la sesión. */
	user: Record<string, unknown> | null;
}

export interface AiToolExecutionContext<Input = unknown> extends AiToolRuntime {
	input: Input;
	toolCallId: string;
	abortSignal?: AbortSignal;
}

/** Salida de tool compacta para el modelo (subconjunto compatible con AI SDK). */
export type AiToolModelOutput =
	| { type: 'text'; value: string }
	| { type: 'json'; value: unknown };

export interface DefineToolOptions<Input extends z.ZodType, Output> {
	name: string;
	description: string;
	input: Input;
	scope: AiScope;
	/** Marca la tool como escritura sensible: requiere aprobación (R4.7). */
	requiresApproval?: boolean;
	execute: (context: AiToolExecutionContext<z.infer<Input>>) => Output | Promise<Output>;
	/**
	 * Transforma el resultado de ejecución en la representación mínima que ve
	 * el modelo (R13.4), sin alterar la que recibe la UI.
	 */
	toModelOutput?: (options: {
		toolCallId: string;
		input: z.infer<Input>;
		output: Output;
	}) => AiToolModelOutput | Promise<AiToolModelOutput>;
}

/**
 * Error de tool con mensaje apto para el modelo (sin trazas ni secretos).
 * Cualquier otro error se enmascara en la capa de ejecución (R6.5).
 */
export class AiToolError extends Error {
	readonly safe = true;
	constructor(message: string) {
		super(message);
		this.name = 'AiToolError';
	}
}

export interface AiServerToolDefinition<Input extends z.ZodType = z.ZodType, Output = unknown> {
	readonly kind: 'server';
	name: string;
	description: string;
	input: Input;
	scope: AiScope;
	requiresApproval?: boolean;
	execute: (context: AiToolExecutionContext<z.infer<Input>>) => Output | Promise<Output>;
	/** Construye la tool del AI SDK ligada al runtime de la petición. */
	toSdkTool: (runtime: AiToolRuntime) => Tool<z.infer<Input>, Output>;
}

/**
 * `defineTool` (R4.1): envuelve `tool()` del AI SDK añadiendo `scope`,
 * aprobación y `execute` con contexto de sesión. El resultado vuelve al
 * modelo; los errores desconocidos se enmascaran.
 */
export function defineTool<Input extends z.ZodType, Output = unknown>(
	options: DefineToolOptions<Input, Output>,
): AiServerToolDefinition<Input, Output> {
	if (typeof options !== 'object' || options === null) {
		throw new Error('[flexicms:ai] defineTool requiere un objeto de opciones');
	}
	const name = validateToolName(options.name);
	const description = validateToolDescription(options.description);
	const input = validateToolInputSchema(options.input) as Input;
	const scope = validateToolScope(options.scope);
	if (typeof options.execute !== 'function') {
		throw new Error(`[flexicms:ai] execute es obligatorio en la tool '${name}'`);
	}
	if (options.requiresApproval !== undefined && typeof options.requiresApproval !== 'boolean') {
		throw new Error(`[flexicms:ai] requiresApproval debe ser boolean en la tool '${name}'`);
	}
	if (options.toModelOutput !== undefined && typeof options.toModelOutput !== 'function') {
		throw new Error(`[flexicms:ai] toModelOutput debe ser una función en la tool '${name}'`);
	}
	const requiresApproval = options.requiresApproval === true;
	const execute = options.execute;
	const toModelOutput = options.toModelOutput;

	const definition: AiServerToolDefinition<Input, Output> = {
		kind: 'server',
		name,
		description,
		input,
		scope,
		requiresApproval,
		execute,
		toSdkTool(runtime: AiToolRuntime) {
			return tool({
				description,
				inputSchema: input as any,
				...(toModelOutput
					? {
							toModelOutput: async (options: any) =>
								toModelOutput({
									toolCallId: options.toolCallId,
									input: options.input,
									output: options.output,
								}),
						}
					: {}),
				execute: async (
					parsedInput: z.infer<Input>,
					toolOptions: { toolCallId: string; abortSignal?: AbortSignal },
				) => {
					try {
						const output = await execute({
							input: parsedInput,
							toolCallId: toolOptions.toolCallId,
							abortSignal: toolOptions.abortSignal,
							flexicms: runtime.flexicms,
							req: runtime.req,
							user: runtime.user,
						});
						return truncateToolResult(output) as Output;
					} catch (error) {
						if (error instanceof AiToolError) {
							throw new AiToolError(redactToolErrorText(error.message));
						}
						throw new AiToolError('Tool execution failed');
					}
				},
			} as any) as unknown as Tool<z.infer<Input>, Output>;
		},
	};
	return Object.defineProperty(definition, 'toSdkTool', { enumerable: false, value: definition.toSdkTool });
}

/** Trunca texto de resultados de tool antes de volver al modelo (R6.5). */
export function truncateToolResult(
	value: unknown,
	maxChars: number = AI_DEFAULTS.toolResultMaxChars,
): unknown {
	if (value === undefined) return value;
	const serialized = typeof value === 'string' ? value : safeJsonStringify(value);
	if (serialized === null) return value;
	if (serialized.length <= maxChars) return value;
	if (typeof value === 'string') {
		return `${value.slice(0, Math.max(0, maxChars - 1))}…`;
	}
	return serialized.slice(0, Math.max(0, maxChars - 1)) + '…';
}

function safeJsonStringify(value: unknown): string | null {
	try {
		const json = JSON.stringify(value);
		return typeof json === 'string' ? json : null;
	} catch {
		return null;
	}
}

/** Enmascara mensajes de error de tool aptos para modelo/cliente. */
export function redactToolErrorText(message: unknown): string {
	if (typeof message !== 'string') return 'Tool execution failed';
	const text = message.trim();
	if (!text) return 'Tool execution failed';
	// Los mensajes de validación/negocio controlados son cortos y sin detalles
	// técnicos; el resto se sustituye por el genérico.
	if (text.length > 300) return 'Tool execution failed';
	if (/(stack|at\s+\w+\s+\(|node_modules|ECONN|ENOENT|SELECT\s|INSERT\s|password|secret|api[_-]?key|sk-[A-Za-z0-9])/i.test(text)) {
		return 'Tool execution failed';
	}
	return text;
}
