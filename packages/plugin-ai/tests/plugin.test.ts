import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MockLanguageModelV4 } from 'ai/test';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { toNestedFieldMeta } from '@flexicms/core/admin/form-meta';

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
			'admin_richtext_propose',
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
			'admin_richtext_propose',
			'admin_set_form_fields',
		]);
	});

	it('proposeRichText: false desactiva admin_richtext_propose sin afectar al resto', () => {
		aiPlugin({
			assistants: {
				admin: { model: makeModel(), adminTools: { proposeRichText: false } },
			},
		})(baseConfig());
		const options = captured[0];
		const tools = options.getTools({
			body: { messages: [], context: { formMounted: true } },
			request: {} as any,
			runtime: {},
		});
		expect(tools).not.toHaveProperty('admin_richtext_propose');
		expect(tools).toHaveProperty('admin_read_form_fields');
	});

	it('fieldAi registra /admin/ai/field, adjunta descriptor saneado y valida la config', async () => {
		const config = baseConfig({
			collections: [
				{
					slug: 'posts',
					fields: [
						{ name: 'title', type: 'text' },
						{
							name: 'rich_body',
							type: 'richText',
							ai: { enabled: true, instructions: 'FIELD_INSTRUCTIONS' },
						},
					],
				},
			],
		});
		const result = aiPlugin({
			assistants: { admin: { model: makeModel() } },
			fieldAi: {
				enabled: true,
				instructions: 'GLOBAL',
				actions: {
					rewrite: { instructions: 'SECRET_REWRITE' },
				},
			},
		})(config);
		expect(result.endpoints?.map((endpoint) => `${endpoint.method} ${endpoint.path}`)).toEqual([
			'post /admin/ai/chat',
			'post /admin/ai/field',
		]);
		const meta = await toNestedFieldMeta(result.collections[0].fields[0], result);
		expect(meta.ai?.actions.map((action) => action.id)).toContain('rewrite');
		expect(JSON.stringify(meta.ai)).not.toContain('SECRET_REWRITE');
		expect(JSON.stringify(meta.ai)).not.toContain('GLOBAL');
		const richMeta = await toNestedFieldMeta(result.collections[0].fields[1], result);
		expect(richMeta.ai?.actions.map((action) => action.id)).toContain('continue');
		expect(JSON.stringify(richMeta.ai)).not.toContain('FIELD_INSTRUCTIONS');

		// Validación de config global/campo.
		expect(() =>
			aiPlugin({
				assistants: { admin: { model: makeModel() } },
				fieldAi: { context: () => ({}) } as any,
			})(baseConfig()),
		).toThrow(/context.*campo/);
		expect(() =>
			aiPlugin({
				assistants: { admin: { model: makeModel() } },
				fieldAi: { unknown: true } as any,
			})(baseConfig()),
		).toThrow(/desconocida/);
		expect(() =>
			aiPlugin({
				assistants: { admin: { model: makeModel() } },
				fieldAi: {
					actions: {
						bad: { label: 'Bad', scopes: ['field'] } as any,
					},
				},
			})(baseConfig()),
		).toThrow(/prompt o run/);

		// fieldAi: false desactiva el endpoint y los descriptores.
		const disabled = aiPlugin({
			assistants: { admin: { model: makeModel() } },
			fieldAi: false,
		})(baseConfig());
		expect(disabled.endpoints?.map((endpoint) => endpoint.path)).toEqual(['/admin/ai/chat']);

		// Sin assistant Admin no rompe y no registra endpoint; la forma se valida.
		const withoutAdmin = aiPlugin({
			fieldAi: { enabled: true },
		})(baseConfig());
		expect(withoutAdmin.endpoints ?? []).toHaveLength(0);
		expect(() =>
			aiPlugin({
				fieldAi: { nope: true } as any,
			})(baseConfig()),
		).toThrow(/desconocida/);
	});
});
