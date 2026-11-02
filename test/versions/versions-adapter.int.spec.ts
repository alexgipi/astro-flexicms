import { it } from 'vitest';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { MongoClient } from 'mongodb';
import { Pool } from 'pg';
import { mongoAdapter } from '@flexicms/db/mongo';
import { postgresAdapter } from '@flexicms/db/postgres';
import { latestVersionSnapshot, saveVersionSnapshot } from '@flexicms/core/versions/store';
import type { Collection, CollectionField, FlexiCmsConfig } from '@flexicms/core/flexi/types';

const databaseURL = process.env.DATABASE_URL ?? 'postgres://postgres:Play69!!@127.0.0.1:5432/flexicms';
const LIVE = !!process.env.DATABASE_URL || !!process.env.TEST_LIVE_DB;
const adapter = postgresAdapter({
	pool: { connectionString: databaseURL },
	versionsSuffix: '_versions',
});
const rawPool = new Pool({ connectionString: databaseURL });
const slug = `versions_test_${randomUUID().replaceAll('-', '')}`;
const table = adapter.getVersionsTableName?.(slug, 'collection') ?? `_${slug}_versions`;
const uniqueTable = `vuni_${randomUUID().replaceAll('-', '').slice(0, 8)}`;
const disabledUniqueTable = `vdis_${randomUUID().replaceAll('-', '').slice(0, 8)}`;
const emptyArraysTable = `varr_${randomUUID().replaceAll('-', '').slice(0, 8)}`;
const id = randomUUID();

try {
	await adapter.createTable(uniqueTable, [{ name: 'slug', type: 'slug', unique: true }]);
	await rawPool.query(`CREATE UNIQUE INDEX "${uniqueTable}_slug_idx" ON "${uniqueTable}" ("slug")`);
	await adapter.create(uniqueTable, { id: randomUUID(), slug: '' });
	await adapter.ensureIndexes(uniqueTable, [{ name: 'slug', type: 'slug', unique: true }]);
	await adapter.create(uniqueTable, { id: randomUUID(), slug: '' });
	await adapter.create(uniqueTable, { id: randomUUID(), slug: 'same-value' });
	await assert.rejects(() => adapter.create(uniqueTable, { id: randomUUID(), slug: 'same-value' }));
	console.log('versions adapter: PostgreSQL migrates existing indexes, permits repeated empty unique strings, and rejects repeated non-empty strings');

	await adapter.createTable(disabledUniqueTable, [{ name: 'slug', type: 'slug', unique: true }]);
	await rawPool.query(`CREATE UNIQUE INDEX "${disabledUniqueTable}_slug_idx" ON "${disabledUniqueTable}" ("slug")`);
	await adapter.create(disabledUniqueTable, { id: randomUUID(), slug: '' });
	await adapter.ensureIndexes(disabledUniqueTable, [{ name: 'slug', type: 'slug', unique: true, disableUnique: true }]);
	const staleIndex = await rawPool.query(
		'SELECT indexname FROM pg_indexes WHERE schemaname = current_schema() AND tablename = $1 AND indexname = $2',
		[disabledUniqueTable, `${disabledUniqueTable}_slug_idx`],
	);
	assert.equal(staleIndex.rows.length, 0, 'disableUnique drops the previous single-field unique index');
	await adapter.create(disabledUniqueTable, { id: randomUUID(), slug: '' });
	await adapter.create(disabledUniqueTable, { id: randomUUID(), slug: 'same-value' });
	await adapter.create(disabledUniqueTable, { id: randomUUID(), slug: 'same-value' });
	console.log('versions adapter: PostgreSQL disableUnique removes stale indexes and allows repeated values');

	await adapter.createTable(emptyArraysTable, [
		{ name: 'sections', type: 'blocks', blocks: [{ slug: 'copy', fields: [] }] },
		{ name: 'rows', type: 'array', fields: [] },
		{ name: 'tags', type: 'select', hasMany: true, options: [] },
	] as CollectionField[]);
	const emptyArraysID = randomUUID();
	const emptyArrays = await adapter.create(emptyArraysTable, {
		id: emptyArraysID,
		sections: [],
		rows: [],
		tags: [],
	});
	assert.deepEqual(emptyArrays.sections, [], 'empty blocks persist as JSONB arrays, not {}');
	assert.deepEqual(emptyArrays.rows, [], 'empty array fields persist as JSONB arrays');
	assert.deepEqual(emptyArrays.tags, [], 'empty PostgreSQL text arrays remain SQL arrays');
	const publishedEmptyArrays = await adapter.update(emptyArraysTable, emptyArraysID, {
		sections: [],
		rows: [],
		tags: [],
	});
	assert.deepEqual(publishedEmptyArrays?.sections, [], 'publishing via update preserves JSONB empty arrays');
	assert.deepEqual(publishedEmptyArrays?.tags, [], 'updates preserve empty PostgreSQL text arrays');
	const transactionalEmptyArrays = await adapter.transaction!(async (tx) => tx.create(emptyArraysTable, {
		id: randomUUID(),
		sections: [],
		rows: [],
		tags: [],
	}));
	assert.deepEqual(transactionalEmptyArrays.sections, [], 'transaction adapters retain JSONB column metadata');
	assert.deepEqual(transactionalEmptyArrays.tags, [], 'transaction adapters preserve SQL array fields');
	console.log('versions adapter: PostgreSQL round-trips empty JSONB and SQL arrays');

	await adapter.ensureVersionStore?.(table);
	const created = await adapter.create(table, {
		id,
		parent: 'parent-1',
		version: { id: 'parent-1', title: 'Snapshot', nested: { value: 1 } },
		autosave: false,
		createdBy: { type: 'user', id: 'user-1', collection: 'users' },
	});
	assert.equal(created.id, id);
	const listed = await adapter.list(table, { where: { parent: { equals: 'parent-1' } } });
	assert.equal(listed.length, 1);
	assert.deepEqual(listed[0].version, { id: 'parent-1', title: 'Snapshot', nested: { value: 1 } });
	assert.deepEqual(listed[0].createdBy, { type: 'user', id: 'user-1', collection: 'users' });
	const updated = await adapter.update(table, id, { version: { id: 'parent-1', title: 'Autosaved' }, autosave: true });
	assert.equal((updated?.version as Record<string, unknown>).title, 'Autosaved');
	assert.equal(await adapter.count(table, { parent: { equals: 'parent-1' } }), 1);
	assert.equal((await adapter.delete(table, id))?.id, id);
	const owner = {
		slug,
		label: 'Versions adapter test',
		fields: [],
		versions: { drafts: { autosave: true } },
	} as unknown as Collection;
	const config = { name: 'versions-adapter-test', db: adapter, collections: [] } as unknown as FlexiCmsConfig;
	await saveVersionSnapshot({ db: adapter, config, owner, scope: 'collection', parent: 'parent-2', snapshot: { title: 'draft', _status: 'draft' } });
	const draftBase = (await adapter.list(table, { where: { parent: { equals: 'parent-2' } } }))[0];
	await saveVersionSnapshot({ db: adapter, config, owner, scope: 'collection', parent: 'parent-2', snapshot: { title: 'first autosave', _status: 'draft' }, autosave: true, autosaveRevision: 100 });
	await saveVersionSnapshot({ db: adapter, config, owner, scope: 'collection', parent: 'parent-2', snapshot: { title: 'newest' }, autosave: true, autosaveRevision: 200 });
	await saveVersionSnapshot({ db: adapter, config, owner, scope: 'collection', parent: 'parent-2', snapshot: { title: 'stale' }, autosave: true, autosaveRevision: 150 });
	const autosaves = await adapter.list(table, { where: { parent: { equals: 'parent-2' } } });
	assert.equal(autosaves.length, 2, 'the initial draft plus one reused autosave are persisted');
	const activeAutosave = autosaves.find((version) => version.autosave === true)!;
	assert.equal((activeAutosave.version as Record<string, unknown>).title, 'newest');
	assert.equal(activeAutosave.autosaveBaseVersionId, draftBase.id);
	await saveVersionSnapshot({ db: adapter, config, owner, scope: 'collection', parent: 'parent-2', snapshot: { title: 'published', _status: 'published' } });
	const publishedBase = (await adapter.list(table, { where: { parent: { equals: 'parent-2' }, autosave: { equals: false } }, sort: [{ field: 'updatedAt', direction: 'desc' }] }))[0];
	await saveVersionSnapshot({ db: adapter, config, owner, scope: 'collection', parent: 'parent-2', snapshot: { title: 'changed after publish', _status: 'draft' }, autosave: true, autosaveRevision: 300 });
	const postPublishVersions = await adapter.list(table, { where: { parent: { equals: 'parent-2' } } });
	assert.equal(postPublishVersions.length, 4, 'the published snapshot closes the old autosave cycle');
	assert.equal(postPublishVersions.filter((version) => version.autosave === true).length, 2);
	assert.equal(postPublishVersions.find((version) => version.autosave === true && version.id !== activeAutosave.id)?.autosaveBaseVersionId, publishedBase.id);
	await rawPool.query(
		`UPDATE "${table}" SET "updatedAt" = '2999-01-01T00:00:00.000Z' WHERE "id" = $1`,
		[activeAutosave.id],
	);
	assert.equal(
		(await latestVersionSnapshot(adapter, owner, 'collection', 'parent-2'))?.title,
		'changed after publish',
		'a stale autosave with a later timestamp cannot override the active post-publish autosave',
	);
	console.log('versions adapter: PostgreSQL storage and autosave-cycle checks passed');
} finally {
	await adapter.dropTable?.(table);
	await adapter.dropTable?.(uniqueTable);
	await adapter.dropTable?.(disabledUniqueTable);
	await adapter.dropTable?.(emptyArraysTable);
	await rawPool.end();
}

if (process.env.MONGO_URI) {
	const client = new MongoClient(process.env.MONGO_URI, { serverSelectionTimeoutMS: 2_000 });
	const mongoDBName = process.env.MONGO_DB ?? 'flexicms';
	const mongo = mongoAdapter({ client, dbName: mongoDBName });
	const mongoTable = `_${slug}_versions`;
	const mongoUniqueTable = `${slug}_unique`;
	const mongoDisabledUniqueTable = `${slug}_disabled_unique`;
	try {
		await client.connect();
		await mongo.createTable(mongoUniqueTable, [{ name: 'slug', type: 'slug', unique: true }]);
		await mongo.create(mongoUniqueTable, { id: randomUUID(), slug: '' });
		await client.db(mongoDBName).collection(mongoUniqueTable).createIndex({ slug: 1 }, { unique: true });
		await mongo.ensureIndexes(mongoUniqueTable, [{ name: 'slug', type: 'slug', unique: true }]);
		await mongo.create(mongoUniqueTable, { id: randomUUID(), slug: '' });
		await mongo.create(mongoUniqueTable, { id: randomUUID(), slug: 'same-value' });
		await assert.rejects(() => mongo.create(mongoUniqueTable, { id: randomUUID(), slug: 'same-value' }));
		console.log('versions adapter: Mongo migrates existing indexes, permits repeated empty unique strings, and rejects repeated non-empty strings');

		await mongo.createTable(mongoDisabledUniqueTable, [{ name: 'slug', type: 'slug', unique: true }]);
		await client.db(mongoDBName).collection(mongoDisabledUniqueTable).createIndex({ slug: 1 }, { unique: true });
		await mongo.create(mongoDisabledUniqueTable, { id: randomUUID(), slug: '' });
		await mongo.ensureIndexes(mongoDisabledUniqueTable, [{ name: 'slug', type: 'slug', unique: true, disableUnique: true }]);
		const mongoIndexes = await client.db(mongoDBName).collection(mongoDisabledUniqueTable).indexes();
		assert.equal(mongoIndexes.some((index) => index.unique === true && Object.keys(index.key).length === 1 && index.key.slug === 1), false);
		await mongo.create(mongoDisabledUniqueTable, { id: randomUUID(), slug: '' });
		await mongo.create(mongoDisabledUniqueTable, { id: randomUUID(), slug: 'same-value' });
		await mongo.create(mongoDisabledUniqueTable, { id: randomUUID(), slug: 'same-value' });
		console.log('versions adapter: Mongo disableUnique removes stale indexes and allows repeated values');

		await mongo.ensureVersionStore?.(mongoTable);
		const row = await mongo.create(mongoTable, {
			id,
			parent: 'mongo-parent',
			version: { id: 'mongo-parent', title: 'Mongo snapshot' },
			autosave: false,
			createdBy: { type: 'system' },
		});
		assert.equal(row.id, id);
		assert.equal((await mongo.list(mongoTable, { where: { parent: { equals: 'mongo-parent' } } })).length, 1);
		assert.equal((await mongo.update(mongoTable, id, { version: { title: 'Mongo updated' } }))?.autosave, false);
		assert.equal(await mongo.count(mongoTable, { parent: { equals: 'mongo-parent' } }), 1);
		assert.equal((await mongo.delete(mongoTable, id))?.id, id);
		console.log('versions adapter: 5 Mongo checks passed');
	} finally {
		await mongo.dropTable?.(mongoTable);
		await mongo.dropTable?.(mongoUniqueTable);
		await mongo.dropTable?.(mongoDisabledUniqueTable);
		await client.close();
	}
} else {
	console.log('versions adapter: Mongo checks skipped (set MONGO_URI to enable live conformance)');
}

it('versions-adapter-test checks', () => {});
