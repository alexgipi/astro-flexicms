import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { defineClientTool } from '@flexicms/ai';
import { executeClientToolHandler } from '../src/client-tools';

describe('executeClientToolHandler', () => {
	it('ejecuta un handler síncrono y devuelve output', async () => {
		const result = await executeClientToolHandler(
			{ toolName: 'echo', toolCallId: 'c1', input: { text: 'hola' } },
			{ echo: ({ text }: { text: string }) => text.toUpperCase() },
		);
		expect(result).toEqual({ output: 'HOLA' });
	});

	it('valida args con el schema de la definición y ejecuta handlers async', async () => {
		const definition = defineClientTool({
			name: 'set_theme_colors',
			description: 'Cambia colores',
			input: z.object({ primary: z.string().min(1) }),
			scope: 'site',
		});
		const seen: unknown[] = [];
		const result = await executeClientToolHandler(
			{ toolName: 'set_theme_colors', toolCallId: 'c2', input: { primary: '#fff', extra: 1 } },
			{
				set_theme_colors: {
					definition,
					handler: async (input) => {
						seen.push(input);
						return { applied: input.primary };
					},
				},
			},
		);
		expect(result).toEqual({ output: { applied: '#fff' } });
		expect(seen).toEqual([{ primary: '#fff' }]);
	});

	it('devuelve error controlado si los args no cumplen el schema', async () => {
		const definition = defineClientTool({
			name: 'set_theme_colors',
			description: 'Cambia colores',
			input: z.object({ primary: z.string().min(1) }),
			scope: 'site',
		});
		let called = false;
		const result = await executeClientToolHandler(
			{ toolName: 'set_theme_colors', toolCallId: 'c3', input: { primary: '' } },
			{
				set_theme_colors: {
					definition,
					handler: () => {
						called = true;
						return 'ok';
					},
				},
			},
		);
		expect(result).toEqual({ errorText: 'Invalid tool input.' });
		expect(called).toBe(false);
	});

	it('devuelve error seguro si falta el handler o falla', async () => {
		expect(
			await executeClientToolHandler({ toolName: 'missing', toolCallId: 'c4', input: {} }, {}),
		).toEqual({ errorText: 'Tool is not available in this client.' });

		const thrown = await executeClientToolHandler(
			{ toolName: 'boom', toolCallId: 'c5', input: {} },
			{
				boom: () => {
					throw new Error('stack details secret');
				},
			},
		);
		expect(thrown).toEqual({ errorText: 'Tool call failed' });

		const rejected = await executeClientToolHandler(
			{ toolName: 'reject', toolCallId: 'c6', input: {} },
			{ reject: async () => Promise.reject(new Error('nope')) },
		);
		expect(rejected).toEqual({ errorText: 'Tool call failed' });
	});

	it('rechaza definiciones cuyo nombre no coincide con la clave', async () => {
		const definition = defineClientTool({
			name: 'actual',
			description: 'x',
			input: z.object({}),
			scope: 'admin',
		});
		const result = await executeClientToolHandler(
			{ toolName: 'other', toolCallId: 'c7', input: {} },
			{ other: { definition, handler: () => 'should not run' } },
		);
		expect(result).toEqual({ errorText: 'Tool call failed' });
	});
});
