import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import type { ScriptedModelCall } from './types';

/**
 * Modelo mock del AI SDK (`ai/test`, R1.1): no se construye ningún servidor de
 * chat falso casero — el mock scriptea las llamadas del modelo (tool-calls y
 * texto) y el runner las consume en orden a través del chat handler real.
 */

const usage = {
	inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
	outputTokens: { total: 1, text: 1, reasoning: undefined },
};

/** Chunks del stream a nivel lenguaje (LanguageModelStreamPart) para una llamada. */
function modelChunks(call: ScriptedModelCall, callIndex: number) {
	const chunks: Array<Record<string, unknown>> = [];
	const hasToolCalls = (call.toolCalls ?? []).length > 0;
	if (call.text !== undefined) {
		const textId = `text-${callIndex}`;
		chunks.push({ type: 'text-start', id: textId });
		chunks.push({ type: 'text-delta', id: textId, delta: call.text });
		chunks.push({ type: 'text-end', id: textId });
	}
	for (const [toolIndex, toolCall] of (call.toolCalls ?? []).entries()) {
		chunks.push({
			type: 'tool-call',
			toolCallId: toolCall.toolCallId ?? `call-${callIndex}-${toolIndex}`,
			toolName: toolCall.toolName,
			input: JSON.stringify(toolCall.input),
		});
	}
	chunks.push({
		type: 'finish',
		finishReason: { unified: hasToolCalls ? 'tool-calls' : 'stop', raw: undefined },
		usage,
	});
	return chunks;
}

/**
 * Construye el `MockLanguageModelV4` que scriptea el escenario: una respuesta
 * por llamada del modelo, en orden (el índice interno del mock persiste entre
 * requests del mismo escenario — cada approval-continue consume la siguiente).
 */
export function scriptedModel(script: ScriptedModelCall[]): MockLanguageModelV4 {
	if (script.length === 0) {
		throw new Error('[flexicms:evals] el script del modelo mock no puede estar vacío');
	}
	return new MockLanguageModelV4({
		doStream: script.map((call, index) => ({
			stream: simulateReadableStream({ chunks: modelChunks(call, index) as never[] }),
		})),
	} as never);
}
