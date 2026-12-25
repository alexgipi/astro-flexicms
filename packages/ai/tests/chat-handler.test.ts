import { describe, expect, it } from 'vitest';
import { simulateReadableStream, tool } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { z } from 'zod';
import { createChatHandler, defineFlexiTool, formatStreamError } from '../src/server/index';
import { CHANGED_DATA_PART_NAME } from '../src/changes';

const usage = {
	inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
	outputTokens: { total: 1, text: 1, reasoning: undefined },
};

function textChunks(text: string) {
	return [
		{ type: 'text-start' as const, id: 'text-1' },
		{ type: 'text-delta' as const, id: 'text-1', delta: text },
		{ type: 'text-end' as const, id: 'text-1' },
		{ type: 'finish' as const, finishReason: { unified: 'stop' as const, raw: undefined }, usage },
	];
}

function streamingModel(text: string) {
	return new MockLanguageModelV4({
		doStream: async () => ({
			stream: simulateReadableStream({ chunks: textChunks(text) }),
		}),
	});
}

function makeRequest(): Request {
	return new Request('http://localhost/api/admin/ai/chat', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({
			messages: [{ id: 'u1', role: 'user', parts: [{ type: 'text', text: 'Hola' }] }],
		}),
	});
}

describe('createChatHandler', () => {
	it('hace streaming de la respuesta del modelo', async () => {
		const handler = createChatHandler({ model: streamingModel('Hola mundo') });
		const response = await handler(makeRequest());
		expect(response.status).toBe(200);
		const text = await response.text();
		expect(text).toContain('Hola mundo');
	});

	it('anuncia y ejecuta las tools del AI SDK', async () => {
		const model = new MockLanguageModelV4({
			doStream: [
				{
					stream: simulateReadableStream({
						chunks: [
							{
								type: 'tool-call',
								toolCallId: 'call-1',
								toolName: 'weather',
								input: JSON.stringify({ city: 'Barcelona' }),
							},
							{
								type: 'finish',
								finishReason: { unified: 'tool-calls', raw: undefined },
								usage,
							},
						],
					}),
				},
				{
					stream: simulateReadableStream({ chunks: textChunks('Hace sol') }),
				},
			] as any,
		});
		let received: unknown;
		const handler = createChatHandler({
			model,
			tools: {
				weather: tool({
					description: 'Get the weather for a city.',
					inputSchema: z.object({ city: z.string() }),
					execute: async ({ city }) => {
						received = city;
						return { city, temperature: 21, condition: 'sunny' };
					},
				}),
			},
		});
		const response = await handler(makeRequest());
		expect(response.status).toBe(200);
		const text = await response.text();
		expect(received).toBe('Barcelona');
		expect(text).toContain('Hace sol');
		expect(text).toContain('sunny');
	});

	it('devuelve un detalle de error seguro y plegable cuando falla el proveedor', async () => {
		const model = new MockLanguageModelV4({
			doStream: async () => {
				const error = new Error('Provider exploded') as Error & {
					statusCode?: number;
					data?: { error?: { message?: string; type?: string } };
				};
				error.statusCode = 400;
				error.data = {
					error: { message: 'Invalid tool call: limit too high', type: 'invalid_request_error' },
				};
				throw error;
			},
		});
		const handler = createChatHandler({ model });
		const response = await handler(makeRequest());
		expect(response.status).toBe(200);
		const text = await response.text();
		expect(text).toContain('The AI assistant could not complete the request.');
		expect(text).toContain('HTTP 400');
		expect(text).toContain('invalid_request_error');
		expect(text).toContain('Invalid tool call: limit too high');
	});

	it('emite el data part flexicms-changed con las colecciones/globals afectados (agent-flows R4.2)', async () => {
		const model = new MockLanguageModelV4({
			doStream: [
				{
					stream: simulateReadableStream({
						chunks: [
							{
								type: 'tool-call',
								toolCallId: 'call-1',
								toolName: 'write_thing',
								input: JSON.stringify({}),
							},
							{
								type: 'finish',
								finishReason: { unified: 'tool-calls', raw: undefined },
								usage,
							},
						],
					}),
				},
				{
					stream: simulateReadableStream({ chunks: textChunks('Hecho') }),
				},
			] as any,
		});
		const handler = createChatHandler({
			model,
			tools: {
				write_thing: defineFlexiTool({
					description: 'Write thing.',
					inputSchema: z.object({}),
					execute: async (_input, ctx) => {
						ctx.markChanged?.({ collection: 'tags' });
						ctx.markChanged?.({ collection: 'tags' });
						ctx.markChanged?.({ global: 'settings' });
						return { ok: true };
					},
				}),
			},
		});
		const response = await handler(makeRequest());
		expect(response.status).toBe(200);
		const raw = await response.text();
		const chunks = raw
			.split('\n\n')
			.flatMap((block) => block.split('\n'))
			.filter((line) => line.startsWith('data:'))
			.map((line) => line.slice(5).trim())
			.filter((payload) => payload !== '' && payload !== '[DONE]')
			.map((payload) => JSON.parse(payload) as { type?: string; data?: any });
		const changed = chunks.filter((chunk) => chunk.type === `data-${CHANGED_DATA_PART_NAME}`);
		expect(changed).toHaveLength(1);
		expect(changed[0]!.data).toEqual({ collections: ['tags'], globals: ['settings'] });
	});

	it('no emite el data part si la respuesta no tuvo escrituras', async () => {
		const handler = createChatHandler({ model: streamingModel('Solo texto') });
		const response = await handler(makeRequest());
		const raw = await response.text();
		expect(raw).toContain('Solo texto');
		expect(raw).not.toContain(`data-${CHANGED_DATA_PART_NAME}`);
	});

	it('sanea stacks, rutas, URLs y secretos en el detalle de error', () => {
		const formatted = formatStreamError(
			'Error at foo (node_modules/x.js:1) Bearer abc.def password=supersecret https://api.example.com/v1 sk-abcdef123456',
		);
		expect(formatted).toContain('The AI assistant could not complete the request.');
		expect(formatted).toContain('[redacted]');
		expect(formatted).toContain('[url]');
		expect(formatted).not.toContain('supersecret');
		expect(formatted).not.toContain('api.example.com');
		expect(formatted).not.toContain('abc.def');
	});
});
