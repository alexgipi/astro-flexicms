import { describe, expect, it } from 'vitest';
import { createFlexicms } from '@flexicms/core/local-api';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { resolveFlexiTools } from '@flexicms/ai/server';
import type { FlexiToolDefinition } from '@flexicms/ai/server';
import { MemoryDatabase } from '../__helpers/memory-db';
import media from '../../templates/basic/src/collections/media';
import productCategories from '../../templates/basic/src/collections/product-categories';
import products from '../../templates/basic/src/collections/products';
import variantTypes from '../../templates/basic/src/collections/variant-types';
import variantOptions from '../../templates/basic/src/collections/variant-options';
import variants from '../../templates/basic/src/collections/variants';
import {
	ensureVariantType,
	generateProductVariants,
	setProductCategories,
	MAX_COMBINATIONS,
} from '../../templates/basic/src/ai/tools';

/**
 * Contract tests de las recipes app-level de `specs/ecommerce/ai-product-flows/`
 * (R5.1) contra la Local API real con adapter memory y las colecciones/hooks
 * canónicos del template (mismas piezas que ejecuta el Admin).
 */

type ToolName = 'ensureVariantType' | 'generateProductVariants' | 'setProductCategories';
const definitions: Record<ToolName, FlexiToolDefinition<any, any>> = {
	ensureVariantType,
	generateProductVariants,
	setProductCategories,
};

function templateConfig(db: MemoryDatabase): FlexiCmsConfig {
	return {
		name: 'ai-product-flows-test',
		db,
		collections: [
			media,
			productCategories,
			products,
			variantTypes,
			variantOptions,
			variants,
		],
		globals: [],
	} as unknown as FlexiCmsConfig;
}

async function setup() {
	const db = new MemoryDatabase();
	const flexicms = createFlexicms(templateConfig(db));
	const changes: Array<{ collection?: string; global?: string }> = [];
	const calls: Array<{ name: ToolName; input: unknown }> = [];
	const execute = async <T = Record<string, unknown>>(
		name: ToolName,
		input: Record<string, unknown>,
	): Promise<T> => {
		calls.push({ name, input });
		const resolved = resolveFlexiTools({ [name]: definitions[name] }, {
			flexicms,
			user: { id: 'test-user' },
			source: 'admin-chat',
			markChanged: (target) => changes.push(target),
		})!;
		return (await (resolved[name] as any).execute(input, {
			toolCallId: `call-${calls.length}`,
			messages: [],
		})) as T;
	};
	return { db, flexicms, changes, calls, execute };
}

async function seedTypeWithOptions(
	flexicms: Awaited<ReturnType<typeof setup>>['flexicms'],
	name: string,
	label: string,
	values: Array<{ label: string; value: string }>,
) {
	const type = await flexicms.create({
		collection: 'variantTypes',
		data: { label, name },
	});
	const options = [];
	for (const option of values) {
		options.push(
			await flexicms.create({
				collection: 'variantOptions',
				data: { variantType: String(type.id), label: option.label, value: option.value },
			}),
		);
	}
	return { type, options };
}

async function seedProduct(
	flexicms: Awaited<ReturnType<typeof setup>>['flexicms'],
	data: Record<string, unknown>,
) {
	return flexicms.create({ collection: 'products', data });
}

async function createCategory(
	flexicms: Awaited<ReturnType<typeof setup>>['flexicms'],
	data: Record<string, unknown>,
) {
	return flexicms.create({ collection: 'product_categories', data });
}

describe('ai-product-flows R5.1: recipes ecommerce app-level', () => {
	it('las tres recipes requieren aprobación explícita (una por llamada)', () => {
		for (const name of [
			'ensureVariantType',
			'generateProductVariants',
			'setProductCategories',
		] as const) {
			expect((definitions[name] as any).needsApproval, name).toBe(true);
		}
	});

	describe('ensureVariantType (R1)', () => {
		it('es idempotente: crea tipo+opciones, reutiliza por name/value y solo crea lo que falta', async () => {
			const { flexicms, execute, changes } = await setup();
			const first = await execute<any>('ensureVariantType', {
				name: 'Talla',
				label: 'Talla',
				options: [
					{ label: 'S', value: 's' },
					{ label: 'M', value: 'm' },
				],
			});
			expect(first.created).toBe(true);
			expect(first.variantType.id).toBeTruthy();
			expect(first.variantType.name).toBe('talla');
			expect(first.options.map((o: any) => [o.value, o.created])).toEqual([
				['s', true],
				['m', true],
			]);
			expect(changes).toEqual([{ collection: 'variantTypes' }, { collection: 'variantOptions' }]);
			const typeCount = await flexicms.find({ collection: 'variantTypes', limit: 100, depth: 0 });
			expect(typeCount.docs).toHaveLength(1);
			const optionCount = await flexicms.find({ collection: 'variantOptions', limit: 100, depth: 0 });
			expect(optionCount.docs).toHaveLength(2);

			changes.length = 0;
			const second = await execute<any>('ensureVariantType', {
				name: 'talla',
				options: [
					{ label: 'S', value: 'S' },
					{ label: 'M', value: 'm' },
				],
			});
			expect(second.created).toBe(false);
			expect(second.variantType.id).toBe(first.variantType.id);
			expect(second.options.map((o: any) => [o.value, o.created])).toEqual([
				['s', false],
				['m', false],
			]);
			expect(second.options[0].id).toBe(first.options[0].id);
			expect(changes).toEqual([]);
			expect((await flexicms.find({ collection: 'variantOptions', limit: 100, depth: 0 })).docs).toHaveLength(2);

			const third = await execute<any>('ensureVariantType', {
				name: 'TALLA',
				options: [
					{ label: 'L', value: 'l' },
					{ label: 'S', value: 's' },
					{ label: 'XL', value: 'xl' },
				],
			});
			expect(third.created).toBe(false);
			expect(third.variantType.id).toBe(first.variantType.id);
			expect(third.options.map((o: any) => [o.value, o.created])).toEqual([
				['l', true],
				['s', false],
				['xl', true],
			]);
			expect(changes).toEqual([{ collection: 'variantOptions' }]);
			const allOptions = await flexicms.find({ collection: 'variantOptions', limit: 100, depth: 0 });
			expect(allOptions.docs).toHaveLength(4);
		});

		it('deriva value de label y falla de forma segura con valores ambiguos en la petición', async () => {
			const { flexicms, execute } = await setup();
			const created = await execute<any>('ensureVariantType', {
				name: 'color',
				options: [{ label: 'Rojo' }],
			});
			expect(created.options[0]).toMatchObject({ label: 'Rojo', value: 'rojo', created: true });

			await expect(
				execute('ensureVariantType', {
					name: 'Tela',
					options: [
						{ label: 'Algodón', value: 'algodon' },
						{ label: 'ALGODON', value: 'Algodon' },
					],
				}),
			).rejects.toThrow(/Ambiguous option value/i);
			const types = await flexicms.find({ collection: 'variantTypes', limit: 100, depth: 0 });
			expect(types.docs.map((doc) => (doc as any).name).sort()).toEqual(['color']);

			expect(
				definitions.ensureVariantType.inputSchema.safeParse({ name: 'x', options: [] }).success,
			).toBe(false);
		});
	});

	describe('generateProductVariants (R2)', () => {
		it('valida V7 (enableVariants, tipos, pertenencia de opciones) antes de escribir', async () => {
			const { flexicms, execute } = await setup();
			const talla = await seedTypeWithOptions(flexicms, 'talla', 'Talla', [
				{ label: 'S', value: 's' },
				{ label: 'M', value: 'm' },
			]);
			const color = await seedTypeWithOptions(flexicms, 'color', 'Color', [
				{ label: 'Rojo', value: 'rojo' },
			]);
			const simple = await seedProduct(flexicms, {
				title: 'Camiseta simple',
				slug: 'camiseta-simple',
				enableVariants: false,
			});
			const variable = await seedProduct(flexicms, {
				title: 'Camiseta',
				slug: 'camiseta',
				enableVariants: true,
				variantTypes: [String(talla.type.id)],
			});

			await expect(
				execute('generateProductVariants', {
					product: String(simple.id),
					selections: { [String(talla.type.id)]: [String(talla.options[0].id)] },
				}),
			).rejects.toThrow(/enableVariants/i);
			await expect(
				execute('generateProductVariants', {
					product: 'missing-id',
					selections: { [String(talla.type.id)]: [String(talla.options[0].id)] },
				}),
			).rejects.toThrow(/not found/i);
			await expect(
				execute('generateProductVariants', {
					product: String(variable.id),
					selections: {
						[String(talla.type.id)]: [String(talla.options[0].id)],
						[String(color.type.id)]: [String(color.options[0].id)],
					},
				}),
			).rejects.toThrow(/not configured/i);
			await expect(
				execute('generateProductVariants', {
					product: String(variable.id),
					selections: { [String(talla.type.id)]: [String(color.options[0].id)] },
				}),
			).rejects.toThrow(/does not belong/i);
			expect(
				definitions.generateProductVariants.inputSchema.safeParse({
					product: String(variable.id),
					selections: { [String(talla.type.id)]: [] },
				}).success,
			).toBe(false);
			expect(
				(definitions.generateProductVariants.inputSchema.safeParse({
					product: String(variable.id),
					selections: { [String(talla.type.id)]: [String(talla.options[0].id)] },
					where: {},
				}).success),
			).toBe(false);
			const variantsAfter = await flexicms.find({ collection: 'variants', limit: 100, depth: 0 });
			expect(variantsAfter.docs).toHaveLength(0);
		});

		it('calcula el cartesiano, crea drafts sin title ni sku (V9/D1), salta existentes por combinationKey y marca variants', async () => {
			const { flexicms, execute, changes } = await setup();
			const talla = await seedTypeWithOptions(flexicms, 'talla', 'Talla', [
				{ label: 'S', value: 's' },
				{ label: 'M', value: 'm' },
			]);
			const color = await seedTypeWithOptions(flexicms, 'color', 'Color', [
				{ label: 'Rojo', value: 'rojo' },
				{ label: 'Azul', value: 'azul' },
			]);
			const product = await seedProduct(flexicms, {
				title: 'Camiseta',
				slug: 'camiseta',
				enableVariants: true,
				variantTypes: [String(talla.type.id), String(color.type.id)],
			});

			const originalCreate = flexicms.create.bind(flexicms);
			const createdCalls: Array<Record<string, any>> = [];
			flexicms.create = (async (args: any) => {
				if (args.collection === 'variants') createdCalls.push(args);
				return originalCreate(args);
			}) as typeof flexicms.create;
			try {
				const selections = {
					[String(talla.type.id)]: talla.options.map((doc) => String(doc.id)),
					[String(color.type.id)]: color.options.map((doc) => String(doc.id)),
				};
				const result = await execute<any>('generateProductVariants', {
					product: String(product.id),
					selections,
				});
				expect(result.created).toBe(4);
				expect(result.skipped).toBe(0);
				expect(result.variants).toHaveLength(4);
				expect(changes).toEqual([{ collection: 'variants' }]);
				expect(createdCalls).toHaveLength(4);
				for (const call of createdCalls) {
					expect(call.draft).toBe(true);
					expect(call.data.product).toBe(String(product.id));
					expect(call.data.options).toHaveLength(2);
					expect(call.data).not.toHaveProperty('title');
					expect(call.data).not.toHaveProperty('sku');
				}

				const stored = await flexicms.find({
					collection: 'variants',
					where: { product: { equals: String(product.id) } },
					limit: 100,
					depth: 0,
					showHiddenFields: true,
				});
				expect(stored.docs).toHaveLength(4);
				const comboKeys = new Set<string>();
				const combinations = new Set<string>();
				for (const doc of stored.docs as Record<string, any>[]) {
					expect(doc._status).toBe('draft');
					expect(doc.sku ?? '').toBe('');
					expect(doc.title).toContain('Camiseta');
					expect(doc.combinationKey).toMatch(/^v1:/);
					comboKeys.add(doc.combinationKey);
					combinations.add([...doc.options].sort().join(','));
				}
				expect(comboKeys.size).toBe(4);
				expect(combinations.size).toBe(4);
				for (const variant of result.variants) {
					expect(variant.title).toContain('Camiseta');
				}

				changes.length = 0;
				const rerun = await execute<any>('generateProductVariants', {
					product: String(product.id),
					selections,
				});
				expect(rerun.created).toBe(0);
				expect(rerun.skipped).toBe(4);
				expect(rerun.variants).toEqual([]);
				expect(changes).toEqual([]);
				expect(createdCalls).toHaveLength(4);
			} finally {
				flexicms.create = originalCreate as typeof flexicms.create;
			}
		});

		it('aplica all-or-nothing transaccional y cap MAX_COMBINATIONS', async () => {
			expect(MAX_COMBINATIONS).toBe(256);
			const { flexicms, execute } = await setup();
			const talla = await seedTypeWithOptions(flexicms, 'talla', 'Talla', [
				{ label: 'S', value: 's' },
				{ label: 'M', value: 'm' },
			]);
			const color = await seedTypeWithOptions(flexicms, 'color', 'Color', [
				{ label: 'Rojo', value: 'rojo' },
				{ label: 'Azul', value: 'azul' },
			]);
			const product = await seedProduct(flexicms, {
				title: 'Camiseta rollback',
				slug: 'camiseta-rollback',
				enableVariants: true,
				variantTypes: [String(talla.type.id), String(color.type.id)],
			});
			const originalCreate = flexicms.create.bind(flexicms);
			let variantCreates = 0;
			flexicms.create = (async (args: any) => {
				if (args.collection === 'variants') {
					variantCreates += 1;
					if (variantCreates === 2) throw new Error('forced failure on second variant');
				}
				return originalCreate(args);
			}) as typeof flexicms.create;
			try {
				await expect(
					execute('generateProductVariants', {
						product: String(product.id),
						selections: {
							[String(talla.type.id)]: talla.options.map((doc) => String(doc.id)),
							[String(color.type.id)]: color.options.map((doc) => String(doc.id)),
						},
					}),
				).rejects.toThrow();
			} finally {
				flexicms.create = originalCreate as typeof flexicms.create;
			}
			const afterRollback = await flexicms.find({ collection: 'variants', limit: 100, depth: 0 });
			expect(afterRollback.docs).toHaveLength(0);

			// Cap: 17 x 16 = 272 > 256 combinaciones.
			const bigA = await seedTypeWithOptions(
				flexicms,
				'grande-a',
				'Grande A',
				Array.from({ length: 17 }, (_, index) => ({ label: `A${index}`, value: `a-${index}` })),
			);
			const bigB = await seedTypeWithOptions(
				flexicms,
				'grande-b',
				'Grande B',
				Array.from({ length: 16 }, (_, index) => ({ label: `B${index}`, value: `b-${index}` })),
			);
			const bigProduct = await seedProduct(flexicms, {
				title: 'Producto enorme',
				slug: 'producto-enorme',
				enableVariants: true,
				variantTypes: [String(bigA.type.id), String(bigB.type.id)],
			});
			await expect(
				execute('generateProductVariants', {
					product: String(bigProduct.id),
					selections: {
						[String(bigA.type.id)]: bigA.options.map((doc) => String(doc.id)),
						[String(bigB.type.id)]: bigB.options.map((doc) => String(doc.id)),
					},
				}),
			).rejects.toThrow(/exceeds the maximum of 256/i);
			expect((await flexicms.find({ collection: 'variants', limit: 100, depth: 0 })).docs).toHaveLength(0);
		});
	});

	describe('setProductCategories (R3)', () => {
		it('resuelve hoja+ancestros, soporta append/replace/includeAncestors y marca products', async () => {
			const { flexicms, execute, changes } = await setup();
			const ropa = await createCategory(flexicms, { title: 'Ropa', slug: 'ropa' });
			const camisetas = await createCategory(flexicms, {
				title: 'Camisetas',
				slug: 'camisetas',
				parent: String(ropa.id),
			});
			const sudaderas = await createCategory(flexicms, {
				title: 'Sudaderas',
				slug: 'sudaderas',
				parent: String(ropa.id),
			});
			const product = await seedProduct(flexicms, {
				title: 'Producto limpio',
				slug: 'producto-limpio',
				enableVariants: false,
				categories: [],
			});

			const first = await execute<any>('setProductCategories', {
				product: String(product.id),
				categories: [String(camisetas.id)],
			});
			const ropaId = String(ropa.id);
			const camisetasId = String(camisetas.id);
			expect([...first.categories].sort()).toEqual([camisetasId, ropaId].sort());
			expect(changes).toEqual([{ collection: 'products' }]);
			let stored = await flexicms.findByID({ collection: 'products', id: String(product.id), depth: 0 });
			expect([...((stored?.categories as string[]) ?? [])].sort()).toEqual(
				[camisetasId, ropaId].sort(),
			);

			const appended = await execute<any>('setProductCategories', {
				product: String(product.id),
				categories: [String(sudaderas.id)],
				append: true,
			});
			expect([...appended.categories].sort()).toEqual(
				[camisetasId, ropaId, String(sudaderas.id)].sort(),
			);
			stored = await flexicms.findByID({ collection: 'products', id: String(product.id), depth: 0 });
			expect([...((stored?.categories as string[]) ?? [])].sort()).toEqual(
				[camisetasId, ropaId, String(sudaderas.id)].sort(),
			);

			const replaced = await execute<any>('setProductCategories', {
				product: String(product.id),
				categories: [String(sudaderas.id)],
			});
			expect([...replaced.categories].sort()).toEqual([String(sudaderas.id), ropaId].sort());

			const noAncestors = await execute<any>('setProductCategories', {
				product: String(product.id),
				categories: [String(camisetas.id)],
				includeAncestors: false,
			});
			expect(noAncestors.categories).toEqual([camisetasId]);
		});

		it('protege ciclos en parent y valida IDs inexistentes sin escribir', async () => {
			const { flexicms, execute, changes } = await setup();
			const a = await createCategory(flexicms, { title: 'A', slug: 'a' });
			const b = await createCategory(flexicms, { title: 'B', slug: 'b', parent: String(a.id) });
			await flexicms.update({
				collection: 'product_categories',
				id: String(a.id),
				data: { parent: String(b.id) },
			});
			const product = await seedProduct(flexicms, {
				title: 'Producto ciclo',
				slug: 'producto-ciclo',
				enableVariants: false,
				categories: [],
			});

			await expect(
				execute('setProductCategories', {
					product: String(product.id),
					categories: ['missing-category-id'],
				}),
			).rejects.toThrow(/Unknown product_categories IDs/i);
			expect(changes).toEqual([]);

			const result = await execute<any>('setProductCategories', {
				product: String(product.id),
				categories: [String(a.id)],
			});
			expect([...result.categories].sort()).toEqual([String(a.id), String(b.id)].sort());
			expect(new Set(result.categories).size).toBe(2);
		});
	});
});
