import assert from 'node:assert/strict';

import type { FlexiCmsConfig } from '@flexicms/core/flexi';
import { buildJoinCreatePrefill } from '@flexicms/core/admin/join-create-prefill';
import { formatDraftValue, serializeDraftValue } from '@flexicms/core/admin/field-form';
import { getCollection as getRawCollection, validateConfig } from '@flexicms/core/flexi/config-helpers';
import { createFlexicms } from '@flexicms/core/local-api';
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

const config: FlexiCmsConfig = {
	name: 'join-create-prefill-test',
	db: new VersionsMemoryDatabase(),
	collections: [media, productCategories, products, variantTypes, variantOptions, variants],
};
assert.deepEqual(validateConfig(config), []);

const flexicms = createFlexicms(config);
const parent = await flexicms.create({
	collection: 'variantTypes',
	data: { label: 'Acabado', name: 'acabado', displayAs: 'buttons' },
});
const parentCollection = getRawCollection(config, 'variantTypes');
const targetCollection = getRawCollection(config, 'variantOptions');
assert.ok(parentCollection && targetCollection);

const initial = buildJoinCreatePrefill({
	parentCollection,
	targetCollection,
	joinPath: 'options',
	parentDoc: parent,
});
assert.deepEqual(initial, { variantType: { id: parent.id, label: 'Acabado' } });

const optionField = targetCollection.fields.find((field) => 'name' in field && field.name === 'variantType');
assert.ok(optionField && optionField.type === 'relationship');
const formatters = { stringify: String, resolveDefault: String };
const draftValue = formatDraftValue(optionField, initial?.variantType, 'create', formatters, true);
assert.equal(draftValue, String(parent.id));
assert.equal(serializeDraftValue(optionField, draftValue), String(parent.id));

const child = await flexicms.create({
	collection: 'variantOptions',
	data: {
		...initial,
		variantType: serializeDraftValue(optionField, draftValue),
		label: 'Dorado',
		value: 'dorado',
	},
});
assert.equal(child.variantType, parent.id, 'el hijo persiste la relación en el campo on');

const populatedParent = await flexicms.findByID({
	collection: 'variantTypes',
	id: String(parent.id),
	depth: 0,
});
assert.ok(populatedParent && typeof populatedParent.options === 'object');
assert.equal((populatedParent.options as { docs: Record<string, unknown>[] }).docs[0]?.id, child.id);

const product = await flexicms.create({
	collection: 'products',
	data: { title: 'Collar', slug: 'collar', enableVariants: true, variantTypes: [parent.id] },
});
const productCollection = getRawCollection(config, 'products');
const variantsCollection = getRawCollection(config, 'variants');
assert.ok(productCollection && variantsCollection);
const variantInitial = buildJoinCreatePrefill({
	parentCollection: productCollection,
	targetCollection: variantsCollection,
	joinPath: 'variants',
	parentDoc: product,
});
assert.deepEqual(variantInitial, { product: { id: product.id, title: 'Collar' } });

assert.equal(buildJoinCreatePrefill({
	parentCollection,
	targetCollection,
	joinPath: 'missingJoin',
	parentDoc: parent,
}), null, 'no acepta un join que no esté declarado en el padre');
assert.equal(buildJoinCreatePrefill({
	parentCollection,
	targetCollection,
	joinPath: 'options',
	parentDoc: { name: 'Sin ID' },
}), null, 'no prellena desde un padre no persistido');

const disabledParent = {
	...parentCollection,
	fields: parentCollection.fields.map((field) =>
		'name' in field && field.name === 'options' ? { ...field, admin: { allowCreate: false } } : field,
	),
};
assert.equal(buildJoinCreatePrefill({
	parentCollection: disabledParent,
	targetCollection,
	joinPath: 'options',
	parentDoc: parent,
}), null, 'respeta admin.allowCreate=false');

const disabledVariantsJoin = {
	...productCollection,
	fields: productCollection.fields.map((field) =>
		'name' in field && field.name === 'variants' ? { ...field, admin: { allowCreate: false } } : field,
	),
};
assert.equal(buildJoinCreatePrefill({
	parentCollection: disabledVariantsJoin,
	targetCollection: variantsCollection,
	joinPath: 'variants',
	parentDoc: product,
}), null, 'el join de productos respeta allowCreate=false al abrir una variante');

console.log('Join create prefill checks passed.');
