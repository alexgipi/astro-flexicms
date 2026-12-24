import { describe, expect, it } from 'vitest';
import { tool } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { z } from 'zod';
import { createFlexiAgent } from '../src/server/index';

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

describe('createFlexiAgent', () => {
	it('genera texto para jobs sin pasar por el stream de UI', async () => {
		const model = new MockLanguageModelV4({
			doGenerate: textResult('Resumen del documento'),
		});
		const agent = createFlexiAgent({
			model,
			instructions: 'Resume el contenido.',
		});

		const result = await agent.generate({ prompt: 'Resume este documento' });

		expect(result.text).toBe('Resumen del documento');
		expect(model.doGenerateCalls).toHaveLength(1);
	});

	it('ejecuta tools y continúa el loop hasta agotar los pasos', async () => {
		const model = new MockLanguageModelV4({
			doGenerate: [
				{
					content: [
						{
							type: 'tool-call',
							toolCallId: 'call-1',
							toolName: 'weather',
							input: JSON.stringify({ city: 'Barcelona' }),
						},
					],
					finishReason: { unified: 'tool-calls', raw: undefined },
					usage,
					warnings: [],
				},
				textResult('Hace sol'),
			],
		});
		let received: unknown;
		const agent = createFlexiAgent({
			model,
			maxSteps: 2,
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

		const result = await agent.generate({ prompt: '¿Qué tiempo hace?' });

		expect(received).toBe('Barcelona');
		expect(result.text).toBe('Hace sol');
		expect(model.doGenerateCalls).toHaveLength(2);
	});

	it('corta el loop cuando se alcanza maxSteps', async () => {
		const model = new MockLanguageModelV4({
			doGenerate: {
				content: [
					{
						type: 'tool-call',
						toolCallId: 'call-1',
						toolName: 'pause',
						input: JSON.stringify({}),
					},
				],
				finishReason: { unified: 'tool-calls', raw: undefined },
				usage,
				warnings: [],
			},
		});
		const agent = createFlexiAgent({
			model,
			maxSteps: 1,
			tools: {
				pause: tool({
					description: 'Pause the loop.',
					inputSchema: z.object({}),
					execute: async () => ({ ok: true }),
				}),
			},
		});

		await agent.generate({ prompt: 'Pausa' });

		expect(model.doGenerateCalls).toHaveLength(1);
	});
});
