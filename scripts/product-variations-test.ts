import assert from 'node:assert/strict';

import type { FlexiCmsConfig } from '../src/lib/flexi';
import type { ValidateContext } from '../src/lib/flexi/types';
import { validateConfig } from '../src/lib/flexi/config-helpers';
import { rehydrateFieldFunction, serializeFieldFunction } from '../src/lib/flexi/field-functions';
import { createFlexicms, ValidationError } from '../src/lib/local-api';
import { composeVariantTitle, loadVariantOptionGroups } from '../src/lib/commerce/variant-option-groups';
import { seedJewelryProducts } from '../src/lib/commerce/seed-jewelry-products';
import { MemoryDatabase } from './lib/memory-db';
import media from '../src/collections/media';
import products from '../src/collections/products';
import productCategories from '../src/collections/product-categories';
import variantTypes from '../src/collections/variant-types';
import variantOptions from '../src/collections/variant-options';
import variants from '../src/collections/variants';

class VersionsMemoryDatabase extends MemoryDatabase {
	getVersionsTableName(slug: string, scope: 'collection' | 'global'): string {
		return scope === 'global' ? `_global_${slug}_versions` : `_${slug}_versions`;
	}

	async ensureVersionStore(name: string): Promise<void> {
		if (!(await this.tableExists(name))) await this.createTable(name, []);
	}
}

const validationContext: ValidateContext = { data: {}, siblingData: {} };
const field = (fields: typeof variants.fields, name: string) => fields.find(
	(item) => 'name' in item && item.name === name,
);
const validateInAdmin = (target: typeof variants.fields, name: string, value: unknown): unknown => {
	const serialized = serializeFieldFunction(field(target, name)?.validate);
	return rehydrateFieldFunction<(input: unknown, ctx: ValidateContext) => true | string>(serialized)?.(value, validationContext);
};

assert.equal(variantTypes.slug, 'variantTypes');
assert.equal(variantOptions.slug, 'variantOptions');
assert.equal(variants.slug, 'variants');
const productFieldNames = products.fields.flatMap((item) => 'name' in item && typeof item.name === 'string' ? [item.name] : []);
assert.deepEqual(productFieldNames.filter((name) =>
	['enableVariants', 'variantTypes', 'variants', 'inventory', 'priceInEUREnabled', 'priceInEUR'].includes(name),
), ['inventory', 'enableVariants', 'variantTypes', 'variants']);
const pricingFieldNames = products.fields.flatMap((item) =>
	'fields' in item ? item.fields.flatMap((nested) => 'name' in nested ? [nested.name] : []) : [],
);
assert.deepEqual(pricingFieldNames, ['priceInEUREnabled', 'priceInEUR']);
assert.equal(field(variants.fields, 'options')?.type, 'relationship');
assert.equal(field(variants.fields, 'options')?.relationTo, 'variantOptions');
assert.equal(field(variants.fields, 'options')?.hasMany, true);
assert.equal(field(variants.fields, 'title')?.required, undefined, 'el title derivado no bloquea el draft antes de cargar opciones');
assert.equal(field(variants.fields, 'title')?.admin?.readOnly, true, 'el title se administra como valor derivado');
const legacyOptionsField = products.fields.find((item) => 'name' in item && item.name === 'options');
assert.equal(legacyOptionsField?.type, 'json');
assert.equal(legacyOptionsField?.hidden, true);
assert.equal(legacyOptionsField?.writeProtected, true);

assert.equal(validateInAdmin(variants.fields, 'priceInEUR', '1890'), true, 'el Admin puede enviar los céntimos como string');
assert.notEqual(validateInAdmin(variants.fields, 'priceInEUR', '1890.5'), true, 'el precio requiere céntimos enteros');
assert.match(String(validateInAdmin(variants.fields, 'priceInEUR', '-1')), /no puede ser negativo/);
assert.equal(validateInAdmin(variants.fields, 'compareAtPriceInEUR', ''), true, 'el precio anterior opcional puede quedar vacío');
assert.equal(validateInAdmin(variants.fields, 'inventory', '0'), true);
assert.match(String(validateInAdmin(variants.fields, 'inventory', '-1')), /no pueden ser negativas/);

const db = new VersionsMemoryDatabase();
const config: FlexiCmsConfig = {
	name: 'product-variations-test',
	db,
	collections: [media, productCategories, products, variantTypes, variantOptions, variants],
};
assert.deepEqual(validateConfig(config), []);

const flexicms = createFlexicms(config);
const color = await flexicms.create({ collection: 'variantTypes', data: { label: 'Color', name: 'color', displayAs: 'swatches' } });
const size = await flexicms.create({ collection: 'variantTypes', data: { label: 'Size', name: 'size', displayAs: 'buttons' } });
const red = await flexicms.create({ collection: 'variantOptions', data: { variantType: color.id, label: 'Red', value: 'red', swatchColor: '#c00' } });
const blue = await flexicms.create({ collection: 'variantOptions', data: { variantType: color.id, label: 'Blue', value: 'blue', swatchColor: '#00c' } });
const green = await flexicms.create({ collection: 'variantOptions', data: { variantType: color.id, label: 'Green', value: 'green' } });
const small = await flexicms.create({ collection: 'variantOptions', data: { variantType: size.id, label: 'Small', value: 'small' } });
const medium = await flexicms.create({ collection: 'variantOptions', data: { variantType: size.id, label: 'Medium', value: 'medium' } });
const emptyType = await flexicms.create({ collection: 'variantTypes', data: { label: 'Material', name: 'material' } });

const product = await flexicms.create({
	collection: 'products',
	data: {
		title: 'Linen shirt',
		slug: 'linen-shirt',
		enableVariants: true,
		variantTypes: [color.id, size.id],
	},
});

const variantData = {
	product: product.id,
	options: [red.id, small.id],
	sku: 'LIN-RED-S',
	priceInEUREnabled: true,
	priceInEUR: '1299',
	inventory: '4',
};
const variant = await flexicms.create({ collection: 'variants', data: variantData });
assert.equal(variant.title, 'Linen shirt — Red — Small', 'el servidor deriva el título de producto y opciones');
const blueMediumVariant = await flexicms.create({
	collection: 'variants',
	data: { ...variantData, title: 'No conservar este título', options: [blue.id, medium.id], sku: 'LIN-BLUE-M', priceInEUR: 1499 },
});
assert.equal(blueMediumVariant.title, 'Linen shirt — Blue — Medium', 'el servidor recalcula el título, no confía en un valor manual');
const storedVariant = await flexicms.findByID({ collection: 'variants', id: String(variant.id), depth: 0, showHiddenFields: true });
assert.equal(storedVariant?.combinationKey, `v1:${product.id}:${[red.id, small.id].sort().join(',')}`);
assert.equal(storedVariant?.priceInEUR, 1299);
assert.equal(storedVariant?.inventory, 4);
assert.equal(storedVariant?.currency, undefined, 'la moneda del modelo canónico es siempre EUR');

// A product selects types, not a per-product subset: every value of its types is eligible.
const unrestrictedVariant = await flexicms.create({
	collection: 'variants',
	data: { ...variantData, options: [green.id, small.id], sku: 'LIN-GREEN-S' },
});
assert.ok(unrestrictedVariant.id);

const simpleProduct = await flexicms.create({
	collection: 'products',
	data: {
		title: 'Simple accessory',
		slug: 'simple-accessory',
		inventory: '3',
		priceInEUREnabled: true,
		priceInEUR: '1890',
	},
});
assert.equal(simpleProduct.inventory, 3);
assert.equal(simpleProduct.priceInEUR, 1890);

const rejectValidation = async (name: string, action: () => Promise<unknown>, message: RegExp): Promise<void> => {
	await assert.rejects(action, (error: unknown) => {
		assert.ok(error instanceof ValidationError, `${name}: esperaba ValidationError, recibió ${String(error)}`);
		assert.match(error.errors.map(({ message: item }) => item).join(' '), message, name);
		return true;
	});
};

await rejectValidation(
	'producto con variantes debe seleccionar tipos',
	() => flexicms.create({ collection: 'products', data: { title: 'Missing types', slug: 'missing-types', enableVariants: true } }),
	/Selecciona al menos un tipo/,
);

const strictDraftProducts: typeof products = {
	...products,
	versions: { drafts: { autosave: true, validate: true } },
};
const strictDraftDB = new VersionsMemoryDatabase();
const strictDraftFlexicms = createFlexicms({
	...config,
	name: 'product-variations-strict-drafts-test',
	db: strictDraftDB,
	collections: [media, productCategories, strictDraftProducts, variantTypes, variantOptions, variants],
});
const strictDraftProduct = await strictDraftFlexicms.create({
	collection: 'products',
	data: { title: 'Strict draft', slug: 'strict-draft', enableVariants: false },
	draft: true,
});
await rejectValidation(
	'drafts.validate=true keeps custom product completeness validation enabled',
	() => strictDraftFlexicms.update({
		collection: 'products',
		id: String(strictDraftProduct.id),
		data: { enableVariants: true },
		autosave: true,
	}),
	/Selecciona al menos un tipo/,
);

const initiallyIncompleteProductDraft = await flexicms.create({
	collection: 'products',
	data: { title: 'Initially incomplete draft', slug: 'initially-incomplete-draft', enableVariants: true },
	draft: true,
});
assert.equal(initiallyIncompleteProductDraft._status, 'draft', 'draft mode is exposed to beforeValidate hooks on create');

const draftVariantProduct = await flexicms.create({
	collection: 'products',
	data: { title: 'Draft without variant types', slug: 'draft-without-variant-types', enableVariants: false },
	draft: true,
});
const autosavedIncompleteProduct = await flexicms.update({
	collection: 'products',
	id: String(draftVariantProduct.id),
	data: { enableVariants: true },
	autosave: true,
	autosaveRevision: 1,
}) as Record<string, unknown>;
assert.equal(autosavedIncompleteProduct.enableVariants, true, 'autosave can persist an intermediate variant configuration');
assert.equal(autosavedIncompleteProduct._status, 'draft');
const incompleteProductHistory = await flexicms.findVersions({
	collection: 'products',
	where: { parent: { equals: String(draftVariantProduct.id) } },
});
assert.equal(
	incompleteProductHistory.docs.find((version) => version.autosave)?.version.enableVariants,
	true,
	'the incomplete configuration is persisted in the autosave snapshot',
);
await rejectValidation(
	'publishing a product still requires at least one variant type',
	() => flexicms.update({
		collection: 'products',
		id: String(draftVariantProduct.id),
		data: { enableVariants: true, _status: 'published' },
		draft: true,
	}),
	/Selecciona al menos un tipo/,
);

await rejectValidation(
	'no permite habilitar un tipo sin valores',
	() => flexicms.create({
		collection: 'products',
		data: { title: 'Empty type', slug: 'empty-type', enableVariants: true, variantTypes: [emptyType.id] },
	}),
	/al menos una opción/,
);
await rejectValidation(
	'exige un valor por cada tipo',
	() => flexicms.create({ collection: 'variants', data: { ...variantData, sku: 'LIN-RED', options: [red.id] } }),
	/exactamente una opción por cada tipo/,
);
await rejectValidation(
	'impide dos opciones del mismo tipo',
	() => flexicms.create({ collection: 'variants', data: { ...variantData, sku: 'LIN-RED-BLUE', options: [red.id, blue.id] } }),
	/como máximo una opción por tipo/,
);
await rejectValidation(
	'impide combinaciones duplicadas aunque cambie el orden',
	() => flexicms.create({ collection: 'variants', data: { ...variantData, sku: 'LIN-S-RED', options: [small.id, red.id] } }),
	/Ya existe una variante con esta combinación/,
);
await rejectValidation(
	'rechaza precios fraccionarios en céntimos',
	() => flexicms.create({
		collection: 'variants',
		data: { ...variantData, sku: 'LIN-DECIMAL', options: [red.id, medium.id], priceInEUR: 1299.5 },
	}),
	/entero en céntimos/,
);
await rejectValidation(
	'rechaza existencias fraccionarias',
	() => flexicms.create({
		collection: 'variants',
		data: { ...variantData, sku: 'LIN-STOCK-DECIMAL', options: [blue.id, small.id], inventory: 1.5 },
	}),
	/número entero/,
);
await rejectValidation(
	'impide repetir valores normalizados en el mismo tipo',
	() => flexicms.create({ collection: 'variantOptions', data: { variantType: color.id, label: 'RED', value: ' RED ' } }),
	/Ya existe ese valor para este tipo/,
);
await rejectValidation(
	'impide repetir el nombre estable de un tipo con distinto casing',
	() => flexicms.create({ collection: 'variantTypes', data: { label: 'COLOR', name: ' COLOR ' } }),
	/Ya existe un tipo con ese name/,
);
await rejectValidation(
	'impide cambiar la lista de tipos mientras haya variantes',
	() => flexicms.update({ collection: 'products', id: String(product.id), data: { variantTypes: [color.id] } }),
	/No cambies los tipos/,
);
await rejectValidation(
	'impide desactivar variantes mientras haya documentos de variante',
	() => flexicms.update({ collection: 'products', id: String(product.id), data: { enableVariants: false } }),
	/Elimina las variantes/,
);
await rejectValidation(
	'impide crear una variante para un producto simple',
	() => flexicms.create({ collection: 'variants', data: { ...variantData, product: simpleProduct.id, sku: 'SIMPLE-001' } }),
	/no tiene activadas las variantes/,
);
await rejectValidation(
	'requiere un precio cuando priceInEUREnabled está activo',
	() => flexicms.create({ collection: 'variants', data: { ...variantData, sku: 'LIN-NO-PRICE', options: [blue.id, small.id], priceInEUR: undefined } }),
	/Introduce el precio en EUR/,
);

const updated = await flexicms.update({ collection: 'variants', id: String(variant.id), data: { inventory: '7' } });
assert.ok(updated && !('docs' in updated));
assert.equal((updated as Record<string, unknown>).inventory, 7);
assert.equal((updated as Record<string, unknown>).combinationKey, undefined, 'las claves internas no se exponen por defecto');
const updatedWithInternal = await flexicms.findByID({ collection: 'variants', id: String(variant.id), depth: 0, showHiddenFields: true });
assert.equal(updatedWithInternal?.combinationKey, storedVariant?.combinationKey);

const rawProduct = await flexicms.findByID({ collection: 'products', id: String(product.id), depth: 0 });
assert.ok(Array.isArray(rawProduct?.variantTypes));
assert.equal(typeof (rawProduct?.variantTypes as unknown[])[0], 'string');
assert.equal(rawProduct?.options, undefined, 'el shim legacy se oculta en la API ordinaria');

const populatedProduct = await flexicms.findByID({ collection: 'products', id: String(product.id), depth: 1 });
assert.ok(populatedProduct && typeof populatedProduct.variants === 'object');
assert.equal((populatedProduct?.variantTypes as Record<string, unknown>[])[0]?.label, 'Color');
const joinedVariants = (populatedProduct?.variants as { docs: Record<string, unknown>[] }).docs;
assert.equal(joinedVariants.length, 3);
for (const joinedVariant of joinedVariants) {
	assert.equal(joinedVariant.product, product.id, 'la relación inversa no repuebla el producto padre');
	assert.ok(Array.isArray(joinedVariant.options));
	assert.equal((joinedVariant.options as Record<string, unknown>[]).length, 2);
}

const typeJoin = await flexicms.findByID({ collection: 'variantTypes', id: String(color.id), depth: 1 });
assert.ok(typeJoin && typeof typeJoin.options === 'object');
assert.equal((typeJoin.options as { docs: Record<string, unknown>[] }).docs.length, 3);

const selectorGroups = await loadVariantOptionGroups({ flexicms, productID: String(product.id) });
assert.equal(selectorGroups.productTitle, 'Linen shirt');
assert.deepEqual(selectorGroups.groups.map((group) => group.label), ['Color', 'Size']);
assert.deepEqual(selectorGroups.groups[0]?.options.map((option) => option.label), ['Blue', 'Green', 'Red']);
assert.equal(selectorGroups.groups[0]?.options.find((option) => option.id === red.id)?.swatchColor, '#c00');
assert.equal(composeVariantTitle('Collar de mariposas', [{
	id: 'finish',
	label: 'Acabado',
	name: 'finish',
	displayAs: 'dropdown',
	options: [{ id: 'bronze', label: 'Bronce', value: 'bronze' }],
}], ['bronze']), 'Collar de mariposas — Bronce');

await rejectValidation(
	'no permite eliminar una opción usada por una variante',
	() => flexicms.delete({ collection: 'variantOptions', id: String(red.id) }),
	/No puedes eliminar una opción/,
);
await rejectValidation(
	'no permite mover una opción utilizada a otro tipo',
	() => flexicms.update({ collection: 'variantOptions', id: String(red.id), data: { variantType: size.id } }),
	/No puedes mover una opción/,
);
await rejectValidation(
	'no permite eliminar un tipo con opciones',
	() => flexicms.delete({ collection: 'variantTypes', id: String(color.id) }),
	/No puedes eliminar un tipo/,
);
await rejectValidation(
	'no permite eliminar el producto mientras conserve variantes',
	() => flexicms.delete({ collection: 'products', id: String(product.id) }),
	/No puedes eliminar un producto que todavía tiene variantes/,
);

const seedDatabase = new VersionsMemoryDatabase();
const seedFlexicms = createFlexicms({
	...config,
	name: 'product-variations-seed-test',
	db: seedDatabase,
});
const seedFirstRun = await seedJewelryProducts(seedFlexicms);
assert.equal(seedFirstRun.productsCreated, 3);
assert.equal(seedFirstRun.variantsCreated, 6);
const seededVariant = await seedFlexicms.find({ collection: 'variants', where: { sku: { equals: 'COL-PECES-DORADO' } }, limit: 1, depth: 0 });
assert.equal(seededVariant.docs[0]?.priceInEUR, 1890);
await seedFlexicms.update({ collection: 'variants', id: String(seededVariant.docs[0]?.id), data: { inventory: 9 } });
const seedSecondRun = await seedJewelryProducts(seedFlexicms);
assert.equal(seedSecondRun.productsCreated, 0);
assert.equal(seedSecondRun.variantsCreated, 0);
assert.equal(seedSecondRun.variantsUnchanged, 6);
const seededAfterRerun = await seedFlexicms.findByID({ collection: 'variants', id: String(seededVariant.docs[0]?.id), depth: 0 });
assert.equal(seededAfterRerun?.inventory, 9, 'repetir el seed no sobrescribe el inventario existente');

console.log('Payload-shaped product variations checks passed.');
