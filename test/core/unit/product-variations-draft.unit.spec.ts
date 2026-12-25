import { describe, expect, it } from 'vitest';
import { createFlexicms } from '@flexicms/core/local-api';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
import {
	prepareVariant,
	prepareVariantOption,
	prepareVariantType,
	validateProductVariantTypes,
} from '@flexicms/core/commerce/product-variations';
import { MemoryDatabase } from '../../__helpers/memory-db';

/**
 * Regresión: crear variantes draft de un producto publicado cuyos tipos de
 * variante solo existen en su draft (aún sin publicar). El hook debe resolver
 * el snapshot draft del producto, no la fila base publicada antigua.
 */
function config(db: MemoryDatabase): FlexiCmsConfig {
	return {
		name: 'product-variations-draft',
		db,
		defaultDepth: 0,
		collections: [
			{
				slug: 'products',
				labels: { singular: 'Product', plural: 'Products' },
				versions: { drafts: { autosave: true } },
				hooks: { beforeValidate: [validateProductVariantTypes] },
				fields: [
					{ name: 'title', type: 'text', required: true },
					{ name: 'slug', type: 'text', required: true, unique: true },
					{ name: 'enableVariants', type: 'checkbox', defaultValue: false },
					{
						name: 'variantTypes',
						type: 'relationship',
						relationTo: 'variantTypes',
						hasMany: true,
					},
				],
			},
			{
				slug: 'variantTypes',
				labels: { singular: 'Variant type', plural: 'Variant types' },
				hooks: { beforeValidate: [prepareVariantType] },
				fields: [
					{ name: 'label', type: 'text', required: true },
					{ name: 'name', type: 'text', required: true, unique: true },
				],
			},
			{
				slug: 'variantOptions',
				labels: { singular: 'Variant option', plural: 'Variant options' },
				hooks: { beforeValidate: [prepareVariantOption] },
				fields: [
					{ name: 'label', type: 'text', required: true },
					{ name: 'value', type: 'text', required: true, unique: true },
					{ name: 'variantType', type: 'relationship', relationTo: 'variantTypes', required: true },
				],
			},
			{
				slug: 'variants',
				labels: { singular: 'Variant', plural: 'Variants' },
				versions: { drafts: { autosave: true } },
				hooks: { beforeValidate: [prepareVariant] },
				fields: [
					{ name: 'title', type: 'text' },
					{ name: 'product', type: 'relationship', relationTo: 'products', required: true },
					{
						name: 'options',
						type: 'relationship',
						relationTo: 'variantOptions',
						hasMany: true,
						required: true,
					},
					{ name: 'inventory', type: 'number', defaultValue: 0 },
					{ name: 'sku', type: 'text', required: true, unique: true },
					{ name: 'active', type: 'checkbox', defaultValue: true },
					{ name: 'combinationKey', type: 'text', hidden: true, unique: true },
				],
			},
		],
		globals: [],
	} as FlexiCmsConfig;
}

async function setup() {
	const db = new MemoryDatabase();
	const flexicms = createFlexicms(config(db));
	const type = await flexicms.create({
		collection: 'variantTypes',
		data: { label: 'Color', name: 'color' },
	});
	const option = await flexicms.create({
		collection: 'variantOptions',
		data: { label: 'Negro', value: 'negro', variantType: type.id },
	});
	const product = await flexicms.create({
		collection: 'products',
		data: { title: 'Camiseta manga corta', slug: 'camiseta-manga-corta', enableVariants: false },
		draft: true,
	});
	const productId = String(product.id);
	const typeId = String(type.id);
	const optionId = String(option.id);
	await flexicms.update({
		collection: 'products',
		id: productId,
		data: { _status: 'published' },
		draft: true,
	});
	return { flexicms, typeId, optionId, productId };
}

describe('product-variations: configuración draft del producto en variantes draft', () => {
	it('crea una variante draft usando los tipos del draft del producto publicado', async () => {
		const { flexicms, typeId, optionId, productId } = await setup();

		await flexicms.update({
			collection: 'products',
			id: productId,
			data: { enableVariants: true, variantTypes: [typeId] },
			draft: true,
		});

		const published = await flexicms.findByID({ collection: 'products', id: productId });
		expect(published?.enableVariants).toBe(false);
		expect(published?.variantTypes ?? []).toEqual([]);
		const draft = await flexicms.findByID({ collection: 'products', id: productId, draft: true });
		expect(draft?.enableVariants).toBe(true);
		expect(draft?.variantTypes).toEqual([typeId]);

		const variant = await flexicms.create({
			collection: 'variants',
			data: {
				product: productId,
				options: [optionId],
				sku: 'CAMISETA-MC-NEGRO',
				inventory: 20,
				active: true,
			},
			draft: true,
		});

		expect(variant._status).toBe('draft');
		expect(variant.title).toBe('Camiseta manga corta — Negro');
		expect(variant.inventory).toBe(20);
	});

	it('una variante publicada sigue validándose contra el producto publicado', async () => {
		const { flexicms, typeId, optionId, productId } = await setup();

		await flexicms.update({
			collection: 'products',
			id: productId,
			data: { enableVariants: true, variantTypes: [typeId] },
			draft: true,
		});

		const error = await flexicms
			.create({
				collection: 'variants',
				data: {
					product: productId,
					options: [optionId],
					sku: 'PUBLISHED-NEGRO',
					_status: 'published',
				},
			})
			.catch((caught: unknown) => caught);
		expect(error).toMatchObject({
			status: 400,
			errors: [{ field: 'product', message: expect.stringMatching(/no tiene tipos de variante configurados/) }],
		});
	});
});
