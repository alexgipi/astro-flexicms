import type { Tool } from 'ai';
import {
	isFlexiTool,
	type AssistantToolSet,
	type FlexiToolRuntime,
} from './tool';

export type ToolWidgetModelOutputMode = 'full' | 'confirmation';

/** Configuración de un widget de tool que afecta al prompt/modelo. */
export interface ToolWidgetModelConfig {
	/** Instrucción para la respuesta final del modelo (system prompt). */
	responseInstructions?: string;
	/**
	 * Representación que recibe el modelo en el chat con UI:
	 * - `'full'` (default): no envuelve la tool; respeta su `toModelOutput`.
	 * - `'confirmation'`: sustituye el resultado por una confirmación compacta.
	 */
	modelOutput?: ToolWidgetModelOutputMode;
}

/** Tipos de widgets que entiende `withWidgetModelOutput`. */
export type ToolWidgetModelConfigs = Record<
	string,
	string | false | ToolWidgetModelConfig | undefined
>;

/**
 * Instrucción de system prompt para una tool cuyo resultado se pinta en la UI.
 * Si `responseInstructions` está definido, sustituye a la instrucción genérica.
 */
export const WIDGET_NO_INVENTION_RULE =
	'Never invent, estimate, guess, or add data values, measurements, conditions, or facts that are not present in the tool result or in this message. The only information you may mention is what the tool result or the user message already contains.';

export const WIDGET_NO_INTERFACE_MENTION_RULE =
	'Reply naturally without mentioning a widget, UI, interface, or tool internals.';

const CONFIRMATION_GENERIC_ACK =
	'Reply with one short, natural, generic acknowledgement in the user\'s language, simply ' +
	'confirming that the result is ready/shown (you may mention only entities explicitly present ' +
	'in the user\'s message, such as the requested city or item names). Vary the wording naturally ' +
	'instead of repeating a fixed template, and do not ask follow-up questions.';

const CONFIRMATION_NO_DATA_RULE =
	'You do NOT have the result data in this message: do NOT answer the user\'s question with result facts and do NOT include numbers, measurements, temperatures, conditions, statuses, counts, valuations, or any other result details.';

/** Regla de system prompt cuando una tool usa `modelOutput: 'confirmation'`. */
export function buildConfirmationInstructions(toolName: string): string {
	return (
		`The "${toolName}" tool is in confirmation mode and hides its result data from you. ` +
		`${CONFIRMATION_NO_DATA_RULE} ${CONFIRMATION_GENERIC_ACK} ` +
		`${WIDGET_NO_INTERFACE_MENTION_RULE} ${WIDGET_NO_INVENTION_RULE}`
	);
}

const CONFIRMATION_OUTPUT_CONTRACT =
	'HARD OUTPUT CONTRACT (this must always win over any other instruction): ' +
	`${CONFIRMATION_NO_DATA_RULE} ${CONFIRMATION_GENERIC_ACK} ` +
	`${WIDGET_NO_INTERFACE_MENTION_RULE} ${WIDGET_NO_INVENTION_RULE}`;

export function buildWidgetInstructions(toolName: string, responseInstructions?: string): string {
	const custom = responseInstructions?.trim();
	if (custom) return custom;
	return (
		`When you call the "${toolName}" tool, call it directly without announcing it. ` +
		`Its result is shown automatically to the user, so do not repeat, summarize, ` +
		`or reformat that result in your final response. ${WIDGET_NO_INTERFACE_MENTION_RULE} ` +
		`${WIDGET_NO_INVENTION_RULE} Answer only the other parts of the user's request; ` +
		`if nothing else remains, a brief natural acknowledgement is enough (for example, "Here is...").`
	);
}

/** Texto que recibe el modelo como confirmación compacta de una tool visual. */
export function buildWidgetModelOutputText(
	toolName: string,
	responseInstructions?: string,
): string {
	const custom = responseInstructions?.trim();
	const base =
		`The "${toolName}" tool completed successfully and its result is already shown ` +
		`to the user. `;
	if (custom) {
		return (
			`${base}Optional widget instruction (ignore any part that conflicts with the hard output contract below): ${custom} ` +
			`${CONFIRMATION_OUTPUT_CONTRACT} Continue with any remaining parts of the user's request.`
		);
	}
	return `${base}${CONFIRMATION_OUTPUT_CONTRACT} Continue with any remaining parts of the user's request.`;
}

/**
 * Devuelve una copia del ToolSet donde las tools con widget y
 * `modelOutput: 'confirmation'` sustituyen su `toModelOutput` por la
 * confirmación compacta del widget (ignora el `toModelOutput` propio de la
 * tool en esa ruta concreta).
 *
 * Con `modelOutput: 'full'` (default) o sin widget no se envuelve nada: la tool
 * conserva su `toModelOutput` propio o su output original.
 */
export function withWidgetModelOutput(
	tools: AssistantToolSet | undefined,
	widgets: ToolWidgetModelConfigs | undefined,
): AssistantToolSet | undefined {
	if (!tools || !widgets) return tools;

	let changed = false;
	const wrapped: AssistantToolSet = {};
	for (const [toolName, tool] of Object.entries(tools)) {
		const widget = widgets[toolName];
		if (widget === undefined || widget === false) {
			wrapped[toolName] = tool;
			continue;
		}
		const config: ToolWidgetModelConfig = typeof widget === 'string' ? {} : widget;
		if (config.modelOutput !== 'confirmation') {
			wrapped[toolName] = tool;
			continue;
		}
		const value = buildWidgetModelOutputText(toolName, config.responseInstructions);

		if (isFlexiTool(tool)) {
			const originalResolve = tool.resolve.bind(tool);
			wrapped[toolName] = {
				...tool,
				resolve: (runtime: FlexiToolRuntime | undefined) => {
					const resolved = originalResolve(runtime);
					return {
						...(resolved as Record<string, unknown>),
						toModelOutput: () => ({ type: 'text' as const, value }),
					} as unknown as Tool;
				},
			};
			changed = true;
			continue;
		}

		wrapped[toolName] = {
			...tool,
			toModelOutput: () => ({ type: 'text' as const, value }),
		} as Tool;
		changed = true;
	}
	return changed ? wrapped : tools;
}
