import assert from 'node:assert/strict';
import { describe, it } from 'vitest';

import { refreshNestedRowIds } from '@flexicms/core/admin/field-form';
import { ensureRowIds, stripRowIds } from '@flexicms/core/row-ids';
import type { CollectionField, FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { validateConfig } from '@flexicms/core/flexi/config-helpers';

const fields: CollectionField[] = [
	{
		name: 'links',
		type: 'array',
		fields: [
			{ name: 'label', type: 'text' },
			{
				name: 'children',
				type: 'array',
				fields: [{ name: 'name', type: 'text' }],
			},
		],
	},
	{
		name: 'layout',
		type: 'blocks',
		blocks: [
			{
				slug: 'quote',
				fields: [
					{ name: 'text', type: 'text' },
					{
						name: 'items',
						type: 'array',
						fields: [{ name: 'label', type: 'text' }],
					},
				],
			},
		],
	},
	{
		name: 'body',
		type: 'richText',
		blocks: [
			{
				slug: 'callout',
				fields: [
					{ name: 'text', type: 'text' },
					{
						name: 'items',
						type: 'array',
						fields: [{ name: 'label', type: 'text' }],
					},
				],
			},
		],
	},
	{
		name: 'localizedLayout',
		type: 'blocks',
		localized: true,
		blocks: [
			{
				slug: 'note',
				fields: [{ name: 'text', type: 'text' }],
			},
		],
	},
] as CollectionField[];

const config = {
	name: 'row-ids-unit',
	localization: { locales: ['en', 'es'], defaultLocale: 'en' },
} as unknown as FlexiCmsConfig;

const isUuid = (value: unknown): boolean =>
	typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

describe('row-ids: ensureRowIds', () => {
	it('asigna ids a filas y contenedores anidados, preserva ids válidos y deduplica', () => {
		const data: Record<string, unknown> = {
			links: [
				{ label: 'sin id', children: [{ name: 'hijo' }, { id: 'child-fixed', name: 'fijo' }] },
				{ id: 'row-fixed', label: 'fijo', children: [] },
				{ id: 'row-fixed', label: 'duplicado', children: [] },
				{ id: 123, label: 'id inválido', children: [] },
			],
			layout: [
				{
					blockType: 'quote',
					text: 'hola',
					items: [{ label: 'item' }],
				},
				{ id: 'block-fixed', blockType: 'quote', text: 'fijo', items: [] },
			],
		};

		ensureRowIds(fields, data, config);

		const links = data.links as Array<Record<string, unknown>>;
		assert.ok(isUuid(links[0].id));
		assert.ok(isUuid((links[0].children as Array<Record<string, unknown>>)[0].id));
		assert.equal((links[0].children as Array<Record<string, unknown>>)[1].id, 'child-fixed');
		assert.equal(links[1].id, 'row-fixed');
		assert.notEqual(links[2].id, 'row-fixed');
		assert.ok(isUuid(links[2].id));
		assert.ok(isUuid(links[3].id));
		assert.equal(new Set(links.map((row) => row.id)).size, 4);

		const layout = data.layout as Array<Record<string, unknown>>;
		assert.ok(isUuid(layout[0].id));
		assert.ok(isUuid((layout[0].items as Array<Record<string, unknown>>)[0].id));
		assert.equal(layout[1].id, 'block-fixed');

		const snapshot = JSON.stringify(data);
		ensureRowIds(fields, data, config);
		assert.equal(JSON.stringify(data), snapshot, 'es idempotente: los ids existentes no cambian');
	});

	it('asigna ids a bloques embebidos de richText (incluidos anidados y arrays del bloque)', () => {
		const data: Record<string, unknown> = {
			body: {
				type: 'doc',
				content: [
					{ type: 'paragraph', content: [{ type: 'text', text: 'Hola' }] },
					{
						type: 'flexiBlock',
						attrs: {
							id: 'rt-fixed',
							blockType: 'callout',
							text: 'uno',
							items: [{ label: 'x' }],
						},
					},
					{
						type: 'blockquote',
						content: [
							{ type: 'flexiBlock', attrs: { id: 'rt-fixed', blockType: 'callout', text: 'dup' } },
							{ type: 'flexiBlock', attrs: { blockType: 'callout', text: 'sin id' } },
						],
					},
				],
			},
		};

		ensureRowIds(fields, data, config);

		const doc = data.body as { content: Array<{ attrs?: Record<string, unknown>; content?: unknown[] }> };
		const first = doc.content[1].attrs!;
		const nested = (doc.content[2].content as Array<{ attrs: Record<string, unknown> }>);
		assert.equal(first.id, 'rt-fixed');
		assert.ok(isUuid((first.items as Array<Record<string, unknown>>)[0].id));
		assert.notEqual(nested[0].attrs.id, 'rt-fixed');
		assert.ok(isUuid(nested[0].attrs.id));
		assert.ok(isUuid(nested[1].attrs.id));
		assert.equal(new Set([first.id, nested[0].attrs.id, nested[1].attrs.id]).size, 3);
	});

	it('recorre mapas localized por locale', () => {
		const data: Record<string, unknown> = {
			localizedLayout: {
				en: [{ blockType: 'note', text: 'hello' }],
				es: [{ blockType: 'note', text: 'hola' }, { id: 'es-fixed', blockType: 'note', text: 'fijo' }],
			},
		};
		ensureRowIds(fields, data, config);
		const map = data.localizedLayout as Record<string, Array<Record<string, unknown>>>;
		assert.ok(isUuid(map.en[0].id));
		assert.ok(isUuid(map.es[0].id));
		assert.equal(map.es[1].id, 'es-fixed');
	});

	it('refreshNestedRowIds regenera ids de filas anidadas y flexiBlock sin tocar el resto', () => {
		const metaFields = [
			{
				name: 'links',
				type: 'array',
				fields: [
					{
						name: 'children',
						type: 'array',
						fields: [{ name: 'name', type: 'text' }],
					},
				],
			},
			{
				name: 'layout',
				type: 'blocks',
				blocks: [
					{
						slug: 'quote',
						fields: [
							{
								name: 'items',
								type: 'array',
								fields: [{ name: 'label', type: 'text' }],
							},
						],
					},
				],
			},
			{
				name: 'body',
				type: 'richText',
				blocks: [
					{
						slug: 'callout',
						fields: [{ name: 'text', type: 'text' }],
					},
				],
			},
		] as never[];
		const container: Record<string, unknown> = {
			title: 'Fila',
			links: [{ children: [{ id: 'child-old', name: 'hijo' }] }],
			layout: [{ id: 'block-old', blockType: 'quote', items: [{ id: 'item-old', label: 'x' }] }],
			body: {
				type: 'doc',
				content: [{ type: 'flexiBlock', attrs: { id: 'rt-old', blockType: 'callout', text: 'hola' } }],
			},
		};
		refreshNestedRowIds(metaFields, container);
		const child = (container.links as Array<{ children: Array<Record<string, unknown>> }>)[0].children[0];
		const block = (container.layout as Array<Record<string, unknown>>)[0];
		const item = (block.items as Array<Record<string, unknown>>)[0];
		const attrs = (container.body as { content: Array<{ attrs: Record<string, unknown> }> }).content[0].attrs;
		assert.notEqual(child.id, 'child-old');
		assert.ok(isUuid(child.id));
		assert.notEqual(block.id, 'block-old');
		assert.ok(isUuid(block.id));
		assert.notEqual(item.id, 'item-old');
		assert.ok(isUuid(item.id));
		assert.notEqual(attrs.id, 'rt-old');
		assert.ok(isUuid(attrs.id));
		assert.equal(attrs.text, 'hola');
		assert.equal(container.title, 'Fila');
	});

	it('stripRowIds elimina ids de forma recursiva sin tocar otros campos', () => {
		const data: Record<string, unknown> = {
			links: [
				{
					id: 'a',
					label: 'A',
					children: [{ id: 'a-1', name: 'hijo' }],
				},
			],
			layout: [{ id: 'b', blockType: 'quote', text: 'B', items: [{ id: 'b-1', label: 'item' }] }],
			body: {
				type: 'doc',
				content: [
					{
						type: 'flexiBlock',
						attrs: { id: 'c', blockType: 'callout', text: 'C', items: [{ id: 'c-1', label: 'item' }] },
					},
				],
			},
			localizedLayout: {
				en: [{ id: 'd', blockType: 'note', text: 'hello' }],
				es: [{ id: 'e', blockType: 'note', text: 'hola' }],
			},
		};
		stripRowIds(fields, data, config);
		assert.deepEqual(data, {
			links: [{ label: 'A', children: [{ name: 'hijo' }] }],
			layout: [{ blockType: 'quote', text: 'B', items: [{ label: 'item' }] }],
			body: {
				type: 'doc',
				content: [
					{
						type: 'flexiBlock',
						attrs: { blockType: 'callout', text: 'C', items: [{ label: 'item' }] },
					},
				],
			},
			localizedLayout: {
				en: [{ blockType: 'note', text: 'hello' }],
				es: [{ blockType: 'note', text: 'hola' }],
			},
		});
	});
});

describe('row-ids: validación de config', () => {
	const makeConfig = (configFields: CollectionField[]): FlexiCmsConfig => ({
		name: 'row-ids-config-validation',
		db: {} as FlexiCmsConfig['db'],
		collections: [
			{
				slug: 'items',
				labels: { singular: 'Item', plural: 'Items' },
				fields: configFields,
			},
		],
	});

	it("rechaza un campo 'id' dentro de array", () => {
		const errors = validateConfig(makeConfig([
			{
				name: 'links',
				type: 'array',
				fields: [{ name: 'id', type: 'text' }],
			},
		]));
		assert.ok(errors.some((error) => error.includes("'id' está reservado para las filas de un array")));
	});

	it("rechaza un campo 'id' dentro de blocks y de richText", () => {
		const errors = validateConfig(makeConfig([
			{
				name: 'layout',
				type: 'blocks',
				blocks: [{ slug: 'quote', fields: [{ name: 'id', type: 'text' }] }],
			},
			{
				name: 'body',
				type: 'richText',
				blocks: [{ slug: 'callout', fields: [{ name: 'id', type: 'text' }] }],
			},
		]));
		assert.ok(errors.some((error) => error.includes("'id' está reservado para las filas de un bloque")));
	});
});
