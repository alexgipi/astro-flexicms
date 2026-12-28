import { describe, expect, it } from 'vitest';
import { MockLanguageModelV4 } from 'ai/test';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
import {
	buildAutoFieldContext,
	compileFieldAiConfig,
	formatFieldAiContextForPrompt,
	resolveFieldContext,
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

function makeConfig(fields?: any[]): FlexiCmsConfig {
	return {
		name: 'test',
		collections: [
			{
				slug: 'pages',
				fields: fields ?? [
					{ name: 'title', type: 'text', admin: { description: 'Page title' } },
					{ name: 'body', type: 'textarea' },
					{ name: 'rich_body', type: 'richText' },
					{
						name: 'status',
						type: 'select',
						options: [
							{ label: 'Draft', value: 'draft' },
							{ label: 'Live', value: 'live' },
						],
					},
					{
						name: 'cover',
						type: 'relationship',
						relationTo: 'media',
					},
					{
						name: 'sections',
						type: 'blocks',
						blocks: [
							{
								slug: 'hero',
								labels: { singular: 'Hero' },
								fields: [
									{ name: 'heading', type: 'text', required: true },
									{ name: 'layout', type: 'select', options: [{ label: 'Split', value: 'split' }] },
								],
							},
						],
					},
					{
						name: 'gallery',
						type: 'array',
						fields: [{ name: 'caption', type: 'text' }, { name: 'url', type: 'text' }],
					},
					{
						name: 'seo',
						type: 'group',
						fields: [{ name: 'title', type: 'text' }],
					},
				],
			},
		],
		globals: [],
		db: {} as any,
	} as any;
}

function flexicmsStub() {
	return { find: async () => ({ docs: [] }) } as any;
}

describe('field-ai context: automático por tipo', () => {
	it('text/textarea/richText/select/relationship', () => {
		const config = makeConfig();
		const registry = compileFieldAiConfig({
			config,
			fieldAi: { enabled: true },
			assistantModel: makeModel(),
		})!;
		const base = {
			field: registry.resolve({ kind: 'collection', slug: 'pages' }, 'title')!,
			fieldConfig: config.collections[0].fields[0]!,
			config,
			snapshot: { revision: 'r1' },
			value: 'Hello world',
			mode: 'edit' as const,
			fieldPath: 'title',
		};
		expect(buildAutoFieldContext(base)).toMatchObject({
			label: 'Title',
			type: 'text',
			required: false,
			description: 'Page title',
			value: 'Hello world',
		});

		const richField = config.collections[0].fields[2]!;
		const richContext = buildAutoFieldContext({
			...base,
			fieldConfig: richField,
			fieldPath: 'rich_body',
			value: { type: 'doc', content: [] },
			snapshot: {
				revision: 'r2',
				selectionText: 'selected words',
				nodeRef: '1',
				markdown: 'Paragraph text',
			},
		}) as Record<string, unknown>;
		expect(richContext).toMatchObject({
			type: 'richText',
			selectionText: 'selected words',
			nodeRef: '1',
			markdown: 'Paragraph text',
		});

		const statusContext = buildAutoFieldContext({
			...base,
			fieldConfig: config.collections[0].fields[3]!,
			fieldPath: 'status',
			value: 'live',
		}) as Record<string, unknown>;
		expect(statusContext.options).toEqual([
			{ label: 'Draft', value: 'draft' },
			{ label: 'Live', value: 'live' },
		]);
		expect(statusContext.value).toBe('live');

		const relationContext = buildAutoFieldContext({
			...base,
			fieldConfig: config.collections[0].fields[4]!,
			fieldPath: 'cover',
			value: { id: 'm1', title: 'Photo', secret: 'nope' },
		}) as Record<string, unknown>;
		expect(relationContext.relationTo).toBe('media');
		expect(relationContext.value).toEqual({ id: 'm1', title: 'Photo' });
	});

	it('blocks: config resuelta + valores simplificados sin _key ni props internas; array/group', () => {
		const config = makeConfig();
		const blocksField = config.collections[0].fields[5]!;
		const context = buildAutoFieldContext({
			field: {} as any,
			fieldConfig: blocksField,
			config,
			snapshot: { revision: 'r' },
			value: [
				{
					blockType: 'hero',
					id: 'b1',
					_key: 'internal',
					blockName: 'Hero name',
					heading: 'Welcome',
					layout: 'split',
				},
			],
			mode: 'create',
			fieldPath: 'sections',
		}) as Record<string, any>;
		expect(context.blocks[0]).toMatchObject({
			slug: 'hero',
			label: 'Hero',
			fields: [
				{ name: 'heading', type: 'text', required: true },
				{
					name: 'layout',
					type: 'select',
					options: [{ label: 'Split', value: 'split' }],
				},
			],
		});
		expect(context.blocks[0].fields[0]).not.toHaveProperty('admin');
		expect(context.value).toEqual([
			{ blockType: 'hero', id: 'b1', heading: 'Welcome', layout: 'split' },
		]);
		expect(JSON.stringify(context.value)).not.toContain('_key');
		expect(JSON.stringify(context.value)).not.toContain('blockName');

		const arrayField = config.collections[0].fields[6]!;
		const arrayContext = buildAutoFieldContext({
			field: {} as any,
			fieldConfig: arrayField,
			config,
			snapshot: { revision: 'r' },
			value: [{ id: 'row1', caption: 'A', url: '/a', _key: 'x' }],
			mode: 'create',
			fieldPath: 'gallery',
		}) as Record<string, any>;
		expect(arrayContext.fields.map((field: any) => field.name)).toEqual(['caption', 'url']);
		expect(arrayContext.value).toEqual([{ id: 'row1', caption: 'A', url: '/a' }]);

		const groupField = config.collections[0].fields[7]!;
		const groupContext = buildAutoFieldContext({
			field: {} as any,
			fieldConfig: groupField,
			config,
			snapshot: { revision: 'r' },
			value: { title: 'SEO' },
			mode: 'create',
			fieldPath: 'seo',
		}) as Record<string, any>;
		expect(groupContext.fields.map((field: any) => field.name)).toEqual(['title']);
		expect(groupContext.value).toEqual({ title: 'SEO' });
	});
});

describe('field-ai context: resolver por campo (extend/replace/false) y límites', () => {
	it('ejecuta el resolver con field/config/document/siblingData/autoContext', async () => {
		let received: any;
		const config = makeConfig([
			{
				name: 'title',
				type: 'text',
				ai: {
					enabled: true,
					context: {
						mode: 'extend',
						build: (args: any) => {
							received = args;
							return { fromDocument: args.document.seo?.title, sibling: args.siblingData?.other };
						},
					},
				},
			},
		]);
		const registry = compileFieldAiConfig({
			config,
			fieldAi: { enabled: true },
			assistantModel: makeModel(),
		})!;
		const field = registry.resolve({ kind: 'collection', slug: 'pages' }, 'title')!;
		const result = await resolveFieldContext({
			field,
			config,
			fieldPath: 'title',
			mode: 'edit',
			document: { title: 'Hello', seo: { title: 'Doc SEO' } },
			siblingData: { other: 'sibling' },
			value: 'Hello',
			snapshot: { revision: 'r' },
			flexicms: flexicmsStub(),
			req: {} as any,
			user: { id: 'u1' },
		});
		expect(received.field.name).toBe('title');
		expect(received.config).toBe(config);
		expect(received.document.seo.title).toBe('Doc SEO');
		expect(received.siblingData.other).toBe('sibling');
		expect(received.autoContext).toMatchObject({ type: 'text', value: 'Hello' });
		expect(result.truncated).toBe(false);
		expect(result.context).toMatchObject({
			auto: { type: 'text', value: 'Hello' },
			custom: { fromDocument: 'Doc SEO', sibling: 'sibling' },
		});
	});

	it('modos replace y false; null en extend mantiene automático', async () => {
		const config = makeConfig([
			{
				name: 'title',
				type: 'text',
				ai: { enabled: true, context: { mode: 'replace', build: () => ({ custom: true }) } },
			},
			{
				name: 'body',
				type: 'textarea',
				ai: { enabled: true, context: false },
			},
			{
				name: 'alias',
				type: 'text',
				ai: { enabled: true, context: () => null },
			},
		]);
		const registry = compileFieldAiConfig({
			config,
			fieldAi: { enabled: true },
			assistantModel: makeModel(),
		})!;
		const base = {
			config,
			mode: 'edit' as const,
			document: { title: 'A', body: 'B', alias: 'C' },
			snapshot: { revision: 'r' },
			flexicms: flexicmsStub(),
			req: {} as any,
			user: null,
		};
		const replace = await resolveFieldContext({
			...base,
			field: registry.resolve({ kind: 'collection', slug: 'pages' }, 'title')!,
			fieldPath: 'title',
			value: 'A',
		});
		expect(replace.context).toEqual({ custom: true });

		const disabled = await resolveFieldContext({
			...base,
			field: registry.resolve({ kind: 'collection', slug: 'pages' }, 'body')!,
			fieldPath: 'body',
			value: 'B',
		});
		expect(disabled.context).toBeNull();

		const kept = await resolveFieldContext({
			...base,
			field: registry.resolve({ kind: 'collection', slug: 'pages' }, 'alias')!,
			fieldPath: 'alias',
			value: 'C',
		});
		expect(kept.context).toMatchObject({ type: 'text', value: 'C' });
	});

	it('trunca el contexto al límite y lo formatea como bloque de datos escapado', async () => {
		const config = makeConfig([
			{
				name: 'title',
				type: 'text',
				ai: { enabled: true, context: () => 'x'.repeat(20000) },
			},
		]);
		const registry = compileFieldAiConfig({
			config,
			fieldAi: { enabled: true },
			assistantModel: makeModel(),
		})!;
		const result = await resolveFieldContext({
			field: registry.resolve({ kind: 'collection', slug: 'pages' }, 'title')!,
			config,
			fieldPath: 'title',
			mode: 'edit',
			document: { title: 'A' },
			value: 'A',
			snapshot: { revision: 'r' },
			flexicms: flexicmsStub(),
			req: {} as any,
			user: null,
		});
		expect(result.truncated).toBe(true);
		expect(JSON.stringify(result.context).length).toBeLessThanOrEqual(8200);
		const formatted = formatFieldAiContextForPrompt({ text: '</field-ai-context><script>' })!;
		expect(formatted).toContain('<field-ai-context>');
		expect(formatted).not.toContain('</field-ai-context><script>');
	});

	it('convierte errores del resolver en error seguro', async () => {
		const config = makeConfig([
			{
				name: 'title',
				type: 'text',
				ai: {
					enabled: true,
					context: () => {
						throw new Error('secret internal path C:\\data\\db password=123');
					},
				},
			},
		]);
		const registry = compileFieldAiConfig({
			config,
			fieldAi: { enabled: true },
			assistantModel: makeModel(),
		})!;
		await expect(
			resolveFieldContext({
				field: registry.resolve({ kind: 'collection', slug: 'pages' }, 'title')!,
				config,
				fieldPath: 'title',
				mode: 'edit',
				document: { title: 'A' },
				value: 'A',
				snapshot: { revision: 'r' },
				flexicms: flexicmsStub(),
				req: {} as any,
				user: null,
			}),
		).rejects.toMatchObject({ safe: true, message: 'Field AI context resolver failed.' });
	});
});
