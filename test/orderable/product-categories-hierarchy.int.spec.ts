import { it } from 'vitest';
import assert from 'node:assert/strict';
import type { DatabaseAdapter, ListOptions, Where } from '@flexicms/db';
import type { Collection, FlexiCmsConfig } from '@flexicms/core/flexi';
import { createFlexicms } from '@flexicms/core/local-api';
import { validateConfig } from '@flexicms/core/flexi/config-helpers';
import { loadTreeLevels, loadTreePaths } from '@flexicms/core/admin/collection-tree';
import productCategories from '../../templates/basic/src/collections/product-categories';

class MemoryAdapter implements DatabaseAdapter {
	readonly rows = new Map<string, Record<string, unknown>[]>();
	readonly fields = new Map<string, Collection['fields']>();

	async tableExists(name: string) { return this.rows.has(name); }
	async createTable(name: string, fields: Collection['fields']) {
		this.rows.set(name, []);
		this.fields.set(name, fields);
	}
	async ensureColumns(name: string, fields: Collection['fields']) { this.fields.set(name, fields); }
	async ensureVersionStore(name: string) { if (!this.rows.has(name)) this.rows.set(name, []); }
	getVersionsTableName(slug: string, scope: 'collection' | 'global') { return `${scope === 'global' ? '_global_' : '_'}${slug}_versions`; }
	async ensureIndexes() {}
	async listColumns(name: string) {
		return ['id', 'createdAt', 'updatedAt', ...(this.fields.get(name) ?? []).flatMap((field) => 'name' in field && typeof field.name === 'string' ? [field.name] : [])]
			.map((column) => ({ column, type: 'unknown' }));
	}
	async dropColumn() {}
	async list(name: string, options: ListOptions = {}) {
		let rows = [...(this.rows.get(name) ?? [])].filter((row) => this.matches(row, options.where));
		for (const key of [...(options.sort ?? [])].reverse()) {
			rows.sort((a, b) => {
				const left = a[key.field] instanceof Date ? (a[key.field] as Date).getTime() : a[key.field];
				const right = b[key.field] instanceof Date ? (b[key.field] as Date).getTime() : b[key.field];
				if (left == null) return right == null ? 0 : 1;
				if (right == null) return -1;
				return (left < right ? -1 : left > right ? 1 : 0) * (key.direction === 'desc' ? -1 : 1);
			});
		}
		if (options.offset) rows = rows.slice(options.offset);
		if (options.limit && options.limit > 0) rows = rows.slice(0, options.limit);
		return rows;
	}
	async get(name: string, id: string | number) { return (this.rows.get(name) ?? []).find((row) => String(row.id) === String(id)) ?? null; }
	async count(name: string, where?: Where) { return (await this.list(name, { where })).length; }
	async create(name: string, data: Record<string, unknown>) {
		const now = new Date();
		const row = { createdAt: now, updatedAt: now, ...data };
		this.rows.get(name)?.push(row);
		return row;
	}
	async update(name: string, id: string | number, data: Record<string, unknown>) {
		const rows = this.rows.get(name) ?? [];
		const index = rows.findIndex((row) => String(row.id) === String(id));
		if (index < 0) return null;
		rows[index] = { ...rows[index], ...data, updatedAt: new Date() };
		return rows[index];
	}
	async delete(name: string, id: string | number) {
		const rows = this.rows.get(name) ?? [];
		const index = rows.findIndex((row) => String(row.id) === String(id));
		return index < 0 ? null : rows.splice(index, 1)[0];
	}
	private matches(row: Record<string, unknown>, where?: Where): boolean {
		if (!where) return true;
		if (where.and && !where.and.every((part) => this.matches(row, part))) return false;
		if (where.or && !where.or.some((part) => this.matches(row, part))) return false;
		return Object.entries(where).every(([field, raw]) => {
			if (field === 'and' || field === 'or') return true;
			const value = row[field];
			if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return String(value) === String(raw);
			const filter = raw as Record<string, unknown>;
			if ('equals' in filter) return String(value) === String(filter.equals);
			if ('not_equals' in filter) return String(value) !== String(filter.not_equals);
			if ('exists' in filter) return filter.exists ? value != null : value == null;
			if ('greater_than' in filter) return value != null && String(value) > String(filter.greater_than);
			if ('less_than' in filter) return value != null && String(value) < String(filter.less_than);
			return true;
		});
	}
}

it('jerarquía de product_categories: el hijo nuevo va justo debajo del padre y las raíces nuevas al principio', async () => {
	const db = new MemoryAdapter();
	const config: FlexiCmsConfig = { name: 'hierarchy-test', db, collections: [productCategories] };
	assert.deepEqual(validateConfig(config), [], 'el join self-referencial pasa la validación de config');
	const flexicms = createFlexicms(config);
	const create = (title: string, parent?: string) => flexicms.create({
		collection: 'product_categories',
		data: { title, slug: title.toLowerCase(), ...(parent ? { parent } : {}) },
	});
	const visible = async () => {
		const result = await flexicms.find({
			collection: 'product_categories',
			sort: [{ field: 'order', direction: 'asc' }],
			limit: 0,
			depth: 0,
			showHiddenFields: true,
		});
		return result.docs.map((doc) => ({ title: doc.title, order: doc.order as string }));
	};

	const a = await create('A');
	const b = await create('B');
	assert.deepEqual((await visible()).map((row) => row.title), ['B', 'A'], 'la raíz nueva va primero');

	const aChild1 = await create('A1', String(a.id));
	assert.deepEqual((await visible()).map((row) => row.title), ['B', 'A', 'A1']);

	const aChild2 = await create('A2', String(a.id));
	assert.deepEqual((await visible()).map((row) => row.title), ['B', 'A', 'A2', 'A1'], 'el hijo nuevo precede a los anteriores');

	const bChild = await create('B1', String(b.id));
	assert.deepEqual((await visible()).map((row) => row.title), ['B', 'B1', 'A', 'A2', 'A1']);

	const c = await create('C');
	assert.deepEqual((await visible()).map((row) => row.title), ['C', 'B', 'B1', 'A', 'A2', 'A1']);

	const rows = await visible();
	assert(rows.every((row, index) => index === 0 || rows[index - 1].order < row.order), 'claves globales estrictamente ordenadas');
	assert(aChild1.id !== aChild2.id);

	const parentDoc = await flexicms.findByID({ collection: 'product_categories', id: String(a.id), depth: 0 });
	const children = ((parentDoc?.subcategories as { docs?: { title: string }[] } | undefined)?.docs ?? []);
	assert.deepEqual(children.map((doc) => doc.title), ['A2', 'A1'], 'el join muestra los hijos en orden de clave');
});

it('backfill legacy: documentos sin clave se re-clavan jerárquicamente antes de insertar el hijo nuevo', async () => {
	const db = new MemoryAdapter();
	const config: FlexiCmsConfig = { name: 'hierarchy-legacy-test', db, collections: [productCategories] };
	const flexicms = createFlexicms(config);
	const create = async (title: string, extra: Record<string, unknown> = {}) => flexicms.create({
		collection: 'product_categories',
		data: { title, slug: title.toLowerCase(), ...extra },
	});
	const visible = async () => {
		const result = await flexicms.find({
			collection: 'product_categories',
			sort: [{ field: 'order', direction: 'asc' }],
			limit: 0,
			depth: 0,
			showHiddenFields: true,
		});
		return result.docs.map((doc) => ({ title: doc.title, order: doc.order as string | null }));
	};

	const clothing = await create('Clothing');
	const tshirts = await create('T-shirts', { parent: clothing.id });
	const men = await create('Men', { parent: tshirts.id });
	const hats = await create('Hats', { parent: clothing.id });

	// Legacy state: no keys at all, and the Admin sending an empty string.
	const legacy = [clothing, tshirts, men, hats];
	for (const [index, doc] of legacy.entries()) {
		await db.update('product_categories', String(doc.id), { createdAt: new Date(Date.UTC(2026, 0, 1 + index)), order: null });
	}

	await create('Pants', { parent: clothing.id, order: '' });

	assert.deepEqual((await visible()).map((row) => row.title), ['Clothing', 'Pants', 'T-shirts', 'Men', 'Hats']);
	const backfilled = await visible();
	assert(backfilled.every((row) => typeof row.order === 'string' && row.order.length > 0), 'todas las claves quedan rellenas');

	// El backfill es idempotente: una creación posterior no altera las claves previas.
	const before = backfilled.map((row) => row.order);
	await create('Shoes');
	const after = await visible();
	assert.deepEqual(after.slice(1).map((row) => row.order), before, 'claves existentes intactas tras otra creación');
	assert.equal(after[0].title, 'Shoes', 'la raíz nueva va primero');

	const clothingDoc = await flexicms.findByID({ collection: 'product_categories', id: String(clothing.id), depth: 0 });
	const tshirtsDoc = await flexicms.findByID({ collection: 'product_categories', id: String(tshirts.id), depth: 0 });
	const subcategories = (clothingDoc?.subcategories as { docs?: { title: string }[] } | undefined)?.docs ?? [];
	const grandchildren = (tshirtsDoc?.subcategories as { docs?: { title: string }[] } | undefined)?.docs ?? [];
	assert.deepEqual(subcategories.map((doc) => doc.title), ['Pants', 'T-shirts', 'Hats'], 'el join del padre lista a sus hijos');
	assert.deepEqual(grandchildren.map((doc) => doc.title), ['Men'], 'el join de cada hijo lista a sus propios hijos');

	const levels = await loadTreeLevels(flexicms, productCategories);
	assert.equal(levels[String(clothing.id)], 0);
	assert.equal(levels[String(tshirts.id)], 1, 'T-shirts es hijo de Clothing');
	assert.equal(levels[String(men.id)], 2, 'Men es nieto de Clothing');

	const paths = await loadTreePaths(flexicms, productCategories);
	assert.deepEqual(paths[String(men.id)].map((segment) => segment.label), ['Clothing', 'T-shirts', 'Men']);
	assert.deepEqual(paths[String(hats.id)].map((segment) => segment.label), ['Clothing', 'Hats']);
});
