import { describe, expect, it } from 'vitest';
import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { z } from 'zod';
import { createChatHandler, createFlexiAgent, defineFlexiTool } from '../src/server/index';

const usage = {
	inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
	outputTokens: { total: 1, text: 1, reasoning: undefined },
};

function textResult(text: string) {
	return {
		content: [{ type: 'text' as const, text }],
		finishReason: { unified: 'stop' as const, raw: undefined },
		usage,
		warnings: [],
	};
}

function textChunks(text: string) {
	return [
		{ type: 'text-start' as const, id: 'text-1' },
		{ type: 'text-delta' as const, id: 'text-1', delta: text },
		{ type: 'text-end' as const, id: 'text-1' },
		{ type: 'finish' as const, finishReason: { unified: 'stop' as const, raw: undefined }, usage },
	];
}

function toolCallResult() {
	return {
		content: [
			{
				type: 'tool-call' as const,
				toolCallId: 'call-1',
				toolName: 'write_thing',
				input: JSON.stringify({ value: 'nuevo' }),
			},
		],
		finishReason: { unified: 'tool-calls' as const, raw: undefined },
		usage,
		warnings: [],
	};
}

function makeWriteTool(onExecute: () => void) {
	return defineFlexiTool({
		description: 'Write thing.',
		inputSchema: z.object({ value: z.string() }),
		needsApproval: true,
		execute: async () => {
			onExecute();
			return { ok: true };
		},
	});
}

function approvalMessages(approved: boolean) {
	const user = {
		id: 'u1',
		role: 'user',
		parts: [{ type: 'text', text: 'Escribe' }],
	};
	const assistant = {
		id: 'a1',
		role: 'assistant',
		parts: [
			{
				type: 'tool-write_thing',
				toolCallId: 'call-1',
				state: 'approval-responded',
				input: { value: 'nuevo' },
				approval: { id: 'approval-1', approved },
			},
		],
	};
	return [user, assistant];
}

function requestWith(messages: unknown[]) {
	return new Request('http://localhost/api/admin/ai/chat', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ messages }),
	});
}

describe('tool approval', () => {
	it('needsApproval no ejecuta la tool antes de aprobar', async () => {
		let executed = 0;
		const model = new MockLanguageModelV4({
			doGenerate: [toolCallResult(), textResult('Hecho')],
		});
		const agent = createFlexiAgent({
			model,
			tools: { write_thing: makeWriteTool(() => executed++) },
		});
		const result = await agent.generate({ prompt: 'Escribe' });
		expect(executed).toBe(0);
		expect(model.doGenerateCalls).toHaveLength(1);
		expect(JSON.stringify(result)).toContain('approval');
	});

	it('aprobar ejecuta la tool y devuelve el resultado al modelo', async () => {
		let executed = 0;
		const model = new MockLanguageModelV4({
			doStream: [
				{
					stream: simulateReadableStream({
						chunks: textChunks('Resultado aprobado'),
					}),
				},
			] as any,
		});
		const handler = createChatHandler({
			model,
			tools: { write_thing: makeWriteTool(() => executed++) },
		});
		const response = await handler(requestWith(approvalMessages(true)));
		expect(response.status).toBe(200);
		const text = await response.text();
		expect(text).toContain('Resultado aprobado');
		expect(executed).toBe(1);
		const prompt = JSON.stringify(model.doStreamCalls[0]?.prompt);
		expect(prompt).toContain('ok');
	});

	it('denegar no ejecuta la tool y notifica la denegación al modelo', async () => {
		let executed = 0;
		const model = new MockLanguageModelV4({
			doStream: [
				{
					stream: simulateReadableStream({
						chunks: textChunks('Cancelado'),
					}),
				},
			] as any,
		});
		const handler = createChatHandler({
			model,
			tools: { write_thing: makeWriteTool(() => executed++) },
		});
		const response = await handler(requestWith(approvalMessages(false)));
		expect(response.status).toBe(200);
		const text = await response.text();
		expect(text).toContain('Cancelado');
		expect(executed).toBe(0);
		const prompt = JSON.stringify(model.doStreamCalls[0]?.prompt);
		expect(prompt).toContain('denied');
	});
});
