import assert from 'node:assert/strict';

import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { applyProductVariationsMigration, planProductVariationsMigration } from '@flexicms/core/commerce/product-variations-migration';
import products from '../src/collections/products';
import variantTypes from '../src/collections/variant-types';
import variantOptions from '../src/collections/variant-options';
import variants from '../src/collections/variants';
import media from '../src/collections/media';
import { MemoryDatabase } from './lib/memory-db';

const ids = {
	type: '00000000-0000-4000-8000-000000000001',
	gold: '00000000-0000-4000-8000-000000000002',
	silver: '00000000-0000-4000-8000-000000000003',
	product: '00000000-0000-4000-8000-000000000004',
	goldVariant: '00000000-0000-4000-8000-000000000005',
	silverVariant: '00000000-0000-4000-8000-000000000006',
};

const legacy: Parameters<typeof planProductVariationsMigration>[0] = {
	productOptions: [{ id: ids.type, name: 'Acabado', slug: 'acabado', displayAs: 'buttons' }],
	productOptionValues: [
		{ id: ids.gold, option: ids.type, label: 'Dorado', value: 'dorado', swatchColor: '#d4af37' },
		{ id: ids.silver, option: ids.type, label: 'Plateado', value: 'plateado' },
	],
	products: [{
		id: ids.product,
		title: 'Collar',
		slug: 'collar',
		options: [{ option: ids.type, values: [ids.gold, ids.silver] }],
	}],
	productVariants: [
		{ id: ids.goldVariant, product: ids.product, optionValues: [ids.gold], sku: 'COL-GOLD', priceMinor: 1890, currency: 'EUR', stock: 2, active: true },
		{ id: ids.silverVariant, product: ids.product, optionValues: [ids.silver], sku: 'COL-SILVER', priceMinor: 1990, currency: 'EUR', stock: 3, active: true },
	],
};

const plan = planProductVariationsMigration(legacy);
assert.deepEqual(plan.issues, []);
assert.equal(plan.counts.variantTypes, 1);
assert.equal(plan.counts.variantOptions, 2);
assert.equal(plan.counts.variants, 2);
assert.deepEqual(plan.variantTypes[0]?.data, { label: 'Acabado', name: 'acabado', displayAs: 'buttons' });
assert.deepEqual(plan.products[0]?.data.variantTypes, [ids.type]);
assert.equal(plan.products[0]?.data.enableVariants, true);
assert.deepEqual(plan.variants[0]?.data.options, [ids.gold]);
assert.equal(plan.variants[0]?.data.priceInEUR, 1890, 'los céntimos EUR se conservan sin conversión');
assert.equal(plan.variants[0]?.data.inventory, 2);

const blockedUSD = planProductVariationsMigration({
	...legacy,
	productVariants: [{ ...legacy.productVariants[0], currency: 'USD' }],
});
assert.ok(blockedUSD.issues.some((issue) => issue.includes("currency 'USD'")), 'la migración no convierte USD a EUR');

async function legacyDatabase(): Promise<MemoryDatabase> {
	const memory = new MemoryDatabase();
	for (const [name, columns] of [
		['products', [{ name: 'title', type: 'text' }, { name: 'slug', type: 'text' }, { name: 'body', type: 'textarea' }, { name: 'options', type: 'json' }]],
		['product_options', [{ name: 'name', type: 'text' }, { name: 'slug', type: 'text' }]],
		['product_option_values', [{ name: 'option', type: 'text' }, { name: 'label', type: 'text' }, { name: 'value', type: 'text' }]],
		['product_variants', [{ name: 'product', type: 'text' }, { name: 'optionValues', type: 'relationship', relationTo: 'product_option_values', hasMany: true }]],
	] as const) {
		await memory.createTable(name, columns as never);
	}
	for (const row of legacy.products) await memory.create('products', row);
	for (const row of legacy.productOptions) await memory.create('product_options', row);
	for (const row of legacy.productOptionValues) await memory.create('product_option_values', row);
	for (const row of legacy.productVariants) await memory.create('product_variants', row);
	return memory;
}

const memory = await legacyDatabase();

const config: FlexiCmsConfig = {
	name: 'variations-migration-test',
	db: memory,
	collections: [media, products, variantTypes, variantOptions, variants],
};
const applied = await applyProductVariationsMigration(memory, config, legacy, plan);
assert.equal(applied.created.variants, 2);
assert.equal(applied.created.variantOptions, 2);
assert.equal(applied.created.variantTypes, 1);
assert.equal(applied.archived, 6);
assert.equal((await memory.get('variants', ids.goldVariant))?.priceInEUR, 1890);
assert.deepEqual((await memory.get('products', ids.product))?.variantTypes, [ids.type]);
assert.equal((await memory.get('products', ids.product))?.enableVariants, true);
assert.equal(await memory.count('product_variations_legacy_backup'), 6);
assert.equal(await memory.count('product_variants'), 2, 'la migración no elimina tablas legacy');

const rerun = await applyProductVariationsMigration(memory, config, legacy, plan);
assert.deepEqual(rerun.created, { variantTypes: 0, variantOptions: 0, variants: 0, products: 0 });
assert.equal(rerun.archived, 0, 'la copia legacy es idempotente');

const rollbackMemory = await legacyDatabase();
rollbackMemory.failCreateFor = 'variantOptions';
const rollbackConfig: FlexiCmsConfig = { ...config, name: 'variations-migration-rollback-test', db: rollbackMemory };
await assert.rejects(applyProductVariationsMigration(rollbackMemory, rollbackConfig, legacy, plan), /simulated database create failure/);
assert.equal(await rollbackMemory.count('variantTypes'), 0, 'rollback elimina la escritura previa dentro de la transacción');
assert.equal(await rollbackMemory.count('product_variations_legacy_backup'), 0, 'rollback conserva el origen sin dejar snapshots parciales');
assert.equal(await rollbackMemory.count('product_variants'), 2, 'las filas legacy permanecen después del fallo');
const recovered = await applyProductVariationsMigration(rollbackMemory, rollbackConfig, legacy, plan);
assert.equal(recovered.created.variants, 2, 'se puede reintentar tras corregir el fallo');

console.log('Product variations migration checks passed.');
