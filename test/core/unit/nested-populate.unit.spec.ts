/**
 * Populate en contenedores de datos (group, array, blocks y richText): las
 * referencias relationship/upload anidadas respetan depth/maxDepth y access,
 * sin modificar el documento original.
 */
import { expect, it } from 'vitest';
import { populate } from '@flexicms/core/populate';
import type { Collection, CollectionField, FlexiCmsConfig } from '@flexicms/core/flexi';
import type { DatabaseAdapter } from '@flexicms/db';

function makeDb(docs: Array<{ slug: string; doc: Record<string, unknown> }>): DatabaseAdapter {
	return {
		list: async (slug: string, options?: { where?: Record<string, unknown> }) => {
			const where = options?.where ?? {};
			const idFilter = where.id;
			const ids = Array.isArray(idFilter)
				? idFilter
				: typeof idFilter === 'object' && idFilter !== null && 'equals' in idFilter
					? [(idFilter as { equals: string }).equals]
					: undefined;
			return docs
				.filter((entry) => entry.slug === slug && (!ids || ids.includes(String(entry.doc.id))))
				.map((entry) => ({ ...entry.doc }));
		},
	} as unknown as DatabaseAdapter;
}

const mediaDocs = [
	{ slug: 'media', doc: { id: 'media-1', alt: 'Uno', filename: 'uno.png' } },
	{ slug: 'media', doc: { id: 'media-2', alt: 'Dos', filename: 'dos.png' } },
];
const userDocs = [
	{ slug: 'users', doc: { id: 'user-1', name: 'Ana', avatar: 'media-1' } },
];

const IMAGE_BLOCK = {
	slug: 'imageBlock',
	fields: [
		{ name: 'media_file_relationship', type: 'relationship', relationTo: 'media' },
		{ name: 'media_file_upload', type: 'upload', relationTo: 'media', maxDepth: 2 },
		{ name: 'caption', type: 'text' },
	],
} as never;

const pagesCollection = {
	slug: 'pages',
	fields: [
		{
			name: 'seo',
			type: 'group',
			fields: [{ name: 'featured', type: 'relationship', relationTo: 'users' }],
		},
		{
			name: 'gallery',
			type: 'array',
			fields: [{ name: 'image', type: 'upload', relationTo: 'media', maxDepth: 2 }],
		},
		{ name: 'cover', type: 'upload', relationTo: 'media' },
		{
			name: 'sections',
			type: 'blocks',
			blockReferences: ['imageBlock'],
		},
		{
			name: 'rich_body',
			type: 'richText',
			blockReferences: ['imageBlock'],
		},
	],
} as unknown as Collection;

const config = {
	name: 'nested-populate-test',
	db: makeDb([...mediaDocs, ...userDocs]),
	blocks: [IMAGE_BLOCK],
	collections: [
		pagesCollection,
		{
			slug: 'media',
			upload: true,
			fields: [{ name: 'alt', type: 'text' }, { name: 'filename', type: 'text' }],
		},
		{
			slug: 'users',
			fields: [
				{ name: 'name', type: 'text' },
				{ name: 'avatar', type: 'upload', relationTo: 'media', maxDepth: 2 } as CollectionField,
			],
		},
	] as Collection[],
} as unknown as FlexiCmsConfig;

const pageDoc = () => ({
	id: 'page-1',
	seo: { featured: 'user-1' },
	gallery: [{ image: 'media-1' }, { image: 'media-2' }],
	cover: 'media-2',
	sections: [
		{
			blockType: 'imageBlock',
			media_file_relationship: 'media-1',
			media_file_upload: 'media-2',
			caption: 'Sección',
		},
	],
	rich_body: {
		type: 'doc',
		content: [
			{ type: 'paragraph', content: [{ type: 'text', text: 'Hola' }] },
			{
				type: 'flexiBlock',
				attrs: {
					blockType: 'imageBlock',
					media_file_relationship: 'media-2',
					media_file_upload: 'media-1',
					caption: 'Rich',
				},
			},
			{
				type: 'blockquote',
				content: [
					{
						type: 'flexiBlock',
						attrs: {
							blockType: 'imageBlock',
							media_file_relationship: 'media-1',
							media_file_upload: 'media-2',
							caption: 'Anidado',
						},
					},
				],
			},
		],
	},
});

it('popula relationship y upload dentro de group, array, blocks y richText respetando depth', async () => {
	const original = pageDoc();
	const [populated] = await populate(pagesCollection, [original], 2, {}, config.db, config);

	const seo = populated?.seo as Record<string, unknown>;
	expect(seo.featured).toEqual({
		id: 'user-1',
		name: 'Ana',
		avatar: { id: 'media-1', alt: 'Uno', filename: 'uno.png' },
	});

	const gallery = populated?.gallery as Array<Record<string, unknown>>;
	expect(gallery.map((row) => row.image)).toEqual([
		{ id: 'media-1', alt: 'Uno', filename: 'uno.png' },
		{ id: 'media-2', alt: 'Dos', filename: 'dos.png' },
	]);

	const sections = populated?.sections as Array<Record<string, unknown>>;
	expect(sections[0]?.media_file_relationship).toEqual({ id: 'media-1', alt: 'Uno', filename: 'uno.png' });
	expect(sections[0]?.media_file_upload).toEqual({ id: 'media-2', alt: 'Dos', filename: 'dos.png' });
	expect(sections[0]?.caption).toBe('Sección');

	const rich = populated?.rich_body as { type: string; content: Array<Record<string, unknown>> };
	const blockAttrs = rich.content[1]?.attrs as Record<string, unknown>;
	expect(blockAttrs.media_file_relationship).toEqual({ id: 'media-2', alt: 'Dos', filename: 'dos.png' });
	expect(blockAttrs.media_file_upload).toEqual({ id: 'media-1', alt: 'Uno', filename: 'uno.png' });
	expect(blockAttrs.caption).toBe('Rich');
	const nestedAttrs = ((rich.content[2]?.content as Array<Record<string, unknown>>)[0]?.attrs) as Record<string, unknown>;
	expect(nestedAttrs.media_file_relationship).toEqual({ id: 'media-1', alt: 'Uno', filename: 'uno.png' });

	// El upload sin maxDepth conserva el default 0 aunque el documento esté a depth 2.
	expect(populated?.cover).toBe('media-2');
	// El documento de entrada no se muta.
	expect((original.sections[0] as Record<string, unknown>).media_file_relationship).toBe('media-1');
	expect((original.rich_body.content[1] as { attrs: Record<string, unknown> }).attrs.media_file_relationship).toBe('media-2');
});

it('con depth 1 popula el primer nivel y deja las relaciones del destino sin poblar', async () => {
	const [populated] = await populate(pagesCollection, [pageDoc()], 1, {}, config.db, config);
	const seo = populated?.seo as Record<string, unknown>;
	expect(seo.featured).toEqual({ id: 'user-1', name: 'Ana', avatar: 'media-1' });

	const sections = populated?.sections as Array<Record<string, unknown>>;
	expect(sections[0]?.media_file_relationship).toEqual({ id: 'media-1', alt: 'Uno', filename: 'uno.png' });
	expect(sections[0]?.media_file_upload).toEqual({ id: 'media-2', alt: 'Dos', filename: 'dos.png' });

	const rich = populated?.rich_body as { content: Array<Record<string, unknown>> };
	expect((rich.content[1]?.attrs as Record<string, unknown>).media_file_relationship).toEqual({
		id: 'media-2',
		alt: 'Dos',
		filename: 'dos.png',
	});
});

it('con depth 0 devuelve el documento tal cual', async () => {
	const original = pageDoc();
	const [same] = await populate(pagesCollection, [original], 0, {}, config.db, config);
	expect(same).toBe(original);
});
