/**
 * Persistencia del field `type: 'richText'` contra la Local API real.
 *
 * Cubre el tramo de servidor: el documento JSON que emite el editor (JSON de
 * ProseMirror) entra por `create`/`update`, atraviesa casting y `buildRecord`/
 * `buildPatch` sin tocarse, y sale idéntico de `findByID` — que es lo que devuelve
 * la API y lo que el Admin vuelve a meter en el editor.
 *
 * El tramo de cliente (que el editor emita) lo cubre `richtext-field-check.ts`.
 */
import assert from 'node:assert/strict';
import { it } from 'vitest';

import { createFlexicms } from '@flexicms/core/local-api';
import type { Document } from '@flexicms/core/local-api/types';
import type { FlexiCmsConfig } from '@flexicms/core/flexi';
import type { RichTextDoc } from '@flexicms/richtext/server';
import { MemoryDatabase } from '../../__helpers/memory-db';

const DOC: RichTextDoc = {
	type: 'doc',
	content: [
		{ type: 'h1', content: [{ type: 'text', text: 'Titulo' }] },
		{
			type: 'paragraph',
			content: [
				{ type: 'text', text: 'negrita', marks: [{ type: 'bold' }] },
				{ type: 'hardBreak' },
				{ type: 'text', text: 'enlace', marks: [{ type: 'link', attrs: { href: 'https://example.com' } }] },
			],
		},
		{
			type: 'bulletList',
			content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'punto' }] }] }],
		},
		{ type: 'codeBlock', content: [{ type: 'text', text: 'const x = 1;' }] },
		{ type: 'horizontalRule' },
	],
};

const config = {
	name: 'richtext-field-local-api-test',
	db: new MemoryDatabase(),
	collections: [
		{
			// El slug existe también en `flexicms.config.ts`: `find` resuelve el `where`
			// con la config de la app (`resolveNestedWhere` → `getCollection`), igual que
			// avisa el test de `upload`.
			slug: 'posts',
			labels: { singular: 'RT Post', plural: 'RT Posts' },
			access: { read: () => true },
			fields: [
				{ name: 'title', type: 'text', required: true },
				{ name: 'richBody', type: 'richText' },
			],
		},
	],
} as unknown as FlexiCmsConfig;

const flexicms = createFlexicms(config);

/** `update` devuelve `Document | ManyResult` según how many docs match; aquí siempre uno. */
function asDoc(result: Document | { docs: Document[] }): Document {
	assert.ok(!('docs' in result), 'se esperaba un único documento, no un resultado múltiple');
	return result;
}

async function main(): Promise<void> {
	console.log('[local-api] create guarda el documento tal cual');
	const created = await flexicms.create({
		collection: 'posts',
		data: { title: 'Con rich text', richBody: DOC },
	});
	const id = String(created.id);

	assert.deepEqual(created.richBody, DOC, 'create devuelve el documento intacto');

	const stored = await config.db.get('posts', id);
	assert.deepEqual(stored?.richBody, DOC, 'lo que llega al adapter es el documento, no una string');

	// Lo que se persiste tiene que ser JSON plano: es lo que espera la columna JSONB
	// (`toParam` serializa) y lo que necesita el `JSON.stringify` del body del PATCH.
	assert.equal(JSON.stringify(stored?.richBody), JSON.stringify(DOC));
	assert.deepEqual(JSON.parse(JSON.stringify(stored?.richBody)), DOC);

	console.log('[local-api] findByID devuelve el documento para volver a abrirlo en el editor');
	const found = await flexicms.findByID({ collection: 'posts', id });
	assert.deepEqual(found?.richBody, DOC);
	assert.equal(typeof found?.richBody, 'object');

	console.log('[local-api] update sustituye el documento completo');
	const next: RichTextDoc = {
		type: 'doc',
		content: [{ type: 'paragraph', content: [{ type: 'text', text: 'otro texto' }] }],
	};
	const updated = asDoc(await flexicms.update({ collection: 'posts', id, data: { richBody: next } }));
	assert.deepEqual(updated.richBody, next, 'update no mezcla el doc anterior con el nuevo');
	assert.deepEqual((await flexicms.findByID({ collection: 'posts', id }))?.richBody, next);

	console.log('[local-api] null es ausencia de documento, no un doc vacío');
	const emptied = asDoc(await flexicms.update({ collection: 'posts', id, data: { richBody: null } }));
	assert.equal(emptied.richBody, null);
	assert.deepEqual(
		(await flexicms.findByID({ collection: 'posts', id }))?.richBody,
		null,
		'un campo vaciado se relee como null, no como el doc que tenía antes',
	);

	console.log('[local-api] un campo sin tocar no inventa un documento');
	const sinCuerpo = await flexicms.create({ collection: 'posts', data: { title: 'Sin cuerpo' } });
	const stored2 = await config.db.get('posts', String(sinCuerpo.id));
	assert.equal('richBody' in (stored2 ?? {}), false, 'no se persiste el richBody que no se envio');

	console.log('[local-api] un valor que no es un documento rico se rechaza en la puerta');
	// R4.1: sin validación de forma, una string (o cualquier cliente arbitrario)
	// colaba y se persistía tal cual.
	await assert.rejects(
		flexicms.create({ collection: 'posts', data: { title: 'Texto plano', richBody: 'solo texto' } }),
		(error: unknown) => {
			const errors = (error as { errors?: { field: string; message: string }[] }).errors ?? [];
			return (
				(error as { name?: string }).name === 'ValidationError' &&
				errors.some((e) => e.field === 'richBody' && /documento richText/.test(e.message))
			);
		},
	);

	console.log('[local-api] un documento con un nodo fuera del vocabulario se rechaza');
	await assert.rejects(
		flexicms.create({
			collection: 'posts',
			data: {
				title: 'Nodo desconocido',
				richBody: { type: 'doc', content: [{ type: 'heading', attrs: { level: 1 } }] },
			},
		}),
		(error: unknown) => {
			const errors = (error as { errors?: { field: string; message: string }[] }).errors ?? [];
			return (
				(error as { name?: string }).name === 'ValidationError' &&
				errors.some((e) => e.field === 'richBody' && /nodo desconocido/.test(e.message))
			);
		},
	);

	console.log('[local-api] el doc vacío de Tiptap cuenta como vacío para required');
	const requerido = createFlexicms({
		...config,
		collections: [
			{
				slug: 'rt-requerido',
				labels: { singular: 'RT Req', plural: 'RT Reqs' },
				access: { read: () => true },
				fields: [
					{ name: 'title', type: 'text', required: true },
					{ name: 'richBody', type: 'richText', required: true },
				],
			},
		],
	} as unknown as FlexiCmsConfig);
	await assert.rejects(
		requerido.create({
			collection: 'rt-requerido',
			data: { title: 'Sin cuerpo', richBody: { type: 'doc', content: [{ type: 'paragraph' }] } },
		}),
		(error: unknown) => {
			const errors = (error as { errors?: { field: string; message: string }[] }).errors ?? [];
			return (
				(error as { name?: string }).name === 'ValidationError' &&
				errors.some((e) => e.field === 'richBody' && /obligatorio/.test(e.message))
			);
		},
	);

	console.log('[local-api] el documento sobrevive a la lista y a un filtro por otro campo');
	const listado = await flexicms.create({
		collection: 'posts',
		data: { title: 'Para listar', richBody: DOC },
	});
	const list = await flexicms.find({ collection: 'posts', where: { title: { equals: 'Para listar' } } });
	assert.equal(list.docs.length, 1);
	assert.deepEqual(list.docs[0].richBody, DOC);
	assert.equal(String(list.docs[0].id), String(listado.id));

	// ── R6: bloques embebidos ─────────────────────────────────────────────────
	const DOC_CON_BLOQUE: RichTextDoc = {
		type: 'doc',
		content: [
			{ type: 'paragraph', content: [{ type: 'text', text: 'intro' }] },
			{
				type: 'flexiBlock',
				attrs: { blockType: 'quote', blockName: 'destacado', quoteText: 'Hola', author: 'Ana' },
			},
			{ type: 'paragraph', content: [{ type: 'text', text: 'outro' }] },
		],
	};

	console.log('[local-api] un bloque embebido persiste con su blockType y sus campos');
	const conBloques = createFlexicms({
		...config,
		collections: [
			{
				slug: 'rt-bloques',
				labels: { singular: 'RT Bloques', plural: 'RT Bloques' },
				access: { read: () => true },
				fields: [
					{ name: 'title', type: 'text', required: true },
					{
						name: 'richBody',
						type: 'richText',
						blocks: [
							{
								slug: 'quote',
								labels: { singular: 'Cita' },
								fields: [
									{ name: 'quoteText', type: 'text', required: true },
									{ name: 'author', type: 'text' },
								],
							},
						],
					},
				],
			},
		],
	} as unknown as FlexiCmsConfig);
	const createdBlock = await conBloques.create({
		collection: 'rt-bloques',
		data: { title: 'Con bloque', richBody: DOC_CON_BLOQUE },
	});
	assert.deepEqual(createdBlock.richBody, DOC_CON_BLOQUE, 'create devuelve el bloque embebido intacto');
	assert.deepEqual(
		(await conBloques.findByID({ collection: 'rt-bloques', id: String(createdBlock.id) }))?.richBody,
		DOC_CON_BLOQUE,
	);

	console.log('[local-api] un blockType no declarado se rechaza en la puerta');
	await assert.rejects(
		conBloques.create({
			collection: 'rt-bloques',
			data: {
				title: 'Bloque intruso',
				richBody: {
					type: 'doc',
					content: [{ type: 'flexiBlock', attrs: { blockType: 'intruso', quoteText: 'x' } }],
				},
			},
		}),
		(error: unknown) => {
			const errors = (error as { errors?: { field: string; message: string }[] }).errors ?? [];
			return (
				(error as { name?: string }).name === 'ValidationError' &&
				errors.some((e) => e.field === 'richBody' && /no permitido/.test(e.message))
			);
		},
	);

	console.log('[local-api] los campos del bloque embebido se validan igual que los de blocks');
	await assert.rejects(
		conBloques.create({
			collection: 'rt-bloques',
			data: {
				title: 'Cita vacía',
				richBody: {
					type: 'doc',
					content: [{ type: 'flexiBlock', attrs: { blockType: 'quote', blockName: '', author: '' } }],
				},
			},
		}),
		(error: unknown) => {
			const errors = (error as { errors?: { field: string; message: string }[] }).errors ?? [];
			return (
				(error as { name?: string }).name === 'ValidationError' &&
				errors.some((e) => e.field === 'richBody.content[0].quoteText' && /obligatorio/.test(e.message))
			);
		},
	);

	console.log('[local-api] un bloque en un campo sin bloques declarados se rechaza');
	await assert.rejects(
		flexicms.create({ collection: 'posts', data: { title: 'Sin bloques', richBody: DOC_CON_BLOQUE } }),
		(error: unknown) => {
			const errors = (error as { errors?: { field: string; message: string }[] }).errors ?? [];
			return (
				(error as { name?: string }).name === 'ValidationError' &&
				errors.some((e) => e.field === 'richBody' && /no declara bloques/.test(e.message))
			);
		},
	);

	console.log('RichText field local API tests passed');
}

it('richtext field local api', async () => { await main(); });
