import { describe, expect, it } from 'vitest';
import { MockLanguageModelV4 } from 'ai/test';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { toNestedFieldMeta } from '@flexicms/core/admin/form-meta';
import { FIELD_AI_DESCRIPTOR_SYMBOL } from '@flexicms/core/admin/field-ai-meta';
import {
	compileFieldAiConfig,
	createAdminTools,
	type FieldAiOptions,
} from '../src/server/index';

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

function makeConfig(): FlexiCmsConfig & { collections: any[]; globals: any[] } {
	return {
		name: 'test',
		collections: [
			{
				slug: 'pages',
				fields: [
					{ name: 'title', type: 'text', localized: true },
					{ name: 'body', type: 'textarea' },
					{
						name: 'rich_body',
						type: 'richText',
						blocks: [
							{
								slug: 'richContent',
								fields: [{ name: 'content', type: 'textarea', required: true }],
							},
						],
					},
					{
						name: 'seo',
						type: 'group',
						fields: [
							{ name: 'description', type: 'text' },
							{ name: 'tags', type: 'select', options: [{ label: 'A', value: 'a' }] },
						],
					},
					{
						name: 'sections',
						type: 'blocks',
						blocks: [
							{
								slug: 'hero',
								fields: [{ name: 'heading', type: 'text' }],
							},
						],
					},
					{
						name: 'gallery',
						type: 'array',
						fields: [{ name: 'caption', type: 'text', ai: { enabled: true, instructions: 'Captions' } }],
					},
				],
			},
		],
		globals: [
			{
				slug: 'settings',
				label: 'Settings',
				fields: [{ name: 'siteName', type: 'text' }],
			},
		],
		db: {} as any,
	} as any;
}

describe('field-ai config: validación y compilación', () => {
	it('rechaza context global, claves desconocidas y formas inválidas', () => {
		const model = makeModel();
		const config = makeConfig();
		expect(() =>
			compileFieldAiConfig({
				config,
				fieldAi: { context: () => ({}) } as any,
				assistantModel: model,
			}),
		).toThrow(/context.*campo/);
		expect(() =>
			compileFieldAiConfig({
				config,
				fieldAi: { nope: true } as any,
				assistantModel: model,
			}),
		).toThrow(/desconocida/);
		expect(() =>
			compileFieldAiConfig({
				config,
				fieldAi: { enabled: 'yes' } as any,
				assistantModel: model,
			}),
		).toThrow(/enabled.*boolean/);
		expect(() =>
			compileFieldAiConfig({
				config,
				fieldAi: { actions: { rewrite: { prompt: 'x' } } } as any,
				assistantModel: model,
			}),
		).toThrow(/reservado/);
		expect(() =>
			compileFieldAiConfig({
				config: {
					...config,
					collections: [
						{
							slug: 'pages',
							fields: [
								{
									name: 'title',
									type: 'text',
									ai: { actions: { custom: { label: 'x', scopes: ['field'] } } },
								},
							],
						},
					],
				} as any,
				fieldAi: { enabled: true } as FieldAiOptions,
				assistantModel: model,
			}),
		).toThrow(/prompt o run/);
		expect(() =>
			compileFieldAiConfig({
				config: {
					...config,
					collections: [
						{
							slug: 'pages',
							fields: [
								{
									name: 'title',
									type: 'text',
									ai: { actions: { custom: { label: 'x', scopes: ['selection'], prompt: 'x' } } },
								},
							],
						},
					],
				} as any,
				fieldAi: { enabled: true },
				assistantModel: model,
			}),
		).toThrow(/scope.*soportado/);
	});

	it('activa built-ins por defecto en text/textarea/richText y respeta ai: false / fieldAi: false', () => {
		const model = makeModel();
		const config = makeConfig();
		const registry = compileFieldAiConfig({
			config,
			fieldAi: { enabled: true },
			assistantModel: model,
		})!;
		const title = registry.resolve({ kind: 'collection', slug: 'pages' }, 'title')!;
		expect(title.actions.map((action) => action.id)).toEqual([
			'rewrite',
			'improve',
			'shorten',
			'expand',
			'proofread',
			'translate',
			'ask',
		]);
		const rich = registry.resolve({ kind: 'collection', slug: 'pages' }, 'rich_body')!;
		expect(rich.actions.map((action) => action.id)).toContain('continue');
		expect(rich.actions.find((action) => action.id === 'continue')?.scopes).toEqual([
			'selection',
			'node',
		]);
		const blocks = registry.resolve({ kind: 'collection', slug: 'pages' }, 'sections')!;
		expect(blocks).toBeUndefined();
		// array con ai en un campo anidado (opt-in por campo si no hay global).
		expect(compileFieldAiConfig({ config, fieldAi: false, assistantModel: model })).toBeNull();

		// Sin fieldAi global, un campo con ai objeto es opt-in.
		const config2 = makeConfig();
		config2.collections[0].fields[0] = {
			name: 'title',
			type: 'text',
			ai: { enabled: true },
		};
		const registry2 = compileFieldAiConfig({ config: config2, assistantModel: model })!;
		expect(registry2.resolve({ kind: 'collection', slug: 'pages' }, 'title')).toBeDefined();
		expect(registry2.resolve({ kind: 'collection', slug: 'pages' }, 'body')).toBeUndefined();
	});

	it('compila el descriptor saneado en FormFieldMeta y no filtra modelo/prompt/tools/run', async () => {
		const model = makeModel();
		const config = makeConfig();
		const secretPrompt = 'SECRET_PROMPT_MARKER';
		compileFieldAiConfig({
			config,
			fieldAi: {
				enabled: true,
				instructions: 'GLOBAL_MARKER',
				model,
				actions: {
					rewrite: { instructions: secretPrompt },
					myAction: {
						label: { en: 'Custom', es: 'Custom ES' },
						description: 'Custom description',
						icon: 'sparkles',
						scopes: ['field'],
						input: [
							{
								name: 'tone',
								type: 'select',
								label: 'Tone',
								required: true,
								options: [{ label: 'Formal', value: 'formal' }],
							},
						],
						prompt: 'Use {{input}}',
						run: undefined,
					},
				},
			},
			assistantModel: model,
		})!;
		const titleField = config.collections[0].fields[0];
		expect((titleField as any)[FIELD_AI_DESCRIPTOR_SYMBOL]).toBeDefined();
		const meta = await toNestedFieldMeta(titleField, config);
		expect(meta.ai?.actions.map((action) => action.id)).toContain('rewrite');
		expect(meta.ai?.actions.map((action) => action.id)).toContain('myAction');
		const serialized = JSON.stringify(meta.ai);
		expect(serialized).not.toContain(secretPrompt);
		expect(serialized).not.toContain('GLOBAL_MARKER');
		expect(serialized).not.toContain('"model"');
		expect(serialized).not.toContain('Use {{input}}');
		expect(serialized).not.toContain('"prompt":"');
		expect(serialized).not.toContain('"run"');
		expect(meta.ai?.actions.find((action) => action.id === 'myAction')).toMatchObject({
			label: { en: 'Custom', es: 'Custom ES' },
			icon: 'sparkles',
			scopes: ['field'],
			input: [
				{
					name: 'tone',
					type: 'select',
					label: 'Tone',
					required: true,
					options: [{ label: 'Formal', value: 'formal' }],
				},
			],
		});
		// Los campos sin acciones no llevan descriptor.
		const blocksMeta = await toNestedFieldMeta(config.collections[0].fields[4], config);
		expect(blocksMeta.ai).toBeUndefined();
	});

	it('valida acciones anidadas (array/group/blocks) y campos no soportados', () => {
		const model = makeModel();
		const bad = {
			...makeConfig(),
			collections: [
				{
					slug: 'pages',
					fields: [
						{
							name: 'seo',
							type: 'group',
							fields: [
								{
									name: 'description',
									type: 'text',
									ai: { actions: { bad: { label: 'Bad', scopes: ['node'], prompt: 'x' } } },
								},
							],
						},
					],
				},
			],
		} as any;
		expect(() =>
			compileFieldAiConfig({ config: bad, fieldAi: { enabled: true }, assistantModel: model }),
		).toThrow(/pages\.seo\.description\.ai\.actions\.bad/);

		// Built-in deshabilitado y action custom por run-only sin modelo.
		const config = {
			...makeConfig(),
			collections: [
				{
					slug: 'pages',
					fields: [
						{
							name: 'title',
							type: 'text',
							ai: {
								enabled: true,
								actions: {
									shorten: false,
									slugify: {
										label: 'Slugify',
										scopes: ['field'],
										run: (ctx: any) => ({
											kind: 'replace',
											text: String(ctx.target?.value ?? ''),
										}),
									},
								},
							},
						},
					],
				},
			],
		} as any;
		const registry = compileFieldAiConfig({
			config,
			assistantModel: model,
		})!;
		const title = registry.resolve({ kind: 'collection', slug: 'pages' }, 'title')!;
		expect(title.actions.map((action) => action.id)).not.toContain('shorten');
		expect(title.actions.map((action) => action.id)).toContain('slugify');
	});

	it('resuelve modelo field→action→global→assistant y falla si falta', () => {
		const assistant = makeModel();
		const globalModel = makeModel();
		const actionModel = makeModel();
		const fieldModel = makeModel();
		const config = {
			...makeConfig(),
			collections: [
				{
					slug: 'pages',
					fields: [
						{
							name: 'title',
							type: 'text',
							ai: {
								model: fieldModel,
								actions: { ask: { model: actionModel } },
							},
						},
					],
				},
			],
		} as any;
		const registry = compileFieldAiConfig({
			config,
			fieldAi: { enabled: true, model: globalModel },
			assistantModel: assistant,
		})!;
		const title = registry.resolve({ kind: 'collection', slug: 'pages' }, 'title')!;
		expect(title.actions.find((action) => action.id === 'ask')?.model).toBe(fieldModel);
		expect(title.actions.find((action) => action.id === 'rewrite')?.model).toBe(fieldModel);

		const config2 = {
			...makeConfig(),
			collections: [
				{
					slug: 'pages',
					fields: [
						{
							name: 'title',
							type: 'text',
							ai: { actions: { ask: { model: actionModel } } },
						},
					],
				},
			],
		} as any;
		const registry2 = compileFieldAiConfig({
			config: config2,
			fieldAi: { enabled: true, model: globalModel },
			assistantModel: assistant,
		})!;
		expect(
			registry2.resolve({ kind: 'collection', slug: 'pages' }, 'title')!.actions.find(
				(action) => action.id === 'ask',
			)?.model,
		).toBe(actionModel);
		expect(
			registry2.resolve({ kind: 'collection', slug: 'pages' }, 'title')!.actions.find(
				(action) => action.id === 'rewrite',
			)?.model,
		).toBe(globalModel);
	});

	it('falla si una acción basada en modelo queda activa sin modelo resoluble', () => {
		const config = makeConfig();
		expect(() =>
			compileFieldAiConfig({
				config,
				fieldAi: { enabled: true },
			}),
		).toThrow(/requiere un modelo/);
	});

	it('translate usa las opciones de locales de contenido', () => {
		const model = makeModel();
		const config = {
			...makeConfig(),
			localization: {
				locales: ['en', { code: 'es', label: 'Español' }],
				defaultLocale: 'en',
			},
		} as any;
		const registry = compileFieldAiConfig({
			config,
			fieldAi: { enabled: true },
			assistantModel: model,
		})!;
		const title = registry.resolve({ kind: 'collection', slug: 'pages' }, 'title')!;
		const translate = title.actions.find((action) => action.id === 'translate')!;
		expect(translate.input?.[0]).toMatchObject({
			name: 'locale',
			type: 'select',
			required: true,
			options: [
				{ label: 'en', value: 'en' },
				{ label: 'Español', value: 'es' },
			],
		});
	});

	it('no invade el bloque adminTools', () => {
		expect(createAdminTools({ context: {} })).toEqual({});
	});
});
