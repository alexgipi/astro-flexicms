import { describe, expect, it } from 'vitest';
import { executeClientToolHandler } from '../src/client-tools';

const definition = {
	name: 'admin_read_form_fields',
	input: {
		safeParse: (value: unknown) =>
			value && typeof value === 'object' && Array.isArray((value as { paths?: unknown }).paths)
				? { success: true as const, data: value as { paths: string[] } }
				: { success: false as const },
	},
};

describe('executeClientToolHandler', () => {
	it('valida el input y devuelve el output del handler', async () => {
		const result = await executeClientToolHandler(
			{ toolName: 'admin_read_form_fields', toolCallId: 'c1', input: { paths: ['title'] } },
			{
				admin_read_form_fields: {
					definition,
					handler: async (input) => ({ read: input.paths }),
				},
			},
		);
		expect(result).toEqual({ output: { read: ['title'] } });
	});

	it('devuelve errores controlados sin stack para input inválido, tool ausente o excepción', async () => {
		expect(
			await executeClientToolHandler(
				{ toolName: 'admin_read_form_fields', toolCallId: 'c1', input: {} },
				{ admin_read_form_fields: { definition, handler: async () => ({}) } },
			),
		).toEqual({ errorText: 'Invalid tool input.' });

		expect(
			await executeClientToolHandler(
				{ toolName: 'missing', toolCallId: 'c1', input: {} },
				{},
			),
		).toEqual({ errorText: 'Tool is not available in this client.' });

		expect(
			await executeClientToolHandler(
				{ toolName: 'admin_read_form_fields', toolCallId: 'c1', input: { paths: [] } },
				{
					admin_read_form_fields: {
						definition,
						handler: async () => {
							throw new Error('internal secret stack');
						},
					},
				},
			),
		).toEqual({ errorText: 'Tool call failed' });

		const safe = new Error('No document form is currently open.');
		(safe as Error & { safe?: boolean }).safe = true;
		expect(
			await executeClientToolHandler(
				{ toolName: 'admin_read_form_fields', toolCallId: 'c1', input: { paths: ['a'] } },
				{
					admin_read_form_fields: {
						definition,
						handler: async () => {
							throw safe;
						},
					},
				},
			),
		).toEqual({ errorText: 'No document form is currently open.' });
	});
});
