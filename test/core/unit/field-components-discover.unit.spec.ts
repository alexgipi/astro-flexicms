import { describe, expect, it } from 'vitest';
import { discoverComponents } from '@flexicms/core/import-map/discover';
import { generateImportMapContent } from '@flexicms/core/import-map/generate';

describe('field-components: descubrimiento de los slots de campo (R3, R8.2)', () => {
	it('descubre Cell, Label, Error y Description junto a Field/beforeInput/afterInput', () => {
		const config: any = {
			name: 'test',
			db: {} as any,
			collections: [
				{
					slug: 'products',
					fields: [
						{
							name: 'price',
							type: 'number',
							admin: {
								components: {
									Field: '/src/custom-fields/CustomPrice.svelte',
									beforeInput: '/src/custom-fields/Before.svelte',
									afterInput: '/src/custom-fields/After.svelte',
									Cell: '/src/custom-fields/PriceCell.svelte',
									Label: '/src/custom-fields/PriceLabel.svelte',
									Error: '/src/custom-fields/PriceError.svelte',
									Description: '/src/custom-fields/PriceDescription.svelte',
								},
							},
						},
					],
				},
			],
		};
		const keys = discoverComponents(config).map((d) => d.normalizedKey);
		for (const ref of [
			'/src/custom-fields/CustomPrice.svelte',
			'/src/custom-fields/Before.svelte',
			'/src/custom-fields/After.svelte',
			'/src/custom-fields/PriceCell.svelte',
			'/src/custom-fields/PriceLabel.svelte',
			'/src/custom-fields/PriceError.svelte',
			'/src/custom-fields/PriceDescription.svelte',
		]) {
			expect(keys).toContain(ref);
		}
		const generated = generateImportMapContent(config);
		for (const slot of ['Cell', 'Label', 'Error', 'Description']) {
			expect(generated).toContain(`'/src/custom-fields/Price${slot}.svelte'`);
		}
	});

	it('descubre los slots en campos anidados y deduplica refs repetidas', () => {
		const config: any = {
			name: 'test',
			db: {} as any,
			collections: [
				{
					slug: 'products',
					fields: [
						{
							name: 'layout',
							type: 'row',
							fields: [
								{
									name: 'price',
									type: 'number',
									admin: { components: { Cell: '/src/custom-fields/PriceCell.svelte' } },
								},
								{
									name: 'sale',
									type: 'number',
									admin: { components: { Label: '/src/custom-fields/PriceCell.svelte' } },
								},
							],
						},
					],
				},
			],
		};
		const discovered = discoverComponents(config);
		expect(discovered.filter((d) => d.normalizedKey === '/src/custom-fields/PriceCell.svelte')).toHaveLength(1);
	});

	it('ignora admin.components.Field: false sin intentar resolver un componente', () => {
		const config: any = {
			name: 'test',
			db: {} as any,
			collections: [
				{
					slug: 'posts',
					fields: [{ name: '_status', type: 'select', admin: { components: { Field: false } } }],
				},
			],
		};
		expect(discoverComponents(config)).toEqual([]);
		expect(() => generateImportMapContent(config)).not.toThrow();
	});

	it('incluye la ubicación del slot en el error de una ref inválida', () => {
		const config: any = {
			name: 'test',
			db: {} as any,
			collections: [
				{
					slug: 'products',
					fields: [{ name: 'price', type: 'number', admin: { components: { Cell: '   ' } } }],
				},
			],
		};
		expect(() => discoverComponents(config)).toThrow(/products\.price\.admin\.components\.Cell/);
	});
});
