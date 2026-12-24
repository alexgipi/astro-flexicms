import { describe, expect, it } from 'vitest';
import { tool } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { z } from 'zod';
import {
	buildConfirmationInstructions,
	buildWidgetInstructions,
	buildWidgetModelOutputText,
	createFlexiAgent,
	defineFlexiTool,
	resolveFlexiTools,
	withWidgetModelOutput,
} from '../src/server/index';

const usage = {
	inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
	outputTokens: { total: 1, text: 1, reasoning: undefined },
};

const citiesSchema = z.object({ cities: z.array(z.string()) });

function makeWeatherTool(options: { ownToModelOutput?: boolean } = {}) {
	return tool({
		description: 'Weather tool.',
		inputSchema: citiesSchema,
		execute: async ({ cities }: { cities: string[] }) =>
			cities.map((city: string) => ({ city, temperature: 21, condition: 'sunny' })),
		...(options.ownToModelOutput
			? { toModelOutput: () => ({ type: 'text' as const, value: 'OWN OUTPUT' }) }
			: {}),
	} as any) as any;
}

function textResult(text: string) {
	return {
		content: [{ type: 'text' as const, text }],
		finishReason: { unified: 'stop' as const, raw: undefined },
		usage,
		warnings: [],
	};
}

describe('withWidgetModelOutput', () => {
	it('con modelOutput full (default) no envuelve la tool y respeta su toModelOutput u output original', async () => {
		const weather = makeWeatherTool();
		const wrapped = withWidgetModelOutput({ weather }, { weather: '/src/Weather.svelte' });
		expect(wrapped).toEqual({ weather });
		expect(wrapped!.weather).toBe(weather);
		expect('toModelOutput' in weather).toBe(false);

		const own = makeWeatherTool({ ownToModelOutput: true });
		const wrappedOwn = withWidgetModelOutput(
			{ own },
			{ own: { responseInstructions: 'Custom.', modelOutput: 'full' } },
		);
		expect(wrappedOwn!.own).toBe(own);
	});

	it('con modelOutput confirmation sustituye toModelOutput y no envía datos al modelo', async () => {
		const weather = makeWeatherTool();
		const wrapped = withWidgetModelOutput(
			{ weather },
			{ weather: { responseInstructions: 'Confirma brevemente.', modelOutput: 'confirmation' } },
		)!;
		expect(wrapped.weather).not.toBe(weather);
		const output = await wrapped.weather.toModelOutput!({
			toolCallId: 'call-1',
			input: { cities: ['Girona'] },
			output: [{ city: 'Girona', temperature: 21, condition: 'sunny' }],
		});
		expect(output).toEqual({
			type: 'text',
			value: expect.stringContaining('Confirma brevemente.'),
		});
		if (output.type === 'text') {
			expect(output.value).not.toContain('Girona');
		}
	});

	it('confirmation ignora el toModelOutput propio de la tool', async () => {
		const own = makeWeatherTool({ ownToModelOutput: true });
		const wrapped = withWidgetModelOutput({ own }, { own: { modelOutput: 'confirmation' } })!;
		expect(wrapped.own).not.toBe(own);
		const output = await wrapped.own.toModelOutput!({
			toolCallId: 'call-1',
			input: { cities: ['Girona'] },
			output: [{ city: 'Girona', temperature: 21 }],
		});
		expect(output).toEqual({
			type: 'text',
			value: expect.stringContaining('already shown'),
		});
		expect((output as { value: string }).value).not.toContain('OWN OUTPUT');
	});

	it('confirmation sobre FlexiTool conserva el runtime e ignora su toModelOutput', async () => {
		const flexicms = { find: async () => ({ docs: [] }) };
		let receivedCtx: any;
		const flexi = defineFlexiTool({
			description: 'Flexi.',
			inputSchema: z.object({}),
			execute: async (_input, ctx) => {
				receivedCtx = ctx;
				return { ok: true, source: ctx.source };
			},
			toModelOutput: () => ({ type: 'text' as const, value: 'FLEXI OWN' }),
		});
		const wrapped = withWidgetModelOutput(
			{ flexi },
			{ flexi: { responseInstructions: 'Custom widget instruction.', modelOutput: 'confirmation' } },
		)!;
		const resolved = resolveFlexiTools(wrapped, {
			flexicms: flexicms as any,
			user: { id: 'u1' },
			source: 'admin-chat',
		})!;
		const output = await (resolved.flexi.execute as any)(
			{},
			{ toolCallId: 'call-1', messages: [], context: undefined },
		);
		expect(output).toEqual({ ok: true, source: 'admin-chat' });
		expect(receivedCtx.user).toEqual({ id: 'u1' });

		const modelOutput = await resolved.flexi.toModelOutput!({
			toolCallId: 'call-1',
			input: {},
			output: { ok: true },
		});
		expect(modelOutput).toEqual({
			type: 'text',
			value: expect.stringContaining('Custom widget instruction.'),
		});
	});

	it('toolWidgets: false no envuelve ni desactiva el toModelOutput propio', async () => {
		const own = makeWeatherTool({ ownToModelOutput: true });
		const wrapped = withWidgetModelOutput({ own }, { own: false });
		expect(wrapped!.own).toBe(own);
		const output = await wrapped!.own.toModelOutput!({
			toolCallId: 'call-1',
			input: { cities: ['Girona'] },
			output: [],
		});
		expect(output).toEqual({ type: 'text', value: 'OWN OUTPUT' });
	});

	it('el loop del agente con confirmation envía la confirmación compacta', async () => {
		const model = new MockLanguageModelV4({
			doGenerate: [
				{
					content: [
						{
							type: 'tool-call',
							toolCallId: 'call-1',
							toolName: 'weather',
							input: JSON.stringify({ cities: ['Girona'] }),
						},
					],
					finishReason: { unified: 'tool-calls', raw: undefined },
					usage,
					warnings: [],
				},
				textResult('Listo'),
			],
		});
		const wrapped = withWidgetModelOutput(
			{ weather: makeWeatherTool() },
			{ weather: { modelOutput: 'confirmation' } },
		)!;
		const agent = createFlexiAgent({ model, tools: wrapped });

		const result = await agent.generate({ prompt: 'Tiempo en Girona' });

		expect(result.text).toBe('Listo');
		const secondCall = JSON.stringify(model.doGenerateCalls[1]?.prompt);
		expect(secondCall).toContain('already shown');
		expect(secondCall).toContain('Never invent');
		expect(secondCall).not.toContain('"temperature":21');
	});

	it('en jobs/servidor con full el modelo recibe el toModelOutput propio sin instrucciones de widget', async () => {
		const model = new MockLanguageModelV4({
			doGenerate: [
				{
					content: [
						{
							type: 'tool-call',
							toolCallId: 'call-1',
							toolName: 'own',
							input: JSON.stringify({ cities: ['Girona'] }),
						},
					],
					finishReason: { unified: 'tool-calls', raw: undefined },
					usage,
					warnings: [],
				},
				textResult('Hecho'),
			],
		});
		const agent = createFlexiAgent({
			model,
			instructions: 'Job instructions.',
			tools: { own: makeWeatherTool({ ownToModelOutput: true }) },
		});
		await agent.generate({ prompt: 'Tiempo' });
		const secondCall = JSON.stringify(model.doGenerateCalls[1]?.prompt);
		expect(secondCall).toContain('OWN OUTPUT');
		expect(secondCall).not.toContain('already shown');
	});

	it('construye instrucciones y confirmaciones por defecto o personalizadas', () => {
		expect(buildWidgetInstructions('weather')).toContain('"weather"');
		expect(buildWidgetInstructions('weather')).toContain('do not repeat');
		expect(buildWidgetInstructions('weather', 'Custom.')).toBe('Custom.');

		expect(buildWidgetModelOutputText('weather')).toContain('already shown');
		expect(buildWidgetModelOutputText('weather')).toContain('HARD OUTPUT CONTRACT');
		expect(buildWidgetModelOutputText('weather')).toContain('do NOT answer');
		expect(buildWidgetModelOutputText('weather')).toContain('Vary the wording naturally');
		expect(buildWidgetModelOutputText('weather')).toContain('Never invent');
		expect(buildWidgetModelOutputText('weather', 'Custom.')).toContain(
			'The "weather" tool completed successfully and its result is already shown to the user.',
		);
		expect(buildWidgetModelOutputText('weather', 'Custom.')).toContain('Custom.');
		expect(buildWidgetModelOutputText('weather', 'Custom.')).toContain('Never invent');
		expect(buildWidgetModelOutputText('weather', 'Custom.')).not.toContain('UI widget');
		expect(buildWidgetModelOutputText('weather')).not.toContain('UI widget');
		expect(buildConfirmationInstructions('weather')).toContain('do NOT answer');
		expect(buildConfirmationInstructions('weather')).toContain('Vary the wording naturally');
		expect(buildConfirmationInstructions('weather')).toContain('Never invent');
		// El contrato duro va al final para prevalecer sobre instrucciones custom.
		expect(
			buildWidgetModelOutputText('weather', 'Custom.').indexOf('HARD OUTPUT CONTRACT'),
		).toBeGreaterThan(buildWidgetModelOutputText('weather', 'Custom.').indexOf('Custom.'));
	});
});
