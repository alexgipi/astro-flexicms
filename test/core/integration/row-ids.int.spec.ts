import assert from 'node:assert/strict';
import { it } from 'vitest';

import type { Collection, FlexiCmsConfig, Global } from '@flexicms/core/flexi/types';
import { createFlexicms } from '@flexicms/core/local-api/instance';
import { setFlexicmsConfig } from '@flexicms/core/collections';
import { MemoryDatabase } from '../../__helpers/memory-db';

type Doc = Record<string, unknown>;

const isId = (value: unknown): value is string =>
	typeof value === 'string' && value.trim() !== '';

const collection: Collection = {
	slug: 'row_ids_items',
	labels: { singular: 'Row ID Item', plural: 'Row ID Items' },
	access: { read: () => true },
	fields: [
		{ name: 'title', type: 'text' },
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
			name: 'defaultLinks',
			type: 'array',
			defaultValue: [{ label: 'por defecto' }],
			fields: [{ name: 'label', type: 'text' }],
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
				{
					slug: 'cta',
					fields: [{ name: 'label', type: 'text' }],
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
	],
};

const global: Global = {
	slug: 'row_ids_global',
	label: 'Row IDs Global',
	access: { read: () => true },
	fields: [
		{
			name: 'sections',
			type: 'blocks',
			blocks: [{ slug: 'cta', fields: [{ name: 'label', type: 'text' }] }],
		},
	],
};

function setup() {
	const config: FlexiCmsConfig = {
		name: 'row-ids-integration',
		db: new MemoryDatabase(),
		collections: [collection],
		globals: [global],
	};
	setFlexicmsConfig(config);
	return { config, flexicms: createFlexicms(config) };
}

const richDoc = (attrs: Record<string, unknown>, extra?: Record<string, unknown>) => ({
	type: 'doc',
	content: [
		{ type: 'paragraph', content: [{ type: 'text', text: 'Hola' }] },
		{ type: 'flexiBlock', attrs: { blockType: 'callout', ...attrs } },
		...(extra ? [extra] : []),
	],
});

it('create asigna ids a array, blocks, defaultValue, richText y sus anidados', async () => {
	const { config, flexicms } = setup();
	const created = (await flexicms.create({
		collection: 'row_ids_items',
		data: {
			title: 'Test',
			links: [
				{ label: 'A', children: [{ name: 'hijo' }] },
				{ id: 'keep-me', label: 'B', children: [] },
				{ id: 'keep-me', label: 'C', children: [] },
			],
			layout: [
				{ blockType: 'quote', text: 'Q', items: [{ label: 'item' }] },
				{ id: 'block-keep', blockType: 'cta', label: 'C' },
			],
			body: richDoc({ text: 'RT', items: [{ label: 'x' }] }),
		},
	})) as Doc;

	const links = created.links as Array<Record<string, unknown>>;
	assert.equal(links.length, 3);
	assert.ok(isId(links[0].id));
	assert.ok(isId((links[0].children as Array<Record<string, unknown>>)[0].id));
	assert.equal(links[1].id, 'keep-me');
	assert.ok(isId(links[2].id));
	assert.notEqual(links[2].id, 'keep-me');
	assert.equal(new Set(links.map((row) => row.id)).size, 3);

	const defaultLinks = created.defaultLinks as Array<Record<string, unknown>>;
	assert.equal(defaultLinks.length, 1);
	assert.ok(isId(defaultLinks[0].id));

	const layout = created.layout as Array<Record<string, unknown>>;
	assert.ok(isId(layout[0].id));
	assert.ok(isId((layout[0].items as Array<Record<string, unknown>>)[0].id));
	assert.equal(layout[1].id, 'block-keep');

	const doc = created.body as { content: Array<{ attrs?: Record<string, unknown> }> };
	assert.ok(isId(doc.content[1].attrs?.id));
	assert.ok(isId((doc.content[1].attrs?.items as Array<Record<string, unknown>>)[0].id));

	const stored = (await config.db.get('row_ids_items', created.id as string)) as Doc;
	assert.deepEqual(stored.links, created.links);
	assert.deepEqual(stored.layout, created.layout);
	assert.deepEqual(stored.body, created.body);

	const found = (await flexicms.findByID({ collection: 'row_ids_items', id: created.id as string })) as Doc;
	assert.deepEqual(found.links, created.links);
	assert.deepEqual(found.layout, created.layout);
	assert.deepEqual(found.body, created.body);
});

it('update preserva ids enviados, reordena sin cambiarlos y genera ids para filas nuevas o duplicadas', async () => {
	const { flexicms } = setup();
	const created = (await flexicms.create({
		collection: 'row_ids_items',
		data: {
			title: 'Test',
			links: [
				{ label: 'A' },
				{ label: 'B' },
			],
			layout: [{ blockType: 'quote', text: 'Q', items: [{ label: 'i1' }] }],
		},
	})) as Doc;
	const links = created.links as Array<Record<string, unknown>>;
	const layout = created.layout as Array<Record<string, unknown>>;
	const item = (layout[0].items as Array<Record<string, unknown>>)[0];
	const [a, b] = links;

	const updated = (await flexicms.update({
		collection: 'row_ids_items',
		id: created.id as string,
		data: {
			links: [
				{ id: b.id, label: 'B editado' },
				{ id: a.id, label: 'A editado' },
				{ label: 'nueva' },
				{ id: a.id, label: 'id repetido' },
			],
			layout: [{ ...layout[0], text: 'Q2', items: [{ ...item, label: 'i1 editado' }, { label: 'i2' }] }],
		},
	})) as Doc;

	const updatedLinks = updated.links as Array<Record<string, unknown>>;
	assert.equal(updatedLinks[0].id, b.id);
	assert.equal(updatedLinks[1].id, a.id);
	assert.ok(isId(updatedLinks[2].id));
	assert.notEqual(updatedLinks[2].id, a.id);
	assert.notEqual(updatedLinks[2].id, b.id);
	assert.notEqual(updatedLinks[3].id, a.id, 'un id duplicado se regenera');
	assert.equal(new Set(updatedLinks.map((row) => row.id)).size, 4);

	const updatedLayout = updated.layout as Array<Record<string, unknown>>;
	assert.equal(updatedLayout[0].id, layout[0].id);
	const updatedItems = updatedLayout[0].items as Array<Record<string, unknown>>;
	assert.equal(updatedItems[0].id, item.id);
	assert.ok(isId(updatedItems[1].id));
	assert.notEqual(updatedItems[1].id, item.id);

	// Un update parcial que no toca las filas no cambia sus ids.
	const titleOnly = (await flexicms.update({
		collection: 'row_ids_items',
		id: created.id as string,
		data: { title: 'Otro título' },
	})) as Doc;
	assert.deepEqual(titleOnly.links, updatedLinks);
	assert.deepEqual(titleOnly.layout, updated.layout);
});

it('richText asigna ids a flexiBlock, preserva los existentes y deduplica nodos duplicados', async () => {
	const { flexicms } = setup();
	const created = (await flexicms.create({
		collection: 'row_ids_items',
		data: {
			title: 'RT',
			body: richDoc(
				{ text: 'uno', items: [{ label: 'item' }] },
				{
					type: 'blockquote',
					content: [{ type: 'flexiBlock', attrs: { blockType: 'callout', text: 'dos' } }],
				},
			),
		},
	})) as Doc;
	const body = created.body as {
		content: Array<{ attrs?: Record<string, unknown>; content?: Array<{ attrs?: Record<string, unknown> }> }>;
	};
	const firstAttrs = body.content[1].attrs!;
	const nestedAttrs = body.content[2].content![0].attrs!;
	assert.ok(isId(firstAttrs.id));
	assert.ok(isId((firstAttrs.items as Array<Record<string, unknown>>)[0].id));
	assert.ok(isId(nestedAttrs.id));
	assert.notEqual(firstAttrs.id, nestedAttrs.id);

	// Un doc con ids duplicados se normaliza al guardar (update).
	const updated = (await flexicms.update({
		collection: 'row_ids_items',
		id: created.id as string,
		data: {
			body: {
				type: 'doc',
				content: [
					{ type: 'flexiBlock', attrs: { id: 'same', blockType: 'callout', text: 'a' } },
					{ type: 'flexiBlock', attrs: { id: 'same', blockType: 'callout', text: 'b' } },
				],
			},
		},
	})) as Doc;
	const updatedBody = updated.body as { content: Array<{ attrs: Record<string, unknown> }> };
	assert.equal(updatedBody.content[0].attrs.id, 'same');
	assert.notEqual(updatedBody.content[1].attrs.id, 'same');
	assert.ok(isId(updatedBody.content[1].attrs.id));
});

it('duplicate de documento genera ids nuevos en filas, anidados y bloques richText', async () => {
	const { flexicms } = setup();
	const created = (await flexicms.create({
		collection: 'row_ids_items',
		data: {
			title: 'Origen',
			links: [{ label: 'A', children: [{ name: 'hijo' }] }],
			layout: [{ blockType: 'quote', text: 'Q', items: [{ label: 'item' }] }],
			body: richDoc({ text: 'RT', items: [{ label: 'x' }] }),
		},
	})) as Doc;
	const copy = (await flexicms.duplicate({ collection: 'row_ids_items', id: created.id as string })) as Doc;
	assert.notEqual(copy.id, created.id);

	const origLinks = created.links as Array<Record<string, unknown>>;
	const copyLinks = copy.links as Array<Record<string, unknown>>;
	assert.notEqual(copyLinks[0].id, origLinks[0].id);
	assert.notEqual(
		(copyLinks[0].children as Array<Record<string, unknown>>)[0].id,
		(origLinks[0].children as Array<Record<string, unknown>>)[0].id,
	);
	const origLayout = created.layout as Array<Record<string, unknown>>;
	const copyLayout = copy.layout as Array<Record<string, unknown>>;
	assert.notEqual(copyLayout[0].id, origLayout[0].id);
	assert.notEqual(
		(copyLayout[0].items as Array<Record<string, unknown>>)[0].id,
		(origLayout[0].items as Array<Record<string, unknown>>)[0].id,
	);
	const origDoc = created.body as { content: Array<{ attrs?: Record<string, unknown> }> };
	const copyDoc = copy.body as { content: Array<{ attrs?: Record<string, unknown> }> };
	assert.notEqual(copyDoc.content[1].attrs?.id, origDoc.content[1].attrs?.id);
	assert.notEqual(
		(copyDoc.content[1].attrs?.items as Array<Record<string, unknown>>)[0].id,
		(origDoc.content[1].attrs?.items as Array<Record<string, unknown>>)[0].id,
	);
});

it('updateGlobal asigna ids a filas de blocks', async () => {
	const { flexicms } = setup();
	const updated = (await flexicms.updateGlobal({
		slug: 'row_ids_global',
		data: { sections: [{ blockType: 'cta', label: 'uno' }, { blockType: 'cta', label: 'dos' }] },
	})) as Doc;
	const sections = updated.sections as Array<Record<string, unknown>>;
	assert.ok(isId(sections[0].id));
	assert.ok(isId(sections[1].id));
	assert.notEqual(sections[0].id, sections[1].id);
});

it('select anidado conserva el id de las filas de array y blocks', async () => {
	const { flexicms } = setup();
	const created = (await flexicms.create({
		collection: 'row_ids_items',
		data: {
			title: 'Select',
			links: [{ label: 'A' }, { label: 'B' }],
			layout: [{ blockType: 'quote', text: 'Q' }, { blockType: 'cta', label: 'C' }],
		},
	})) as Doc;
	const links = created.links as Array<Record<string, unknown>>;
	const layout = created.layout as Array<Record<string, unknown>>;

	const selected = (await flexicms.find({
		collection: 'row_ids_items',
		where: { id: { equals: created.id as string } },
		select: { links: { label: true }, layout: { text: true } },
	})) as { docs: Doc[] };
	assert.deepEqual(selected.docs[0].links, [
		{ id: links[0].id, label: 'A' },
		{ id: links[1].id, label: 'B' },
	]);
	assert.deepEqual(selected.docs[0].layout, [
		{ id: layout[0].id, blockType: 'quote', text: 'Q' },
		{ id: layout[1].id, blockType: 'cta' },
	]);
});
