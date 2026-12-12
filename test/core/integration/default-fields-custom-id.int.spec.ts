/**
 * Overrides de campos generados (specs `fields/default-fields`):
 * custom ID (`text`/`number`, required o hook) y override de `deletedAt`
 * con trash (config-only; el valor sigue gestionado por delete/restore).
 */
import assert from 'node:assert/strict';
import { it } from 'vitest';
import type { Collection, FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { createFlexicms } from '@flexicms/core/local-api/instance';
import { collectionSchemaFields, setFlexicmsConfig } from '@flexicms/core/collections';
import { MemoryDatabase } from '../../__helpers/memory-db';

const textIDs: Collection = {
	slug: 'text_ids',
	labels: { singular: 'Text ID', plural: 'Text IDs' },
	fields: [{ name: 'id', type: 'text', required: true }, { name: 'title', type: 'text' }],
	access: { read: () => true },
};

const numberIDs: Collection = {
	slug: 'number_ids',
	labels: { singular: 'Number ID', plural: 'Number IDs' },
	fields: [{ name: 'id', type: 'number', required: true }, { name: 'title', type: 'text' }],
	access: { read: () => true },
};

const hookIDs: Collection = {
	slug: 'hook_ids',
	labels: { singular: 'Hook ID', plural: 'Hook IDs' },
	fields: [
		{ name: 'id', type: 'text', hooks: { beforeChange: [() => `gen-${Date.now()}`] } },
		{ name: 'title', type: 'text' },
	],
	access: { read: () => true },
};

const duplicateIDs: Collection = {
	slug: 'duplicate_ids',
	labels: { singular: 'Duplicate ID', plural: 'Duplicate IDs' },
	fields: [
		{ name: 'id', type: 'text', required: true, hooks: { beforeDuplicate: [() => `copy-${Date.now()}`] } },
		{ name: 'title', type: 'text' },
	],
	access: { read: () => true },
};

const trashed: Collection = {
	slug: 'trash_override',
	labels: { singular: 'Trashed', plural: 'Trashed' },
	trash: true,
	fields: [
		{ name: 'title', type: 'text' },
		{ name: 'deletedAt', type: 'date', label: 'Borrado' },
	],
	access: { read: () => true },
};

const config: FlexiCmsConfig = {
	name: 'default-fields-custom-id-test',
	db: new MemoryDatabase(),
	collections: [textIDs, numberIDs, hookIDs, duplicateIDs, trashed],
};
setFlexicmsConfig(config);
const flexicms = createFlexicms(config);
type Doc = Record<string, unknown>;
const doc = (value: unknown): Doc => value as Doc;
const idOf = (value: unknown): string | number => doc(value).id as string | number;

it('ID custom text: se respeta el valor, falta required falla y rechaza / y .', async () => {
	const created = await flexicms.create({ collection: 'text_ids', data: { id: 'sku-1', title: 'uno' } });
	assert.equal(idOf(created), 'sku-1');
	assert.equal(doc(await flexicms.findByID({ collection: 'text_ids', id: 'sku-1' })).id, 'sku-1');
	await assert.rejects(
		flexicms.create({ collection: 'text_ids', data: { title: 'sin id' } }),
		(error: { errors?: { field: string; message: string }[] }) =>
			error.errors?.some((e) => e.field === 'id' && /obligatorio/i.test(e.message)) === true,
	);
	await assert.rejects(
		flexicms.create({ collection: 'text_ids', data: { id: 'a/b', title: 'malo' } }),
		/no puede contener/,
	);
});

it('ID custom number: se respeta como número y funciona en find/update/delete', async () => {
	const created = await flexicms.create({ collection: 'number_ids', data: { id: 42, title: 'cuarenta y dos' } });
	assert.equal(idOf(created), 42);
	assert.equal(doc(await flexicms.findByID({ collection: 'number_ids', id: 42 })).title, 'cuarenta y dos');
	const updated = await flexicms.update({ collection: 'number_ids', id: 42, data: { title: 'actualizado' } });
	assert.equal(doc(updated).title, 'actualizado');
	await flexicms.delete({ collection: 'number_ids', id: 42 });
	assert.equal(await flexicms.findByID({ collection: 'number_ids', id: 42, disableErrors: true }), null);
});

it('ID custom number rechaza decimales', async () => {
	await assert.rejects(
		flexicms.create({ collection: 'number_ids', data: { id: 1.5, title: 'decimal' } }),
		/entero/,
	);
});

it('duplicate con ID custom exige hook que genere el ID y respeta el generado', async () => {
	await flexicms.create({ collection: 'text_ids', data: { id: 'dup-source', title: 'origen' } });
	await assert.rejects(
		flexicms.duplicate({ collection: 'text_ids', id: 'dup-source' }),
		/beforeDuplicate/,
	);
	await flexicms.create({ collection: 'duplicate_ids', data: { id: 'dup-origin', title: 'origen' } });
	const copy = doc(await flexicms.duplicate({ collection: 'duplicate_ids', id: 'dup-origin' }));
	assert.notEqual(idOf(copy), 'dup-origin');
	assert.match(String(idOf(copy)), /^copy-\d+$/);
	assert.equal(copy.title, 'origen');
});

it('ID custom generado por hook beforeChange', async () => {
	const created = await flexicms.create({ collection: 'hook_ids', data: { title: 'gen' } });
	assert.match(String(idOf(created)), /^gen-\d+$/);
	assert.equal(doc(await flexicms.findByID({ collection: 'hook_ids', id: idOf(created) })).title, 'gen');
});

it('override de deletedAt: no duplica el campo, trash sigue gestionando el valor', async () => {
	const fields = collectionSchemaFields(trashed, config);
	assert.equal(fields.filter((field) => field.name === 'deletedAt').length, 1);
	const created = await flexicms.create({ collection: 'trash_override', data: { title: 'uno' } });
	const id = idOf(created);
	const trashedDoc = doc(await flexicms.delete({ collection: 'trash_override', id }));
	assert.ok(trashedDoc.deletedAt, 'delete setea deletedAt con el override declarado');
	assert.equal(await flexicms.findByID({ collection: 'trash_override', id, disableErrors: true }), null);
	// El override no convierte `deletedAt` en escribible desde el body público.
	await flexicms.update({ collection: 'trash_override', id, data: { deletedAt: null }, trash: true });
	const stillTrashed = doc(await flexicms.findByID({ collection: 'trash_override', id, trash: true }));
	assert.ok(stillTrashed.deletedAt, 'PATCH deletedAt no restaura: restore es la única vía');
	const restored = doc(await flexicms.restore({ collection: 'trash_override', id }));
	assert.equal(restored.deletedAt, null);
});

it('overrides de timestamps no duplican columnas en el esquema efectivo', async () => {
	const withTimestamps: Collection = {
		slug: 'timestamps_override',
		labels: { singular: 'T', plural: 'Ts' },
		fields: [
			{ name: 'createdAt', type: 'date' },
			{ name: 'updatedAt', type: 'date' },
		],
	};
	const fields = collectionSchemaFields(withTimestamps, config);
	assert.equal(fields.filter((field) => field.name === 'createdAt').length, 1);
	assert.equal(fields.filter((field) => field.name === 'updatedAt').length, 1);
});
