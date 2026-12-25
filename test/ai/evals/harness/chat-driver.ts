import type { LanguageModel, UIMessage, UIMessageChunk } from 'ai';
import type { ChatHandler } from '@flexicms/ai/server';
import { createChatHandler, createContentTools } from '@flexicms/ai/server';
import type { EvalFixture } from './fixture';
import { readAssistantMessage } from './ui-stream';
import type {
  ApprovalPolicy,
  EvalScenario,
  ScenarioTranscript,
  TranscriptDataPart,
  TranscriptToolCall,
} from './types';

/**
 * Driver conversacional del harness: conduce los turnos del escenario contra
 * el chat handler real (mismo protocolo wire que `AdminChat`/`ai-ui`), incluye
 * el ciclo de aprobaciones (`approval-responded`, paridad con
 * `chat.addToolApprovalResponse`) y produce el transcript completo (R2.6).
 */

const DEFAULT_EVAL_INSTRUCTIONS =
	'Eres el asistente interno de FlexiCMS. Usa las tools disponibles para cumplir la petición del usuario.';

/** Segmentos por turno: cada pausa por aprobación consume un segmento. */
const MAX_SEGMENTS_PER_TURN = 12;

function resolveApproval(policy: ApprovalPolicy, toolName: string): boolean {
	if (typeof policy === 'function') return policy(toolName);
	return policy === 'approve';
}

interface ToolUIPartLike {
	type: string;
	toolCallId: string;
	state: string;
	input?: unknown;
	output?: unknown;
	errorText?: string;
	approval?: { id?: string; approved?: boolean } | undefined;
}

function isToolPart(part: UIMessage['parts'][number]): part is UIMessage['parts'][number] & ToolUIPartLike {
	return part.type.startsWith('tool-');
}

function toolNameOf(part: ToolUIPartLike): string {
	// `tool-<name>`: los nombres de tool usan guiones bajos; el prefijo es fijo.
	return part.type.slice('tool-'.length);
}

function textOf(messages: UIMessage[]): string {
	return messages
		.filter((message) => message.role === 'assistant')
		.flatMap((message) => message.parts)
		.filter((part) => part.type === 'text')
		.map((part) => (part as { text: string }).text)
		.join('\n')
		.trim();
}

export interface DriveScenarioOptions {
	scenario: EvalScenario;
	model: LanguageModel;
	modelLabel: string;
	fixture: EvalFixture;
	level: 'deterministic' | 'live';
}

/**
 * Conduce el escenario completo: turnos → requests al handler → respuestas de
 * aprobación según la política → transcript. Lanza si el modelo se queda sin
 * guion (determinista), si un segmento no avanza o si se excede el máximo.
 */
export async function driveScenario(options: DriveScenarioOptions): Promise<ScenarioTranscript> {
	const { scenario, model, modelLabel, fixture, level } = options;
	const startedAt = new Date();
	const baseTools = createContentTools({
		config: fixture.config,
		options: { read: true, write: true, delete: true, collections: '*', globals: '*' },
	});
	const extraTools =
		typeof scenario.tools === 'function'
			? scenario.tools(fixture.config)
			: scenario.tools;
	const tools =
		extraTools && Object.keys(extraTools).length > 0
			? { ...baseTools, ...extraTools }
			: baseTools;
	const handler = createChatHandler({
		model,
		instructions: scenario.instructions ?? DEFAULT_EVAL_INSTRUCTIONS,
		tools,
		maxSteps: 25,
		createRuntime: () => ({
			flexicms: fixture.flexicms,
			user: fixture.user,
			source: 'admin-chat',
		}),
	});

	const messages: UIMessage[] = [];
	const toolCalls = new Map<string, TranscriptToolCall>();
	const dataParts: TranscriptDataPart[] = [];
	const errors: string[] = [];
	let assistantMessageCount = 0;

	const recordChunks = (chunks: UIMessageChunk[]) => {
		for (const chunk of chunks) {
			if (chunk.type.startsWith('data-')) {
				dataParts.push({
					name: chunk.type.slice('data-'.length),
					data: (chunk as { data?: unknown }).data,
				});
			} else if (chunk.type === 'error') {
				errors.push((chunk as { errorText: string }).errorText);
			}
		}
	};

	const syncToolCalls = (message: UIMessage) => {
		for (const part of message.parts) {
			if (!isToolPart(part)) continue;
			const existing = toolCalls.get(part.toolCallId);
			const approved = part.approval?.approved;
			toolCalls.set(part.toolCallId, {
				toolCallId: part.toolCallId,
				toolName: toolNameOf(part),
				input: part.input,
				state: part.state as TranscriptToolCall['state'],
				...(part.output !== undefined ? { output: part.output } : {}),
				...(part.errorText !== undefined ? { errorText: part.errorText } : {}),
				approved: typeof approved === 'boolean' ? approved : (existing?.approved ?? null),
			});
		}
	};

	const post = async (): Promise<{ chunks: UIMessageChunk[]; assistant: UIMessage }> => {
		const request = new Request('http://localhost/api/admin/ai/chat', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ messages }),
		});
		const response = await handler(request);
		if (response.status !== 200) {
			throw new Error(`[flexicms:evals] ${scenario.name}: HTTP ${response.status} del chat handler`);
		}
		const raw = await response.text();
		const base = messages.at(-1)?.role === 'assistant' ? messages.at(-1) : undefined;
		const { chunks, message } = await readAssistantMessage(raw, base);
		if (!message) {
			// Sin mensaje asistente casi siempre es un error de proveedor (p. ej.
			// 429): se reporta el detalle saneado que ya emitió el stream.
			const streamErrors = chunks
				.filter((chunk) => chunk.type === 'error')
				.map((chunk) => (chunk as { errorText: string }).errorText);
			throw new Error(
				`[flexicms:evals] ${scenario.name}: respuesta sin mensaje asistente${streamErrors.length > 0 ? ` — ${streamErrors.join(' | ')}` : ' (stream vacío)'}`,
			);
		}
		return { chunks, assistant: message };
	};

	for (const [turnIndex, turn] of scenario.turns.entries()) {
		messages.push({
			id: `eval-user-${scenario.name}-${turnIndex}`,
			role: 'user',
			parts: [{ type: 'text', text: turn }],
		});
		for (let segment = 0; segment < MAX_SEGMENTS_PER_TURN; segment++) {
			const { chunks, assistant } = await post();
			recordChunks(chunks);
			if (!assistant.id) {
				assistantMessageCount += 1;
				assistant.id = `eval-assistant-${scenario.name}-${assistantMessageCount}`;
			}
			if (messages.at(-1)?.role === 'assistant') {
				messages[messages.length - 1] = assistant;
			} else {
				messages.push(assistant);
			}
			syncToolCalls(assistant);

			const pendingApprovals = assistant.parts.filter(
				(part) => isToolPart(part) && part.state === 'approval-requested',
			) as Array<UIMessage['parts'][number] & ToolUIPartLike>;
			if (pendingApprovals.length === 0) break;

			// Responde las aprobaciones como el host real (addToolApprovalResponse):
			// el mensaje pasa a `approval-responded` y la siguiente request continúa
			// el loop del agente con la decisión del usuario.
			for (const part of pendingApprovals) {
				const approved = resolveApproval(scenario.approvals ?? 'approve', toolNameOf(part));
				const approvalId = part.approval?.id;
				if (!approvalId) {
					throw new Error(
						`[flexicms:evals] ${scenario.name}: aprobación sin id para ${part.toolCallId}`,
					);
				}
				part.state = 'approval-responded';
				part.approval = { id: approvalId, approved };
				toolCalls.set(part.toolCallId, {
					toolCallId: part.toolCallId,
					toolName: toolNameOf(part),
					input: part.input,
					state: 'approval-responded',
					approved,
				});
			}
			if (segment === MAX_SEGMENTS_PER_TURN - 1) {
				throw new Error(
					`[flexicms:evals] ${scenario.name}: máximo de segmentos por turno (${MAX_SEGMENTS_PER_TURN}) excedido`,
				);
			}
		}
	}

	const durationMs = Date.now() - startedAt.getTime();
	return {
		scenario: scenario.name,
		level,
		model: modelLabel,
		startedAt: startedAt.toISOString(),
		durationMs,
		messages,
		toolCalls: [...toolCalls.values()],
		dataParts,
		errors,
		assistantText: textOf(messages),
	};
}
