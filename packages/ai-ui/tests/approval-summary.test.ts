import { describe, expect, it } from 'vitest';
import { collectApprovalDisplayIndex, summarizeApprovalInput } from '../src/approval-summary';

describe('summarizeApprovalInput (agent-flows R6.5)', () => {
	it('resume createMany por documento con título/campos clave y nunca JSON crudo', () => {
		const summary = summarizeApprovalInput('content_createMany', {
			collection: 'tags',
			docs: [
				{ name: 'beta', slug: 'beta', internal: { nested: true } },
				{ title: 'Gamma', slug: 'gamma' },
			],
		});
		expect(summary?.title).toContain('tags');
		expect(summary?.rows).toEqual([
			'#1: beta (slug: beta)',
			'#2: Gamma (slug: gamma)',
		]);
		expect(JSON.stringify(summary)).not.toContain('nested');
	});

	it('resume updateMany con id y resumen de data; deleteMany con ids', () => {
		expect(
			summarizeApprovalInput('content_updateMany', {
				collection: 'posts',
				updates: [{ id: 'p1', data: { title: 'Nuevo', slug: 'nuevo' } }],
			}),
		).toEqual({
			title: "Update 1 document(s) in 'posts'",
			rows: ['#1: p1 → Nuevo (slug: nuevo)'],
		});
		expect(
			summarizeApprovalInput('content_deleteMany', {
				collection: 'tags',
				ids: ['a', 'b'],
			}),
		).toEqual({
			title: "Delete 2 document(s) from 'tags'",
			rows: ['#1: a', '#2: b'],
		});
	});

	it('resume acciones de trash: delete permanente, restore, restoreMany y emptyTrash', () => {
		expect(
			summarizeApprovalInput('content_delete', {
				collection: 'products',
				id: 'p1',
				permanent: true,
			}),
		).toEqual({
			title: "Permanently delete document from 'products'",
			rows: ['p1'],
		});
		expect(
			summarizeApprovalInput('content_deleteMany', {
				collection: 'products',
				ids: ['a', 'b'],
				permanent: true,
			}),
		).toEqual({
			title: "Permanently delete 2 document(s) from 'products'",
			rows: ['#1: a', '#2: b'],
		});
		expect(
			summarizeApprovalInput('content_restore', {
				collection: 'products',
				id: 'p1',
				restoreAsPublished: true,
			}),
		).toEqual({
			title: "Restore document from trash in 'products'",
			rows: ['p1', 'Restore as published: yes'],
		});
		expect(
			summarizeApprovalInput('content_restoreMany', {
				collection: 'products',
				ids: ['a', 'b'],
			}),
		).toEqual({
			title: "Restore 2 document(s) from trash in 'products'",
			rows: ['#1: a', '#2: b'],
		});
		expect(summarizeApprovalInput('content_emptyTrash', { collection: 'products' })).toEqual({
			title: "Permanently empty trash of 'products'",
			rows: [],
		});
	});

	it('content_updateMany con status resume publish/unpublish', () => {
		const summary = summarizeApprovalInput('content_updateMany', {
			collection: 'variants',
			updates: [{ id: 'v1', data: {} }],
			status: 'published',
		});
		expect(summary).toEqual({
			title: "Publish 1 document(s) in 'variants' (status: published)",
			rows: ['#1: v1 → status: published'],
		});
	});

	it('resume ensureVariantType con tipo y opciones legibles', () => {
		const summary = summarizeApprovalInput('ensureVariantType', {
			name: 'talla',
			label: 'Talla',
			options: [
				{ label: 'S', value: 's' },
				{ label: 'M' },
				{ label: 'L', value: 'l' },
			],
		});
		expect(summary).toEqual({
			title: "Variant type 'Talla' (talla)",
			rows: ['Options (3): S (s), M, L (l)'],
		});
		expect(summary?.rows.join(' ')).not.toContain('{');
	});

	it('resume generateProductVariants con producto y selecciones por tipo', () => {
		const summary = summarizeApprovalInput('generateProductVariants', {
			product: 'prod-1',
			selections: {
				'size-type': ['s', 'm', 'l'],
				'color-type': ['blue', 'red'],
			},
		});
		expect(summary).toEqual({
			title: "Generate variants for product 'prod-1'",
			rows: ['size-type: s, m, l', 'color-type: blue, red'],
		});
	});

	it('resume setProductCategories con categorías y flags', () => {
		expect(
			summarizeApprovalInput('setProductCategories', {
				product: 'prod-1',
				categories: ['cat-men', 'cat-pants'],
				includeAncestors: false,
				append: true,
			}),
		).toEqual({
			title: "Assign 2 categories to product 'prod-1'",
			rows: [
				'Categories (2): cat-men, cat-pants',
				'Include ancestors: no',
				'Append: yes',
			],
		});
		expect(
			summarizeApprovalInput('setProductCategories', {
				product: 'prod-1',
				categories: ['cat-men'],
			})?.rows,
		).toEqual([
			'Categories (1): cat-men',
			'Include ancestors: yes',
			'Append: no',
		]);
	});

	it('tools de proyecto genéricas muestran resumen legible sin JSON crudo', () => {
		const summary = summarizeApprovalInput('syncCatalog', {
			title: 'Catálogo',
			tags: ['ropa', 'verano'],
			meta: { source: 'erp', nested: { ignored: true } },
		});
		expect(summary).toEqual({
			title: 'Input summary',
			rows: [
				'title: Catálogo',
				'tags (2): ropa, verano',
				'meta.source: erp',
				'meta.nested: ignored: true',
			],
		});
		expect(summary?.rows.join(' ')).not.toContain('{');
	});

	it('resuelve useAsTitle/slug del historial para aprobaciones de trash', () => {
		const messages = [
			{
				parts: [
					{
						input: {},
						output: {
							collections: [
								{
									slug: 'products',
									useAsTitle: 'title',
									defaultColumns: ['title', 'slug', 'priceInEUR'],
									slugField: 'slug',
									trash: true,
								},
							],
						},
					},
				],
			},
			{
				parts: [
					{
						input: { collection: 'products' },
						output: {
							collection: { slug: 'products', useAsTitle: 'title', slugField: 'slug', trash: true },
							docs: [
								{
									id: '865688e7',
									title: 'Producto de prueba',
									slug: 'producto-de-prueba',
								},
							],
						},
					},
				],
			},
		];
		const displayIndex = collectApprovalDisplayIndex(messages);
		expect(displayIndex.collections?.products).toMatchObject({
			useAsTitle: 'title',
			slugField: 'slug',
		});
		const summary = summarizeApprovalInput(
			'content_deleteMany',
			{
				collection: 'products',
				ids: ['865688e7', '18bb65af'],
				permanent: true,
			},
			displayIndex,
		);
		expect(summary).toEqual({
			title: "Permanently delete 2 document(s) from 'products'",
			rows: ['#1: Producto de prueba\n    producto-de-prueba', '#2: 18bb65af'],
		});
		expect(
			summarizeApprovalInput(
				'content_delete',
				{ collection: 'products', id: '865688e7', permanent: true },
				displayIndex,
			),
		).toEqual({
			title: "Permanently delete document from 'products'",
			rows: ['Producto de prueba\n    producto-de-prueba'],
		});
		// Sin useAsTitle: slug como primario e id como secundario; sin slug: solo id.
		const slugOnly = summarizeApprovalInput(
			'content_restoreMany',
			{ collection: 'products', ids: ['s1'] },
			{
				collections: { products: { slugField: 'slug' } },
				documents: { 'products:s1': { slug: 'mi-slug' } },
			},
		);
		expect(slugOnly?.rows).toEqual(['#1: mi-slug\n    s1']);
		const idOnly = summarizeApprovalInput(
			'content_deleteMany',
			{ collection: 'products', ids: ['x1'] },
			{ collections: { products: {} }, documents: {} },
		);
		expect(idOnly?.rows).toEqual(['#1: x1']);
	});

	it('devuelve null para tools built-in no batch o inputs inválidos', () => {
		expect(summarizeApprovalInput('content_create', { collection: 'tags', data: {} })).toBeNull();
		expect(summarizeApprovalInput('content_createMany', null)).toBeNull();
		expect(summarizeApprovalInput('syncCatalog', {})).toBeNull();
	});
});
