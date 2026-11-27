import { it } from 'vitest';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { MongoClient } from 'mongodb';
import type { DatabaseAdapter, ListOptions, Where } from '@flexicms/db';
import { mongoAdapter } from '@flexicms/db/mongo';
import { postgresAdapter } from '@flexicms/db/postgres';
import type { Collection, FlexiCmsConfig } from '@flexicms/core/flexi';
import { createFlexicms } from '@flexicms/core/local-api';
import { updateOrderOperation } from '@flexicms/core/local-api/operations';
import { validateConfig } from '@flexicms/core/flexi/config-helpers';
import { latestVersionSnapshot } from '@flexicms/core/versions/store';
import {
	ensureOrderBackfill,
	generateKeyBetween,
	generateNKeysBetween,
	getJoinOrderFieldName,
	injectOrderFields,
	isValidOrderKey,
} from '@flexicms/core/orderable';

class MemoryAdapter implements DatabaseAdapter {
	readonly rows = new Map<string, Record<string, unknown>[]>();
	readonly fields = new Map<string, Collection['fields']>();
	readonly indexes = new Set<string>();

	async tableExists(name: string) { return this.rows.has(name); }
	async createTable(name: string, fields: Collection['fields']) { this.rows.set(name, []); this.fields.set(name, fields); }
	async ensureColumns(name: string, fields: Collection['fields']) { this.fields.set(name, fields); }
	async ensureVersionStore(name: string) { if (!this.rows.has(name)) this.rows.set(name, []); }
	getVersionsTableName(slug: string, scope: 'collection' | 'global') { return `${scope === 'global' ? '_global_' : '_'}${slug}_versions`; }
	async ensureIndexes(name: string, fields: Collection['fields']) {
		for (const field of fields) if ('name' in field && typeof field.name === 'string' && field.index) this.indexes.add(`${name}.${field.name}`);
	}
	async listColumns(name: string) { return ['id', 'createdAt', 'updatedAt', ...(this.fields.get(name) ?? []).flatMap((field) => 'name' in field && typeof field.name === 'string' ? [field.name] : [])].map((column) => ({ column, type: 'unknown' })); }
	async dropColumn() {}
	async list(name: string, options: ListOptions = {}) {
		let rows = [...(this.rows.get(name) ?? [])].filter((row) => this.matches(row, options.where));
		for (const key of [...(options.sort ?? [])].reverse()) {
			rows.sort((a, b) => {
				const left = a[key.field] instanceof Date ? (a[key.field] as Date).getTime() : a[key.field];
				const right = b[key.field] instanceof Date ? (b[key.field] as Date).getTime() : b[key.field];
				return (left === right ? 0 : left! < right! ? -1 : 1) * (key.direction === 'desc' ? -1 : 1);
			});
		}
		if (options.offset) rows = rows.slice(options.offset);
		if (options.limit && options.limit > 0) rows = rows.slice(0, options.limit);
		if (options.select?.length) rows = rows.map((row) => Object.fromEntries(options.select!.filter((key) => key in row).map((key) => [key, row[key]])));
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
	seed(name: string, rows: Record<string, unknown>[]) { this.rows.set(name, rows.map((row) => ({ ...row }))); }
	private matches(row: Record<string, unknown>, where?: Where): boolean {
		if (!where) return true;
		if (where.and && !where.and.every((part) => this.matches(row, part))) return false;
		if (where.or && !where.or.some((part) => this.matches(row, part))) return false;
		return Object.entries(where).every(([field, raw]) => {
			if (field === 'and' || field === 'or') return true;
			const value = row[field];
			if (Array.isArray(raw)) return raw.some((item) => String(item) === String(value));
			if (!raw || typeof raw !== 'object') return String(value) === String(raw);
			const filter = raw as Record<string, unknown>;
			if ('equals' in filter) return String(value) === String(filter.equals);
			if ('contains' in filter) return Array.isArray(value) && value.some((item) => String(item) === String(filter.contains));
			return true;
		});
	}
}

function makeConfig(db: MemoryAdapter, relationHasMany = false): FlexiCmsConfig {
	return {
		name: 'orderable-test',
		db,
		collections: [
			{
				slug: 'parents', labels: { singular: 'Parent', plural: 'Parents' }, fields: [
					{ name: 'title', type: 'text' },
					{ name: 'children', type: 'join', collection: 'children', on: 'parent', orderable: true, defaultLimit: 0 },
				],
			},
			{
				slug: 'children', labels: { singular: 'Child', plural: 'Children' }, orderable: true, versions: { drafts: true }, fields: [
					{ name: 'title', type: 'text' },
					{ name: 'parent', type: 'relationship', relationTo: 'parents', hasMany: relationHasMany },
				],
			},
		],
	};
}

async function main() {
	const sequence = generateNKeysBetween(null, null, 100);
	assert.equal(sequence.length, 100);
	assert.deepEqual([...sequence].sort(), sequence, 'multi-key results sort lexically');
	assert(sequence.every(isValidOrderKey));
	const between = generateKeyBetween(sequence[20], sequence[21]);
	assert(sequence[20] < between && between < sequence[21]);
	let left = sequence.at(-1)!;
	for (let index = 0; index < 500; index++) {
		left = generateKeyBetween(left, null);
		assert(isValidOrderKey(left));
	}
	assert.throws(() => generateKeyBetween('A', null), /Clave de orden inválida/);
	assert.throws(() => generateKeyBetween('z', 'a'), /menor/);
	assert.equal(getJoinOrderFieldName('parents', 'children'), getJoinOrderFieldName('parents', 'children'));
	assert.notEqual(getJoinOrderFieldName('parents', 'children'), getJoinOrderFieldName('other', 'children'));
	assert(getJoinOrderFieldName('an-extremely-long-owner-slug-for-tests', 'nested.join.path').length <= 63);

	const db = new MemoryAdapter();
	const config = makeConfig(db);
	assert.deepEqual(validateConfig(config), []);
	const invalidConfig = makeConfig(new MemoryAdapter(), true);
	assert(validateConfig(invalidConfig).some((message) => message.includes('hasMany no puede ser true')));
	const arrayOnConfig = makeConfig(new MemoryAdapter());
	const arrayTarget = arrayOnConfig.collections.find((collection) => collection.slug === 'children')!;
	arrayTarget.fields = [{ name: 'entries', type: 'array', fields: [{ name: 'parent', type: 'relationship', relationTo: 'parents' }] }];
	const parentJoin = arrayOnConfig.collections[0].fields.find((field) => field.type === 'join');
	if (parentJoin?.type === 'join') parentJoin.on = 'entries.parent';
	assert(validateConfig(arrayOnConfig).some((message) => message.includes('dentro de array/blocks')));
	const internalSchema = injectOrderFields(config.collections[1], config);
	assert(internalSchema.fields.some((field) => 'name' in field && field.name === '_order' && field.hidden === true && field.index === true));
	const joinOrderField = getJoinOrderFieldName('parents', 'children');
	assert(internalSchema.fields.some((field) => 'name' in field && field.name === joinOrderField && field.hidden === true));

	const flexicms = createFlexicms(config);
	const parentA = await flexicms.create({ collection: 'parents', data: { title: 'Parent A' } });
	const parentB = await flexicms.create({ collection: 'parents', data: { title: 'Parent B' } });
	const first = await flexicms.create({ collection: 'children', data: { title: 'First', parent: parentA.id } });
	const second = await flexicms.create({ collection: 'children', data: { title: 'Second', parent: parentA.id } });
	const otherParentChild = await flexicms.create({ collection: 'children', data: { title: 'Other parent', parent: parentB.id } });
	const firstDoc = await flexicms.findByID({ collection: 'children', id: String(first.id), depth: 0, joins: false, showHiddenFields: true });
	const secondDoc = await flexicms.findByID({ collection: 'children', id: String(second.id), depth: 0, joins: false, showHiddenFields: true });
	const otherDoc = await flexicms.findByID({ collection: 'children', id: String(otherParentChild.id), depth: 0, joins: false, showHiddenFields: true });
	assert(isValidOrderKey(firstDoc?.[joinOrderField]));
	assert(isValidOrderKey(secondDoc?.[joinOrderField]));
	assert(String(firstDoc![joinOrderField]) < String(secondDoc![joinOrderField]), 'Join creates append within their parent scope');
	assert(isValidOrderKey(firstDoc?._order) && isValidOrderKey(secondDoc?._order));
	assert(db.indexes.has('children._order') && db.indexes.has(`children.${joinOrderField}`));
	const hiddenRankRead = await flexicms.findByID({ collection: 'children', id: String(first.id), joins: false, showHiddenFields: true });
	const normalRead = await flexicms.findByID({ collection: 'children', id: String(first.id), depth: 0, joins: false });
	assert(isValidOrderKey(hiddenRankRead?.[joinOrderField]), 'showHiddenFields returns order metadata even after populate');
	assert(!Object.hasOwn(normalRead ?? {}, joinOrderField), 'order metadata stays hidden from ordinary reads');
	assert(isValidOrderKey(otherDoc?.[joinOrderField]));
	assert.equal(otherDoc?.[joinOrderField], firstDoc?.[joinOrderField], 'independent parent scopes may reuse the same rank');

	await flexicms.update({ collection: 'children', id: String(first.id), data: { parent: parentB.id } });
	const moved = await flexicms.findByID({ collection: 'children', id: String(first.id), depth: 0, joins: false, showHiddenFields: true });
	const afterOther = await flexicms.findByID({ collection: 'children', id: String(otherParentChild.id), depth: 0, joins: false, showHiddenFields: true });
	assert(String(moved![joinOrderField]) > String(afterOther![joinOrderField]), 'changing the parent appends in the new Join scope');
	const childVersions = db.rows.get('_children_versions') ?? [];
	assert(childVersions.some((version) => String(version.parent) === String(first.id) &&
		String((version.version as Record<string, unknown>)[joinOrderField]) === String(moved![joinOrderField])),
	'the moved target rank follows the child Versions lifecycle');
	assert(!db.rows.has('_parents_versions'), 'Join reorder does not create or update a parent version store');
	const duplicate = await flexicms.duplicate({ collection: 'children', id: String(second.id) });
	const duplicateDoc = await flexicms.findByID({ collection: 'children', id: String(duplicate.id), depth: 0, joins: false, showHiddenFields: true });
	assert(String(duplicateDoc![joinOrderField]) < String(secondDoc![joinOrderField]), 'duplicate receives a fresh Join rank at the beginning');
	assert(String(duplicateDoc!._order) < String(secondDoc!._order), 'duplicate receives a fresh Collection rank at the beginning');
	await assert.rejects(
		() => flexicms.create({ collection: 'children', data: { title: 'Invalid', parent: parentA.id, _order: 'INVALID' } }),
		/clave de orden válida/i,
	);

	const incompleteDraftDb = new MemoryAdapter();
	const incompleteDraftConfig = {
		name: 'orderable-incomplete-draft-test',
		db: incompleteDraftDb,
		collections: [{
			slug: 'products', labels: { singular: 'Product', plural: 'Products' }, orderable: true,
			versions: { drafts: { validate: true } },
			fields: [
				{ name: 'title', type: 'text', required: true },
				{ name: 'slug', type: 'slug', required: true },
			],
		}],
	} as unknown as FlexiCmsConfig;
	const incompleteDraftFlexicms = createFlexicms(incompleteDraftConfig);
	await incompleteDraftFlexicms.find({ collection: 'products' });
	incompleteDraftDb.seed('products', [
		{ id: 'draft-row', title: null, slug: null, _status: 'draft', _order: 'a' },
		{ id: 'published-row', title: 'Published', slug: 'published', _status: 'published', _order: 'b' },
	]);
	const draftVersion = await incompleteDraftDb.create('_products_versions', {
		id: 'draft-version', parent: 'draft-row', autosave: false,
		version: { id: 'draft-row', title: 'Draft title', slug: 'draft-title', _status: 'draft', _order: 'a' },
	});
	Object.assign(draftVersion, { createdAt: new Date(1), updatedAt: new Date(1) });
	const publishedVersion = await incompleteDraftDb.create('_products_versions', {
		id: 'published-version', parent: 'published-row', autosave: false,
		version: { id: 'published-row', title: 'Published', slug: 'published', _status: 'published', _order: 'b' },
	});
	Object.assign(publishedVersion, { createdAt: new Date(1), updatedAt: new Date(1) });
	await updateOrderOperation(incompleteDraftFlexicms, {
		collection: 'products', id: 'draft-row', data: { _order: 'z' }, draft: true,
	});
	const incompleteMain = await incompleteDraftDb.get('products', 'draft-row');
	assert.equal(incompleteMain?.title, null, 'ordering a draft does not copy/overwrite its incomplete primary content');
	assert.equal(incompleteMain?.slug, null);
	assert.equal(incompleteMain?._status, 'draft', 'ordering a draft does not change its status');
	assert.equal(incompleteMain?._order, 'z', 'draft rank is mirrored to the primary row for manual sorting');
	assert.equal((await latestVersionSnapshot(incompleteDraftDb, incompleteDraftConfig.collections[0], 'collection', 'draft-row'))?.title, 'Draft title');
	assert.equal((await latestVersionSnapshot(incompleteDraftDb, incompleteDraftConfig.collections[0], 'collection', 'draft-row'))?.slug, 'draft-title');
	assert.equal((await latestVersionSnapshot(incompleteDraftDb, incompleteDraftConfig.collections[0], 'collection', 'draft-row'))?._order, 'z');
	const draftListAfterReorder = await incompleteDraftFlexicms.find({
		collection: 'products',
		draft: true,
		sort: [{ field: '_order', direction: 'asc' }],
		showHiddenFields: true,
	});
	const listedDraftAfterReorder = draftListAfterReorder.docs.find((doc) => String(doc.id) === 'draft-row');
	assert.equal(listedDraftAfterReorder?.title, 'Draft title', 'draft-aware list reads retain current content after rank update');
	assert.equal(listedDraftAfterReorder?.slug, 'draft-title');
	assert.equal(listedDraftAfterReorder?._order, 'z');
	await assert.rejects(
		() => updateOrderOperation(incompleteDraftFlexicms, {
			collection: 'products', id: 'draft-row', data: { slug: 'not-an-order-key' }, draft: true,
		}),
		/clave de orden interna/i,
	);
	await updateOrderOperation(incompleteDraftFlexicms, {
		collection: 'products', id: 'published-row', data: { _order: '0' },
	});
	const reorderedPublished = await incompleteDraftDb.get('products', 'published-row');
	assert.equal(reorderedPublished?._status, 'published', 'ordering a published document preserves its status');
	assert.equal(reorderedPublished?.slug, 'published');
	assert.equal(reorderedPublished?._order, '0');
	const publishedSnapshot = await latestVersionSnapshot(incompleteDraftDb, incompleteDraftConfig.collections[0], 'collection', 'published-row');
	assert.equal(publishedSnapshot?.title, 'Published');
	assert.equal(publishedSnapshot?.slug, 'published');
	assert.equal(publishedSnapshot?._status, 'published');
	assert.equal(publishedSnapshot?._order, '0');

	const backfillDb = new MemoryAdapter();
	const backfillConfig = {
		name: 'backfill-test',
		db: backfillDb,
		collections: [{ slug: 'legacy', labels: { singular: 'Legacy', plural: 'Legacies' }, orderable: true, fields: [{ name: 'title', type: 'text' }] }],
	} as FlexiCmsConfig;
	backfillDb.seed('legacy', [
		{ id: 'later', title: 'Later', createdAt: new Date('2026-01-02') },
		{ id: 'earlier', title: 'Earlier', createdAt: new Date('2026-01-01') },
	]);
	const definition = { collection: 'legacy', field: '_order' };
	await backfillDb.ensureIndexes('legacy', injectOrderFields(backfillConfig.collections[0], backfillConfig).fields);
	await ensureOrderBackfill({ db: backfillDb, config: backfillConfig, definition });
	const initialRanks = await backfillDb.list('legacy', { sort: [{ field: '_order', direction: 'asc' }] });
	assert.deepEqual(initialRanks.map((row) => row.id), ['later', 'earlier'], 'backfill preserves prior createdAt-desc order');
	await ensureOrderBackfill({ db: backfillDb, config: backfillConfig, definition });
	assert.deepEqual((await backfillDb.list('legacy', { sort: [{ field: '_order', direction: 'asc' }] })).map((row) => row._order), initialRanks.map((row) => row._order), 'backfill is idempotent');
	assert(backfillDb.indexes.has('legacy._order'));

	const adapterFields = [{ name: '_order', type: 'text', hidden: true, index: true, orderableRank: true } as Collection['fields'][number]];
	const adapterRows = [
		{ id: randomUUID(), _order: sequence[2] },
		{ id: randomUUID(), _order: sequence[0] },
		{ id: randomUUID(), _order: sequence[1] },
	];
	if (process.env.DATABASE_URL) {
		const adapter = postgresAdapter({ pool: { connectionString: process.env.DATABASE_URL }, transactionOptions: false });
		const table = `orderable_test_${Date.now()}_${randomUUID().slice(0, 8).replace(/-/g, '')}`;
		try {
			await adapter.createTable(table, adapterFields);
			await adapter.ensureIndexes(table, adapterFields);
			for (const row of adapterRows) await adapter.create(table, row);
			const ordered = await adapter.list(table, { sort: [{ field: '_order', direction: 'asc' }] });
			assert.deepEqual(ordered.map((row) => row._order), [sequence[0], sequence[1], sequence[2]], 'PostgreSQL rank sort is lexical');
		} finally {
			await adapter.dropTable?.(table);
		}
	} else {
		console.log('orderable: PostgreSQL live conformance skipped (set DATABASE_URL)');
	}

	if (process.env.MONGO_URI) {
		const client = new MongoClient(process.env.MONGO_URI, { serverSelectionTimeoutMS: 2_000 });
		const adapter = mongoAdapter({ client, dbName: process.env.MONGO_DB ?? 'flexicms' });
		const collection = `orderable_test_${Date.now()}_${randomUUID().slice(0, 8).replace(/-/g, '')}`;
		try {
			await client.connect();
			await adapter.createTable(collection, adapterFields);
			await adapter.ensureIndexes(collection, adapterFields);
			for (const row of adapterRows.map((item) => ({ ...item, id: randomUUID() }))) await adapter.create(collection, row);
			const ordered = await adapter.list(collection, { sort: [{ field: '_order', direction: 'asc' }] });
			assert.deepEqual(ordered.map((row) => row._order), [sequence[0], sequence[1], sequence[2]], 'Mongo rank sort is lexical/simple collation');
		} finally {
			await adapter.dropTable?.(collection);
			await client.close();
		}
	} else {
		console.log('orderable: Mongo live conformance skipped (set MONGO_URI)');
	}

	console.log('orderable: algorithm, config, schema, lifecycle, scoped ranks, duplicate and backfill passed');
}

it('orderable-test checks', async () => {
	await main();
});
