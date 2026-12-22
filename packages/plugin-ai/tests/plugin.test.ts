import { describe, expect, it } from 'vitest';
import { MockLanguageModelV4 } from 'ai/test';
import { z } from 'zod';
import { defineClientTool } from '@flexicms/ai';
import { defineTool } from '@flexicms/ai/server';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { aiPlugin, validateAiPluginOptions } from '../src/index';

function makeModel() {
	return new MockLanguageModelV4({
		doStream: async () => ({
			stream: new ReadableStream({
				start(controller) {
					controller.close();
				},
			}),
		}),
	});
}

function baseConfig(extra: Partial<FlexiCmsConfig> = {}): FlexiCmsConfig {
	return { collections: [], globals: [], ...extra } as FlexiCmsConfig;
}

describe('aiPlugin: configuración opt-in y descriptor', () => {
	it('devuelve el config intacto con enabled: false o sin asistentes', () => {
		const config = baseConfig();
		expect(aiPlugin({ enabled: false, assistants: { admin: { model: makeModel() } } })(config)).toBe(
			config,
		);
		expect(aiPlugin({})(config)).toBe(config);
		expect(aiPlugin({ assistants: {} })(config)).toBe(config);
	});

	it('registra descriptor admin.chat serializable y endpoint admin', () => {
		const model = makeModel();
		const result = aiPlugin({
			assistants: {
				admin: {
					model,
					instructions: 'Eres un asistente.',
					ui: { suggestions: ['Resume este documento'] },
				},
			},
		})(baseConfig());
		expect(result.admin?.chat).toEqual({
			apiVersion: 1,
			endpoint: '/api/admin/ai/chat',
			suggestions: ['Resume este documento'],
		});
		expect(JSON.stringify(result.admin?.chat)).not.toContain('Mock');
		expect(result.endpoints).toHaveLength(1);
		expect(result.endpoints?.[0]).toMatchObject({
			path: '/admin/ai/chat',
			method: 'post',
			custom: { plugin: 'ai', surface: 'admin' },
		});
		expect(typeof result.endpoints?.[0]?.handler).toBe('function');
	});

	it('respeta admin.ui.enabled: false (endpoint sin descriptor)', () => {
		const result = aiPlugin({
			assistants: {
				admin: { model: makeModel(), ui: { enabled: false } },
			},
		})(baseConfig());
		expect(result.admin?.chat).toBeUndefined();
		expect(result.endpoints?.[0]?.path).toBe('/admin/ai/chat');
	});

	it('registra site con endpoint configurable y sin descriptor admin', () => {
		const result = aiPlugin({
			assistants: {
				site: { model: makeModel() },
			},
		})(baseConfig());
		expect(result.admin?.chat).toBeUndefined();
		expect(result.endpoints?.[0]?.path).toBe('/ai/chat');

		const custom = aiPlugin({
			assistants: {
				site: { model: makeModel(), endpoint: '/api/ai/staff-chat' },
			},
		})(baseConfig());
		expect(custom.endpoints?.[0]?.path).toBe('/ai/staff-chat');
	});

	it('acepta tools de servidor y cliente compatibles con el scope', () => {
		const clientTool = defineClientTool({
			name: 'set_theme_colors',
			description: 'Cambia colores',
			input: z.object({ primary: z.string() }),
			scope: 'site',
		});
		const serverTool = defineTool({
			name: 'custom_read',
			description: 'Lee algo',
			input: z.object({}),
			scope: 'site',
			execute: () => ({ ok: true }),
		});
		expect(() =>
			aiPlugin({
				assistants: {
					site: { model: makeModel(), tools: [clientTool, serverTool] },
				},
			})(baseConfig()),
		).not.toThrow();
	});
});

describe('aiPlugin: validación con prefijo [flexicms:plugin-ai]', () => {
	it('rechaza opciones inválidas y modelo ausente', () => {
		expect(() => validateAiPluginOptions({ enabled: 'yes' as any })).toThrow(
			'[flexicms:plugin-ai]',
		);
		expect(() =>
			aiPlugin({ assistants: { admin: {} as any } })(baseConfig()),
		).toThrow(/\[flexicms:plugin-ai\].*model/);
		expect(() => aiPlugin({ enabled: true })(baseConfig())).toThrow(
			/\[flexicms:plugin-ai\].*al menos un asistente/,
		);
		expect(() => aiPlugin(null as any)(baseConfig())).toThrow('[flexicms:plugin-ai]');
	});

	it('rechaza scope incompatible y tools duplicadas o reservadas', () => {
		const siteTool = defineClientTool({
			name: 'site_action',
			description: 'Acción site',
			input: z.object({}),
			scope: 'site',
		});
		expect(() =>
			aiPlugin({ assistants: { admin: { model: makeModel(), tools: [siteTool] } } })(baseConfig()),
		).toThrow(/\[flexicms:plugin-ai\].*assistants\.admin/);

		const adminTool = defineClientTool({
			name: 'cms_action',
			description: 'Acción admin',
			input: z.object({}),
			scope: 'admin',
		});
		expect(() =>
			aiPlugin({
				assistants: { admin: { model: makeModel(), tools: [adminTool, adminTool] } },
			})(baseConfig()),
		).toThrow(/\[flexicms:plugin-ai\].*repetida/);

		const reserved = defineClientTool(
			{
				name: 'admin_set_form_fields',
				description: 'Reservada',
				input: z.object({}),
				scope: 'admin',
			},
			{ allowReserved: true },
		);
		expect(() =>
			aiPlugin({ assistants: { admin: { model: makeModel(), tools: [reserved] } } })(baseConfig()),
		).toThrow(/\[flexicms:plugin-ai\].*reservado/);
	});

	it('valida límites, historial y endpoint site', () => {
		expect(() =>
			aiPlugin({
				assistants: { admin: { model: makeModel(), limits: { maxSteps: 0 } } },
			})(baseConfig()),
		).toThrow(/\[flexicms:plugin-ai\].*maxSteps/);
		expect(() =>
			aiPlugin({
				assistants: { admin: { model: makeModel(), history: { visibility: 'team' as any } } },
			})(baseConfig()),
		).toThrow(/\[flexicms:plugin-ai\].*visibility/);
		expect(() =>
			aiPlugin({
				assistants: { admin: { model: makeModel(), history: { retentionDays: 0 } } },
			})(baseConfig()),
		).toThrow(/\[flexicms:plugin-ai\].*retentionDays/);
		expect(() =>
			aiPlugin({
				assistants: { site: { model: makeModel(), endpoint: '/chat' } },
			})(baseConfig()),
		).toThrow(/\[flexicms:plugin-ai\].*\/api\//);
	});

	it('detecta colisiones con endpoints existentes', () => {
		const config = baseConfig({
			endpoints: [
				{
					path: '/admin/ai/chat',
					method: 'post',
					handler: async () => new Response('ok'),
				},
			],
		});
		expect(() =>
			aiPlugin({ assistants: { admin: { model: makeModel() } } })(config),
		).toThrow(/\[flexicms:plugin-ai\].*Colisión/);
	});
});
