/**
 * Resolución de paths de campos dentro de bloques embebidos en `richText`
 * (rich-text/spec R6): los endpoints de relationship/upload reciben paths como
 * `rich_body.block.22.media_file_relationship` y deben resolver el field real.
 */
import { afterEach, expect, it } from 'vitest';
import { findFieldByPath } from '@flexicms/core/flexi/config-helpers';
import { registerGlobalBlocks } from '@flexicms/core/flexi/blocks-registry';
import type { BlockConfig, CollectionField } from '@flexicms/core/flexi/types';

const LOCAL_BLOCK: BlockConfig = {
	slug: 'imageBlock',
	fields: [
		{ name: 'media_file_relationship', type: 'relationship', relationTo: 'media' },
		{ name: 'media_file_upload', type: 'upload', relationTo: 'media' },
		{
			name: 'nested',
			type: 'group',
			fields: [
				{
					name: 'items',
					type: 'array',
					fields: [{ name: 'image', type: 'upload', relationTo: 'media' }],
				},
			],
		},
	],
} as BlockConfig;

const FIELDS: CollectionField[] = [
	{
		name: 'rich_body',
		type: 'richText',
		blocks: [LOCAL_BLOCK],
	} as CollectionField,
	{
		name: 'sections',
		type: 'blocks',
		blocks: [
			{
				slug: 'cta',
				fields: [{ name: 'link', type: 'relationship', relationTo: 'pages' }],
			} as BlockConfig,
		],
	} as CollectionField,
	{
		name: 'grouped',
		type: 'group',
		fields: [
			{
				name: 'rich',
				type: 'richText',
				blockReferences: ['referencedBlock'],
			} as CollectionField,
		],
	} as CollectionField,
];

afterEach(() => {
	registerGlobalBlocks([]);
});

it('resuelve campos de un bloque dentro de richText ignorando la posición del nodo', () => {
	const relationship = findFieldByPath(FIELDS, ['rich_body', 'block', '22', 'media_file_relationship']);
	expect((relationship as any)?.name).toBe('media_file_relationship');
	expect(relationship?.type).toBe('relationship');

	const upload = findFieldByPath(FIELDS, ['rich_body', 'block', '0', 'media_file_upload']);
	expect((upload as any)?.name).toBe('media_file_upload');
	expect(upload?.type).toBe('upload');
});

it('resuelve contenedores anidados dentro de un bloque de richText', () => {
	const nested = findFieldByPath(
		FIELDS,
		['rich_body', 'block', '7', 'nested', 'items', '0', 'image'],
	);
	expect((nested as any)?.name).toBe('image');
	expect(nested?.type).toBe('upload');
});

it('mantiene la resolución de blocks y acepta el marcador content de validación', () => {
	const blocksField = findFieldByPath(FIELDS, ['sections', '3', 'link']);
	expect((blocksField as any)?.name).toBe('link');
	const contentPath = findFieldByPath(FIELDS, ['rich_body', 'content', '1', 'media_file_relationship']);
	expect((contentPath as any)?.name).toBe('media_file_relationship');
});

it('resuelve blockReferences de richText anidado en grupos', () => {
	registerGlobalBlocks([
		{
			slug: 'referencedBlock',
			fields: [{ name: 'target', type: 'relationship', relationTo: 'media' }],
		} as BlockConfig,
	]);
	const target = findFieldByPath(FIELDS, ['grouped', 'rich', 'block', '0', 'target']);
	expect((target as any)?.name).toBe('target');
	expect(target?.type).toBe('relationship');
});

it('devuelve undefined si el campo no existe en el bloque', () => {
	expect(findFieldByPath(FIELDS, ['rich_body', 'block', '0', 'missing'])).toBeUndefined();
});
