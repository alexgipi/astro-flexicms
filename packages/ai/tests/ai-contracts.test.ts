import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
	AI_API_VERSION,
	AI_DEFAULTS,
	assertToolScopeCompatibility,
	defineClientTool,
	isCompatibleAdminChatDescriptor,
	normalizeAiEndpoint,
	resolveAiLimits,
} from '../src/index';
import { AiToolError, defineTool } from '../src/server/index';

describe('defineClientTool y contratos isomorfos', () => {
	it('crea una definición de client tool congelada con schema Zod y scope', () => {
		const tool = defineClientTool({
			name: 'set_theme_colors',
			description: 'Cambia los colores del tema',
			input: z.object({ primary: z.string() }),
			scope: 'site',
		});
		expect(tool.kind).toBe('client');
		expect(tool.name).toBe('set_theme_colors');
		expect(tool.scope).toBe('site');
		expect(Object.isFrozen(tool)).toBe(true);
		expect(tool.input.safeParse({ primary: '#000' }).success).toBe(true);
		expect(tool.input.safeParse({}).success).toBe(false);
	});

	it('rechaza nombres inválidos, reservados, descripciones vacías y schemas no Zod', () => {
		expect(() =>
			defineClientTool({
				name: 'bad name',
				description: 'x',
				input: z.object({}),
				scope: 'admin',
			}),
		).toThrow('[flexicms:ai]');
		expect(() =>
			defineClientTool({
				name: 'admin_set_form_fields',
				description: 'x',
				input: z.object({}),
				scope: 'admin',
			}),
		).toThrow(/reservado/);
		expect(() =>
			defineClientTool({
				name: 'valid_name',
				description: '   ',
				input: z.object({}),
				scope: 'admin',
			}),
		).toThrow('[flexicms:ai]');
		expect(() =>
			defineClientTool({
				name: 'valid_name',
				description: 'x',
				input: {} as any,
				scope: 'admin',
			}),
		).toThrow(/schema Zod/);
		expect(() =>
			defineClientTool({
				name: 'valid_name',
				description: 'x',
				input: z.object({}),
				scope: 'other' as any,
			}),
		).toThrow(/scope inválido/);
	});

	it('valida compatibilidad de scope entre perfil y tool', () => {
		expect(() =>
			assertToolScopeCompatibility({ name: 'set_theme_colors', scope: 'site' }, 'admin'),
		).toThrow(/assistants\.admin/);
		expect(() =>
			assertToolScopeCompatibility({ name: 'admin_set_form_fields', scope: 'admin' }, 'site'),
		).toThrow(/assistants\.site/);
		expect(() =>
			assertToolScopeCompatibility({ name: 'admin_set_form_fields', scope: 'admin' }, 'admin'),
		).not.toThrow();
	});

	it('valida el descriptor admin.chat y normaliza endpoints', () => {
		expect(
			isCompatibleAdminChatDescriptor({
				apiVersion: AI_API_VERSION,
				endpoint: '/api/admin/ai/chat',
				suggestions: ['Resume este documento'],
			}),
		).toBe(true);
		expect(isCompatibleAdminChatDescriptor({ apiVersion: 2, endpoint: '/api/admin/ai/chat' })).toBe(
			false,
		);
		expect(isCompatibleAdminChatDescriptor({ apiVersion: 1, endpoint: '' })).toBe(false);
		expect(isCompatibleAdminChatDescriptor({ apiVersion: 1, endpoint: '/api/ai/chat', suggestions: [1] })).toBe(
			false,
		);
		expect(normalizeAiEndpoint('/api//ai/chat')).toBe('/api/ai/chat');
		expect(() => normalizeAiEndpoint('//api/ai/chat')).toThrow(/empiece con/);
		expect(() => normalizeAiEndpoint('/')).toThrow(/ruta raíz/);
		expect(() => normalizeAiEndpoint('api/chat')).toThrow(/empiece con/);
	});

	it('resuelve límites con defaults y rechaza valores no positivos', () => {
		expect(resolveAiLimits()).toEqual({
			maxSteps: AI_DEFAULTS.maxSteps,
			requestsPerMinute: AI_DEFAULTS.requestsPerMinute,
			maxInputChars: AI_DEFAULTS.maxInputChars,
		});
		expect(resolveAiLimits({ maxSteps: 2 })).toMatchObject({ maxSteps: 2 });
		expect(() => resolveAiLimits({ maxSteps: 0 })).toThrow(/maxSteps/);
		expect(() => resolveAiLimits({ maxInputChars: -1 })).toThrow(/maxInputChars/);
	});
});

describe('defineTool de servidor', () => {
	it('envuelve tool() del AI SDK y pasa input/contexto de sesión', async () => {
		const seen: Array<Record<string, unknown>> = [];
		const definition = defineTool({
			name: 'lookup_user',
			description: 'Busca un usuario',
			input: z.object({ id: z.string() }),
			scope: 'admin',
			requiresApproval: true,
			execute: ({ input, flexicms, req, user, toolCallId }) => {
				seen.push({ input, flexicms, req, user, toolCallId });
				return { name: `user:${input.id}` };
			},
		});
		expect(definition.kind).toBe('server');
		expect(definition.requiresApproval).toBe(true);
		expect(typeof definition.toSdkTool).toBe('function');

		const flexicms = { marker: 'instance' } as any;
		const req = { marker: 'req' } as any;
		const sdkTool = definition.toSdkTool({
			flexicms,
			req,
			user: { id: 'admin-1' },
		}) as any;
		const produced = await sdkTool.execute(
			{ id: '42' },
			{ toolCallId: 'call-1', messages: [] },
		);
		expect(produced).toEqual({ name: 'user:42' });
		expect(seen[0]).toMatchObject({
			input: { id: '42' },
			flexicms,
			req,
			user: { id: 'admin-1' },
			toolCallId: 'call-1',
		});
	});

	it('pasa toModelOutput al SDK para compactar lo que ve el modelo (R13.4)', async () => {
		const definition = defineTool({
			name: 'lookup_compact',
			description: 'Devuelve un resultado compacto al modelo',
			input: z.object({ id: z.string() }),
			scope: 'admin',
			execute: ({ input }) => ({ id: input.id, huge: 'x'.repeat(100) }),
			toModelOutput: ({ input, output }) => ({
				type: 'text',
				value: `id=${input.id};len=${(output as { huge: string }).huge.length}`,
			}),
		});
		const sdkTool = definition.toSdkTool({
			flexicms: {} as any,
			req: {} as any,
			user: null,
		}) as any;
		expect(typeof sdkTool.toModelOutput).toBe('function');
		expect(
			await sdkTool.toModelOutput({
				toolCallId: 'call-1',
				input: { id: '42' },
				output: { id: '42', huge: 'x'.repeat(100) },
			}),
		).toEqual({ type: 'text', value: 'id=42;len=100' });

		expect(() =>
			defineTool({
				name: 'bad_model_output',
				description: 'x',
				input: z.object({}),
				scope: 'admin',
				execute: () => ({}),
				toModelOutput: 'nope' as any,
			}),
		).toThrow(/toModelOutput/);
	});

	it('enmascara errores desconocidos y conserva AiToolError controlados', async () => {
		const failing = defineTool({
			name: 'explode',
			description: 'Falla',
			input: z.object({}),
			scope: 'admin',
			execute: () => {
				throw new Error('secret connection string postgres://x');
			},
		});
		const sdkFailing = failing.toSdkTool({ flexicms: {} as any, req: {} as any, user: null }) as any;
		await expect(sdkFailing.execute({}, { toolCallId: 'c1', messages: [] })).rejects.toThrow(
			'Tool execution failed',
		);

		const safe = defineTool({
			name: 'validate_path',
			description: 'Falla con error seguro',
			input: z.object({}),
			scope: 'admin',
			execute: () => {
				throw new AiToolError('Unknown path "foo.bar"');
			},
		});
		const sdkSafe = safe.toSdkTool({ flexicms: {} as any, req: {} as any, user: null }) as any;
		await expect(sdkSafe.execute({}, { toolCallId: 'c2', messages: [] })).rejects.toThrow(
			'Unknown path "foo.bar"',
		);
	});

	it('rechaza opciones inválidas de defineTool', () => {
		expect(() =>
			defineTool({
				name: 'xd',
				description: 'x',
				input: z.object({}),
				scope: 'admin',
				execute: 'nope' as any,
			}),
		).toThrow(/execute/);
		expect(() =>
			defineTool({
				name: 'xd',
				description: 'x',
				input: z.object({}),
				scope: 'admin',
				requiresApproval: 'yes' as any,
				execute: () => null,
			}),
		).toThrow(/requiresApproval/);
	});
});
