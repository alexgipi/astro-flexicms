import { tool, type Tool, type ToolSet } from 'ai';
import type { infer as ZodInfer, ZodType } from 'zod';
import { getFlexicms, type FlexiCms } from '@flexicms/core/local-api';
import type { FlexiCmsRequest } from '@flexicms/core/flexi/types';

export type FlexiToolSource = 'admin-chat' | 'site-chat' | 'job' | 'direct' | 'field-action';

export interface FlexiToolChangedTarget {
	collection?: string;
	global?: string;
}

/** Señal de contenido afectado inyectada por el handler (agent-flows R4). */
export type FlexiToolMarkChanged = (target: FlexiToolChangedTarget) => void;

/** Contexto que FlexiCMS inyecta automáticamente en `defineFlexiTool`. */
export interface FlexiToolRuntime {
	flexicms?: FlexiCms;
	req?: FlexiCmsRequest;
	user?: Record<string, unknown> | null;
	source?: FlexiToolSource;
	/** El handler acumula los objetivos afectados por escrituras efectivas. */
	markChanged?: FlexiToolMarkChanged;
}

export interface FlexiToolExecutionContext {
	flexicms: FlexiCms;
	req?: FlexiCmsRequest;
	user: Record<string, unknown> | null | undefined;
	source: FlexiToolSource;
	toolCallId: string;
	abortSignal?: AbortSignal;
	markChanged?: FlexiToolMarkChanged;
}

/**
 * Error de tool con mensaje apto para el modelo/cliente: sin stack, rutas ni
 * secretos. Cualquier otro error se enmascara en `defineFlexiTool`.
 */
export class AiToolError extends Error {
	readonly safe = true;
	constructor(message: string) {
		super(message);
		this.name = 'AiToolError';
	}
}

export function redactToolErrorText(message: unknown): string {
	if (typeof message !== 'string') return 'Tool execution failed';
	const text = message.trim();
	if (!text) return 'Tool execution failed';
	if (text.length > 500) return 'Tool execution failed';
	if (
		/(stack|at\s+\w+\s+\(|node_modules|ECONN|ENOENT|password|secret|api[_-]?key|sk-[A-Za-z0-9])/i.test(
			text,
		) ||
		/\b(?:select|insert|update|delete)\s+[^;\n]+\bfrom\b/i.test(text)
	) {
		return 'Tool execution failed';
	}
	return text;
}

function toSafeToolError(error: unknown): AiToolError {
	if (error instanceof AiToolError) return new AiToolError(redactToolErrorText(error.message));
	if (
		error &&
		typeof error === 'object' &&
		(error as { safe?: unknown }).safe === true &&
		typeof (error as { message?: unknown }).message === 'string'
	) {
		return new AiToolError(redactToolErrorText((error as { message: string }).message));
	}
	return new AiToolError('Tool execution failed');
}

export interface DefineFlexiToolConfig<TSchema extends ZodType, OUTPUT> {
	description: string;
	inputSchema: TSchema;
	execute: (
		input: ZodInfer<TSchema>,
		ctx: FlexiToolExecutionContext,
	) => OUTPUT | Promise<OUTPUT>;
	toModelOutput?: Tool<ZodInfer<TSchema>, OUTPUT>['toModelOutput'];
	/** Requiere aprobación explícita del usuario antes de ejecutar (AI SDK). */
	needsApproval?: boolean | ((input: ZodInfer<TSchema>, options: any) => boolean | Promise<boolean>);
}

export interface FlexiToolDefinition<INPUT = any, OUTPUT = any> {
	readonly __flexiTool: true;
	readonly description: string;
	readonly inputSchema: ZodType;
	readonly execute: (
		input: INPUT,
		ctx: FlexiToolExecutionContext,
	) => OUTPUT | Promise<OUTPUT>;
	readonly toModelOutput?: Tool<INPUT, OUTPUT>['toModelOutput'];
	readonly needsApproval?:
		| boolean
		| ((input: any, options: any) => boolean | Promise<boolean>);
	resolve(runtime?: FlexiToolRuntime): Tool<INPUT, OUTPUT>;
}

/** Tools AI SDK normales o tools FlexiCMS con runtime inyectado. */
export type AssistantToolSet = Record<
	string,
	Tool<any, any, any> | FlexiToolDefinition<any, any>
>;

/**
 * El AI SDK v7 ejecuta `execute` sin `abortSignal` en `ctx` si no se pasa; lo
 * inyectamos aquí y enmascaramos errores no seguros.
 */
function resolveRuntime(runtime: FlexiToolRuntime = {}) {
	return {
		flexicms: runtime.flexicms ?? runtime.req?.flexicms ?? getFlexicms(),
		req: runtime.req,
		user: runtime.user !== undefined ? runtime.user : runtime.req?.user,
		source: runtime.source ?? 'direct',
		...(runtime.markChanged ? { markChanged: runtime.markChanged } : {}),
	};
}

export function isFlexiTool(value: unknown): value is FlexiToolDefinition {

	return Boolean(
		value &&
			typeof value === 'object' &&
			(value as { __flexiTool?: unknown }).__flexiTool === true &&
			typeof (value as { resolve?: unknown }).resolve === 'function',
	);
}

/**
 * Define una tool FlexiCMS opcional. Su `execute` recibe automáticamente
 * `flexicms`, `req`, `user`, `source`, `abortSignal` y `toolCallId`.
 * Sigue siendo opcional: también se pueden usar tools normales de AI SDK.
 */
export function defineFlexiTool<TSchema extends ZodType, OUTPUT>(
	config: DefineFlexiToolConfig<TSchema, OUTPUT>,
): FlexiToolDefinition<ZodInfer<TSchema>, OUTPUT> {
	return {
		__flexiTool: true,
		description: config.description,
		inputSchema: config.inputSchema,
		execute: config.execute,
		...(config.toModelOutput ? { toModelOutput: config.toModelOutput } : {}),
		...(config.needsApproval !== undefined ? { needsApproval: config.needsApproval } : {}),
		resolve(runtime = {}) {
			const base = resolveRuntime(runtime);
			const resolvedConfig: Record<string, unknown> = {
				description: config.description,
				inputSchema: config.inputSchema,
				execute: async (input: ZodInfer<TSchema>, options: any) => {
					try {
						if (options?.abortSignal?.aborted) {
							throw new AiToolError('Tool call aborted');
						}
						return await config.execute(input, {
							...base,
							toolCallId: options.toolCallId,
							abortSignal: options.abortSignal,
						});
					} catch (error) {
						throw toSafeToolError(error);
					}
				},
			};
			if (config.toModelOutput) resolvedConfig.toModelOutput = config.toModelOutput;
			if (config.needsApproval !== undefined) resolvedConfig.needsApproval = config.needsApproval;
			const resolved = tool(resolvedConfig as any);
			return resolved as unknown as Tool<ZodInfer<TSchema>, OUTPUT>;
		},
	};
}

/** Resuelve tools FlexiCMS con un runtime y deja las tools AI SDK tal cual. */
export function resolveFlexiTools(
	tools: AssistantToolSet | undefined,
	runtime?: FlexiToolRuntime,
): ToolSet | undefined {
	if (!tools) return undefined;
	const resolved: ToolSet = {};
	for (const [name, entry] of Object.entries(tools)) {
		resolved[name] = isFlexiTool(entry) ? entry.resolve(runtime) : entry;
	}
	return resolved;
}
