import { it } from 'vitest';
import assert from 'node:assert/strict';
import type { DatabaseAdapter, ListOptions, Where } from '@flexicms/db';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { saveVersionSnapshot } from '@flexicms/core/versions/store';

const stores = new Map<string, Record<string, unknown>[]>();
let clock = 0;
const matches = (doc: Record<string, unknown>, where: Where | undefined): boolean => {
	for (const [key, value] of Object.entries(where ?? {})) {
		if (key === 'and') {
			if (!(value as Where[]).every((clause) => matches(doc, clause))) return false;
		} else if (key === 'or') {
			if (!(value as Where[]).some((clause) => matches(doc, clause))) return false;
		} else if (value && typeof value === 'object' && !Array.isArray(value)) {
			const equals = (value as { equals?: unknown }).equals;
			if (doc[key] !== equals) return false;
		} else if (doc[key] !== value) return false;
	}
	return true;
};

const adapter = {
	getVersionsTableName: (slug: string, scope: 'collection' | 'global') => `_${scope === 'global' ? 'global_' : ''}${slug}_versions`,
	async create(name: string, data: Record<string, unknown>) {
		const rows = stores.get(name) ?? [];
		const now = new Date(++clock * 1000);
		const row = { ...data, createdAt: now, updatedAt: now };
		rows.push(row);
		stores.set(name, rows);
		return row;
	},
	async list(name: string, options: ListOptions = {}) {
		let rows = (stores.get(name) ?? []).filter((row) => matches(row, options.where));
		for (const sort of [...(options.sort ?? [])].reverse()) {
			rows = rows.sort((a, b) => {
				const av = a[sort.field] instanceof Date ? (a[sort.field] as Date).getTime() : a[sort.field];
				const bv = b[sort.field] instanceof Date ? (b[sort.field] as Date).getTime() : b[sort.field];
				const order = av === bv ? 0 : av! > bv! ? 1 : -1;
				return sort.direction === 'desc' ? -order : order;
			});
		}
		const offset = options.offset ?? 0;
		return rows.slice(offset, options.limit ? offset + options.limit : undefined);
	},
	async update(name: string, id: string | number, data: Record<string, unknown>) {
		const row = (stores.get(name) ?? []).find((item) => item.id === id);
		if (!row) return null;
		Object.assign(row, data, { updatedAt: new Date(++clock * 1000) });
		return row;
	},
	async delete(name: string, id: string | number) {
		const rows = stores.get(name) ?? [];
		const index = rows.findIndex((row) => row.id === id);
		if (index < 0) return null;
		return rows.splice(index, 1)[0];
	},
} as unknown as DatabaseAdapter;

const config = {
	name: 'test',
	db: adapter,
	admin: { user: 'users' },
	collections: [],
} as unknown as FlexiCmsConfig;

const collection = {
	slug: 'articles',
	label: 'Articles',
	fields: [],
	versions: { maxPerDoc: 2 },
};
const global = { slug: 'settings', label: 'Settings', fields: [], versions: true as const };

await saveVersionSnapshot({ db: adapter, config, owner: collection, scope: 'collection', parent: 'a', snapshot: { title: 'a1' }, user: { id: 'user-1' } });
await saveVersionSnapshot({ db: adapter, config, owner: collection, scope: 'collection', parent: 'a', snapshot: { title: 'a2' } });
await saveVersionSnapshot({ db: adapter, config, owner: collection, scope: 'collection', parent: 'a', snapshot: { title: 'a3' } });
await saveVersionSnapshot({ db: adapter, config, owner: collection, scope: 'collection', parent: 'b', snapshot: { title: 'b1' } });

const collectionRows = stores.get('_articles_versions') ?? [];
assert.equal(collectionRows.length, 3, 'retention prunes only the target document');
assert.deepEqual(collectionRows.map((row) => (row.version as Record<string, unknown>).title).sort(), ['a2', 'a3', 'b1']);
await saveVersionSnapshot({ db: adapter, config, owner: collection, scope: 'collection', parent: 'd', snapshot: { title: 'attributed' }, user: { id: 'user-1' } });
assert.deepEqual((stores.get('_articles_versions') ?? []).find((row) => row.parent === 'd')?.createdBy,
	{ type: 'user', id: 'user-1', collection: 'users' });

const autosaveOwner = { ...collection, versions: { drafts: { autosave: true } } };
await saveVersionSnapshot({ db: adapter, config, owner: autosaveOwner, scope: 'collection', parent: 'c', snapshot: { title: 'first' }, autosave: true, autosaveRevision: 100 });
await saveVersionSnapshot({ db: adapter, config, owner: autosaveOwner, scope: 'collection', parent: 'c', snapshot: { title: 'latest' }, autosave: true, autosaveRevision: 200 });
await saveVersionSnapshot({ db: adapter, config, owner: autosaveOwner, scope: 'collection', parent: 'c', snapshot: { title: 'stale' }, autosave: true, autosaveRevision: 150 });
const autosaves = (stores.get('_articles_versions') ?? []).filter((row) => row.parent === 'c');
assert.equal(autosaves.length, 1);
assert.equal((autosaves[0].version as Record<string, unknown>).title, 'latest');
assert.equal(autosaves[0].autosave, true);
assert.equal(autosaves[0].autosaveRevision, 200, 'a lower revision cannot replace the latest autosave');

const lifecycleOwner = { ...collection, versions: { maxPerDoc: 0, drafts: { autosave: true } } };
await saveVersionSnapshot({ db: adapter, config, owner: lifecycleOwner, scope: 'collection', parent: 'lifecycle', snapshot: { title: 'draft', _status: 'draft' } });
const draftBaseID = String((stores.get('_articles_versions') ?? []).find((row) => row.parent === 'lifecycle')?.id);
await saveVersionSnapshot({ db: adapter, config, owner: lifecycleOwner, scope: 'collection', parent: 'lifecycle', snapshot: { title: 'autosave 1', _status: 'draft' }, autosave: true, autosaveRevision: 100 });
const firstCycleAutosave = (stores.get('_articles_versions') ?? []).find((row) => row.parent === 'lifecycle' && row.autosave === true);
assert.equal(firstCycleAutosave?.autosaveBaseVersionId, draftBaseID);
await saveVersionSnapshot({ db: adapter, config, owner: lifecycleOwner, scope: 'collection', parent: 'lifecycle', snapshot: { title: 'published', _status: 'published' } });
const publishedBaseID = String((stores.get('_articles_versions') ?? []).filter((row) => row.parent === 'lifecycle' && row.autosave !== true).at(-1)?.id);
await saveVersionSnapshot({ db: adapter, config, owner: lifecycleOwner, scope: 'collection', parent: 'lifecycle', snapshot: { title: 'changed after publish', _status: 'draft' }, autosave: true, autosaveRevision: 300 });
const lifecycleRows = (stores.get('_articles_versions') ?? []).filter((row) => row.parent === 'lifecycle');
const cycleAutosaves = lifecycleRows.filter((row) => row.autosave === true);
assert.equal(lifecycleRows.length, 4, 'publishing seals the previous autosave cycle and the next edit creates a new version');
assert.equal(cycleAutosaves.length, 2, 'autosaves from before and after publication both remain in history');
assert.equal((cycleAutosaves[0].version as Record<string, unknown>).title, 'autosave 1', 'the pre-publish autosave is preserved');
assert.equal(cycleAutosaves[1].autosaveBaseVersionId, publishedBaseID, 'the new autosave cycle is based on the published version');
const secondCycleAutosaveID = cycleAutosaves[1].id;
await saveVersionSnapshot({ db: adapter, config, owner: lifecycleOwner, scope: 'collection', parent: 'lifecycle', snapshot: { title: 'changed again', _status: 'draft' }, autosave: true, autosaveRevision: 400 });
const afterSecondAutosave = (stores.get('_articles_versions') ?? []).filter((row) => row.parent === 'lifecycle');
assert.equal(afterSecondAutosave.length, 4, 'later autosaves reuse the new active version');
assert.equal(afterSecondAutosave.find((row) => row.autosaveRevision === 400)?.id, secondCycleAutosaveID);

await saveVersionSnapshot({ db: adapter, config, owner: global, scope: 'global', snapshot: { theme: 'dark' } });
const globalRow = stores.get('_global_settings_versions')?.[0];
assert.equal(globalRow?.parent, undefined, 'global snapshots do not need a parent');
assert.deepEqual(globalRow?.createdBy, { type: 'system' });

const unlimitedCollection = { ...collection, versions: { maxPerDoc: 0 } };
await saveVersionSnapshot({ db: adapter, config, owner: unlimitedCollection, scope: 'collection', parent: 'unlimited', snapshot: { n: 1 } });
await saveVersionSnapshot({ db: adapter, config, owner: unlimitedCollection, scope: 'collection', parent: 'unlimited', snapshot: { n: 2 } });
await saveVersionSnapshot({ db: adapter, config, owner: unlimitedCollection, scope: 'collection', parent: 'unlimited', snapshot: { n: 3 } });
assert.equal((stores.get('_articles_versions') ?? []).filter((row) => row.parent === 'unlimited').length, 3);

const limitedGlobal = { ...global, versions: { max: 2 } };
await saveVersionSnapshot({ db: adapter, config, owner: limitedGlobal, scope: 'global', snapshot: { theme: 'one' } });
await saveVersionSnapshot({ db: adapter, config, owner: limitedGlobal, scope: 'global', snapshot: { theme: 'two' } });
await saveVersionSnapshot({ db: adapter, config, owner: limitedGlobal, scope: 'global', snapshot: { theme: 'three' } });
assert.equal((stores.get('_global_settings_versions') ?? []).length, 2);

console.log('versions store: snapshots, retention, attribution, and autosave lifecycle checks passed');

it('versions-store-test checks', () => {});
