import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MockLanguageModelV4 } from 'ai/test';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';

const captured = vi.hoisted(() => [] as any[]);

vi.mock('@flexicms/ai/server', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@flexicms/ai/server')>();
	return {
		...actual,
		createChatHandler: (options: any) => {
			captured.push(options);
			return async () => new Response(null, { status: 200 });
		},
	};
});

import { aiPlugin } from '../src/index';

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
	return {
		name: 'test',
		collections: [
			{
				slug: 'posts',
				fields: [{ name: 'title', type: 'text' }],
				versions: { drafts: true },
			},
		],
		globals: [{ slug: 'settings', label: 'Settings', fields: [{ name: 'siteName', type: 'text' }] }],
		db: {} as any,
		...extra,
	} as FlexiCmsConfig;
}

beforeEach(() => {
	captured.length = 0;
});

describe('aiPlugin', () => {
	it('no hace nada con enabled: false o sin asistente admin', () => {
		const config = baseConfig();
		expect(aiPlugin({ enabled: false, assistants: { admin: { model: makeModel() } } })(config)).toBe(
			config,
		);
		expect(aiPlugin({})(config)).toBe(config);
		expect(aiPlugin({ assistants: {} })(config)).toBe(config);
	});

	it('escribe admin.chat con capabilities y no serializa contentTools ni defaults de widgets', () => {
		const result = aiPlugin({
			assistants: {
				admin: {
					model: makeModel(),
					instructions: 'Eres un asistente.',
					contentTools: { collections: ['posts'] },
				},
			},
		})(baseConfig());

		expect(result.admin?.chat).toEqual({
			apiVersion: 1,
			endpoint: '/api/admin/ai/chat',
			capabilities: { clientTools: true, adminContext: true },
		});
		expect(result.endpoints).toHaveLength(1);
		expect(result.endpoints?.[0]).toMatchObject({ path: '/admin/ai/chat', method: 'post' });
		expect(typeof result.endpoints?.[0]?.handler).toBe('function');
		const options = captured[0];
		expect(options.tools.content_find).toBeDefined();
		expect(options.tools.content_describe).toBeDefined();
		expect(options.tools.content_create).toBeUndefined();
		expect(options.contentFlowInstructions).toBe(true);
		expect(JSON.stringify(result.admin?.chat)).not.toContain('content_find');
	});

	it('contentTools.flowInstructions: false desactiva las instructions de flujo en el handler', () => {
		const result = aiPlugin({
			assistants: {
				admin: {
					model: makeModel(),
					contentTools: { flowInstructions: false },
				},
			},
		})(baseConfig());
		const options = captured[0];
		expect(options.contentFlowInstructions).toBe(false);
		expect(result.admin?.chat).toBeDefined();
	});

	it('contentTools: false desactiva las tools content_* y adminTools: false quita capabilities', () => {
		const result = aiPlugin({
			assistants: {
				admin: {
					model: makeModel(),
					contentTools: false,
					adminTools: false,
				},
			},
		})(baseConfig());
		expect(result.admin?.chat).toEqual({
			apiVersion: 1,
			endpoint: '/api/admin/ai/chat',
		});
		const options = captured[0];
		expect(Object.keys(options.tools ?? {})).toEqual([]);
		expect(options.getTools).toBeUndefined();
	});

	it('contentTools.write/delete se habilitan con aprobación; delete exige write', () => {
		const result = aiPlugin({
			assistants: {
				admin: {
					model: makeModel(),
					contentTools: { write: true, delete: true },
				},
			},
		})(baseConfig());
		expect(result.admin?.chat).toBeDefined();
		const tools = captured[0].tools;
		expect(tools.content_create.needsApproval).toBe(true);
		expect(tools.content_update.needsApproval).toBe(true);
		expect(tools.content_updateGlobal.needsApproval).toBe(true);
		expect(tools.content_delete.needsApproval).toBe(true);
		expect(() =>
			aiPlugin({
				assistants: { admin: { model: makeModel(), contentTools: { delete: true } } },
			})(baseConfig()),
		).toThrow(/\[flexicms:ai\].*write/);
	});

	it('valida scopes inexistentes, opciones inválidas y colisiones de names reservados', () => {
		expect(() =>
			aiPlugin({
				assistants: {
					admin: { model: makeModel(), contentTools: { collections: ['missing'] } },
				},
			})(baseConfig()),
		).toThrow(/\[flexicms:ai\].*contentTools.*inexistente/);
		expect(() =>
			aiPlugin({
				assistants: {
					admin: { model: makeModel(), contentTools: { nope: true } as any },
				},
			})(baseConfig()),
		).toThrow(/desconocida/);
		expect(() =>
			aiPlugin({
				assistants: {
					admin: {
						model: makeModel(),
						tools: { content_find: {} as any },
					},
				},
			})(baseConfig()),
		).toThrow(/reservado/);
		expect(() =>
			aiPlugin({
				assistants: {
					admin: {
						model: makeModel(),
						tools: { admin_navigate: {} as any },
					},
				},
			})(baseConfig()),
		).toThrow(/reservado/);
	});

	it('valida adminTools (planas, solo admin, false, claves desconocidas)', () => {
		expect(() =>
			aiPlugin({
				assistants: { admin: { model: makeModel(), adminTools: { nope: true } as any } },
			})(baseConfig()),
		).toThrow(/\[flexicms:ai\].*adminTools/);
		expect(() =>
			aiPlugin({
				assistants: {
					admin: { model: makeModel(), adminTools: { navigate: 'yes' } as any },
				},
			})(baseConfig()),
		).toThrow(/boolean/);
		expect(() =>
			aiPlugin({
				assistants: {
					site: { model: makeModel(), adminTools: false },
				},
			})(baseConfig()),
		).toThrow(/assistants\.site/);
	});

	it('getTools solo anuncia admin_* con contexto/puente del host', () => {
		aiPlugin({
			assistants: { admin: { model: makeModel() } },
		})(baseConfig());
		const options = captured[0];
		expect(typeof options.getTools).toBe('function');
		const noContext = options.getTools({
			body: { messages: [], context: {} },
			request: {} as any,
			runtime: {},
		});
		expect(Object.keys(noContext ?? {})).toEqual([]);
		const withForm = options.getTools({
			body: { messages: [], context: { formMounted: true } },
			request: {} as any,
			runtime: {},
		});
		expect(Object.keys(withForm).sort()).toEqual([
			'admin_read_form_fields',
			'admin_set_form_fields',
		]);
		const all = options.getTools({
			body: {
				messages: [],
				context: {
					formMounted: true,
					viewContext: true,
					navigation: true,
					previewAvailable: true,
				},
			},
			request: {} as any,
			runtime: {},
		});
		expect(Object.keys(all).sort()).toEqual([
			'admin_navigate',
			'admin_open_preview',
			'admin_read_form_fields',
			'admin_read_view_context',
			'admin_set_form_fields',
		]);
	});
});
