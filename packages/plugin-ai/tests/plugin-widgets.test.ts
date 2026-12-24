import { beforeEach, describe, expect, it, vi } from 'vitest';
import { tool } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { z } from 'zod';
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

import { resolveFlexiTools } from '@flexicms/ai/server';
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

function makeWeatherTool(options: { own?: boolean } = {}) {
	return tool({
		description: 'Weather tool.',
		inputSchema: z.object({ cities: z.array(z.string()) }),
		execute: async ({ cities }: { cities: string[] }) =>
			cities.map((city: string) => ({ city, temperature: 21 })),
		...(options.own
			? { toModelOutput: () => ({ type: 'text' as const, value: 'WEATHER OWN' }) }
			: {}),
	} as any);
}

function baseConfig(): FlexiCmsConfig {
	return {
		name: 'test',
		collections: [
			{
				slug: 'posts',
				fields: [
					{ name: 'title', type: 'text' },
					{ name: 'hidden', type: 'text', hidden: true },
				],
				versions: { drafts: true },
			},
		],
		globals: [{ slug: 'settings', label: 'Settings', fields: [{ name: 'siteName', type: 'text' }] }],
		db: {} as any,
	} as FlexiCmsConfig;
}

beforeEach(() => {
	captured.length = 0;
});

describe('aiPlugin toolWidgets, responseInstructions y modelOutput', () => {
	it('añade instrucciones por defecto de built-ins sin serializarlas en el descriptor', async () => {
		const result = aiPlugin({
			assistants: {
				admin: {
					model: makeModel(),
					instructions: 'Eres un asistente.',
					contentTools: { collections: ['posts'], globals: [] },
				},
			},
		})(baseConfig());
		expect(result.admin?.chat).toEqual({
			apiVersion: 1,
			endpoint: '/api/admin/ai/chat',
			capabilities: { clientTools: true, adminContext: true },
		});
		const options = captured[0];
		expect(options.instructions).toContain('Eres un asistente.');
		expect(options.instructions).toContain('list of documents is already shown');
		expect(options.instructions).toContain('content schema');
	});

	it('renombra instructions → responseInstructions con error de migración claro', () => {
		expect(() =>
			aiPlugin({
				assistants: {
					admin: {
						model: makeModel(),
						tools: { weather: makeWeatherTool() },
						toolWidgets: {
							weather: {
								component: '/src/ai/widgets/WeatherWidget.svelte',
								instructions: 'Viejo.',
							} as any,
						},
					},
				},
			})(baseConfig()),
		).toThrow(/responseInstructions/);
	});

	it('custom tool: component obligatorio y modelOutput full (default) no envuelve la tool', async () => {
		const weather = makeWeatherTool();
		const result = aiPlugin({
			assistants: {
				admin: {
					model: makeModel(),
					tools: { weather },
					toolWidgets: { weather: '/src/ai/widgets/WeatherWidget.svelte' },
				},
			},
		})(baseConfig());
		expect(result.admin?.chat).toMatchObject({
			toolWidgets: { weather: '/src/ai/widgets/WeatherWidget.svelte' },
		});
		const options = captured[0];
		expect(options.tools.weather).toBe(weather);
		expect(options.instructions).toContain('do not repeat');
		expect(() =>
			aiPlugin({
				assistants: {
					admin: {
						model: makeModel(),
						tools: { weather },
						toolWidgets: { weather: { responseInstructions: 'Solo instrucción.' } } as any,
					},
				},
			})(baseConfig()),
		).toThrow(/component es obligatorio/);
	});

	it('custom tool con modelOutput confirmation envuelve e ignora toModelOutput propio', async () => {
		const weather = makeWeatherTool({ own: true });
		aiPlugin({
			assistants: {
				admin: {
					model: makeModel(),
					tools: { weather },
					toolWidgets: {
						weather: {
							component: '/src/ai/widgets/WeatherWidget.svelte',
							responseInstructions: 'Confirma brevemente.',
							modelOutput: 'confirmation',
						},
					},
				},
			},
		})(baseConfig());
		const options = captured[0];
		expect(options.tools.weather).not.toBe(weather);
		expect(options.instructions).toContain('Confirma brevemente.');
		const output = await options.tools.weather.toModelOutput({
			toolCallId: 'call-1',
			input: { cities: ['Girona'] },
			output: [{ city: 'Girona', temperature: 21 }],
		});
		expect(output).toEqual({
			type: 'text',
			value: expect.stringContaining('Confirma brevemente.'),
		});
		expect(output.value).not.toContain('Girona');
	});

	it('built-in con override solo responseInstructions/modelOutput conserva widget por defecto', async () => {
		const result = aiPlugin({
			assistants: {
				admin: {
					model: makeModel(),
					contentTools: { collections: ['posts'], globals: [] },
					toolWidgets: {
						content_find: {
							responseInstructions: 'Menciona solo el título más relevante.',
						},
					},
				},
			},
		})(baseConfig());
		expect(result.admin?.chat?.toolWidgets).toBeUndefined();
		const options = captured[0];
		expect(options.instructions).toContain('Menciona solo el título más relevante.');
		expect(options.instructions).not.toContain('list of documents is already shown');
		const modelOut = await options.tools.content_find.toModelOutput({
			toolCallId: 'call-1',
			input: { collection: 'posts' },
			output: { docs: [{ id: 'p1' }], totalDocs: 1, limit: 10, page: 1, totalPages: 1, extra: 1 },
		});
		expect(modelOut).toEqual({
			type: 'json',
			value: { docs: [{ id: 'p1' }], totalDocs: 1, limit: 10, page: 1, totalPages: 1 },
		});
	});

	it('built-in con string/{component} sustituye solo el componente y conserva instrucción/modelOutput default', () => {
		const result = aiPlugin({
			assistants: {
				admin: {
					model: makeModel(),
					contentTools: { collections: ['posts'], globals: [] },
					toolWidgets: {
						content_find: '/src/CustomFind.svelte',
						content_count: { component: '/src/CustomCount.svelte' },
					},
				},
			},
		})(baseConfig());
		expect(result.admin?.chat?.toolWidgets).toEqual({
			content_find: '/src/CustomFind.svelte',
			content_count: '/src/CustomCount.svelte',
		});
		const options = captured[0];
		expect(options.instructions).toContain('list of documents is already shown');
		expect(options.instructions).toContain('count is already shown');
	});

	it('built-in con modelOutput confirmation ignora su toModelOutput propio y no envía datos', async () => {
		aiPlugin({
			assistants: {
				admin: {
					model: makeModel(),
					contentTools: { collections: ['posts'], globals: [] },
					toolWidgets: {
						content_find: { modelOutput: 'confirmation' },
					},
				},
			},
		})(baseConfig());
		const options = captured[0];
		const resolved = resolveFlexiTools({ content_find: options.tools.content_find }, {
			flexicms: {} as any,
			source: 'admin-chat',
		})!;
		const output = await resolved.content_find.toModelOutput!({
			toolCallId: 'call-1',
			input: { collection: 'posts' },
			output: { docs: [{ id: 'secret-doc' }], totalDocs: 1, limit: 10, page: 1, totalPages: 1 },
		});
		expect(output).toEqual({
			type: 'text',
			value: expect.stringContaining('already shown'),
		});
		expect((output as { value: string }).value).not.toContain('secret-doc');
	});

	it('toolWidgets.<builtin>: false desactiva widget/instrucción/confirmación pero conserva su toModelOutput', async () => {
		const result = aiPlugin({
			assistants: {
				admin: {
					model: makeModel(),
					contentTools: { collections: ['posts'], globals: [] },
					toolWidgets: {
						content_find: false,
						content_count: { component: '/src/C.svelte', modelOutput: 'confirmation' },
					},
				},
			},
		})(baseConfig());
		expect(result.admin?.chat?.disabledToolWidgets).toEqual(['content_find']);
		const options = captured[0];
		expect(options.instructions).not.toContain('list of documents is already shown');
		const resolved = resolveFlexiTools({ content_find: options.tools.content_find }, {
			flexicms: {} as any,
			source: 'admin-chat',
		})!;
		const modelOut = await resolved.content_find.toModelOutput!({
			toolCallId: 'call-1',
			input: { collection: 'posts' },
			output: { docs: [{ id: 'p1' }], totalDocs: 1, limit: 10, page: 1, totalPages: 1 },
		});
		expect(modelOut).toEqual({
			type: 'json',
			value: { docs: [{ id: 'p1' }], totalDocs: 1, limit: 10, page: 1, totalPages: 1 },
		});
	});

	it('valida keys de toolWidgets (built-in deshabilitada, tool desconocida, opciones)', () => {
		expect(() =>
			aiPlugin({
				assistants: {
					admin: {
						model: makeModel(),
						contentTools: false,
						toolWidgets: { content_find: '/src/W.svelte' },
					},
				},
			})(baseConfig()),
		).toThrow(/no está habilitada/);
		expect(() =>
			aiPlugin({
				assistants: {
					admin: {
						model: makeModel(),
						toolWidgets: { wheather: '/src/W.svelte' },
					},
				},
			})(baseConfig()),
		).toThrow(/toolWidgets\.wheather/);
		expect(() =>
			aiPlugin({
				assistants: {
					admin: {
						model: makeModel(),
						contentTools: { collections: ['posts'] },
						toolWidgets: { content_find: { modelOutput: 'raw' as any } },
					},
				},
			})(baseConfig()),
		).toThrow(/modelOutput/);
		expect(() =>
			aiPlugin({
				assistants: {
					admin: {
						model: makeModel(),
						contentTools: { collections: ['posts'] },
						toolWidgets: { content_find: { component: '' } },
					},
				},
			})(baseConfig()),
		).toThrow(/component/);
	});
});
