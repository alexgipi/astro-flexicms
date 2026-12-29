import { it } from 'vitest';
import assert from 'node:assert/strict';
import type { DatabaseAdapter, ListOptions, Where } from '@flexicms/db';
import { createFlexicms } from '@flexicms/core/local-api/instance';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { latestVersionSnapshot } from '@flexicms/core/versions/store';
import { matchesSearch } from '@flexicms/core/search';

it('versions drafts: estados, autosave y publicación', async () => {

const tables = new Map<string, Record<string, unknown>[]>();
let tick = 0;
const matches = (doc: Record<string, unknown>, where: Where | undefined): boolean =>
	Object.entries(where ?? {}).every(([key, condition]) => {
		if (key === 'and') return (condition as Where[]).every((item) => matches(doc, item));
		if (key === 'or') return (condition as Where[]).some((item) => matches(doc, item));
	if (condition && typeof condition === 'object' && !Array.isArray(condition)) {
		const filters = condition as Record<string, unknown>;
		if (Object.hasOwn(filters, 'equals') && doc[key] !== filters.equals) return false;
		if (Object.hasOwn(filters, 'exists') && (doc[key] !== undefined && doc[key] !== null) !== filters.exists) return false;
		return true;
	}
	return doc[key] === condition;
});

const adapter = {
	getVersionsTableName: (slug: string, scope: 'collection' | 'global') => `_${scope === 'global' ? 'global_' : ''}${slug}_versions`,
	async createTable() {}, async ensureColumns() {}, async ensureIndexes() {}, async ensureVersionStore() {},
	async tableExists() { return true; },
	async list(name: string, options: ListOptions = {}) {
		let rows = (tables.get(name) ?? []).filter((row) => matches(row, options.where));
		for (const sort of [...(options.sort ?? [])].reverse()) rows = [...rows].sort((a, b) => {
			const av = a[sort.field] instanceof Date ? (a[sort.field] as Date).getTime() : a[sort.field];
			const bv = b[sort.field] instanceof Date ? (b[sort.field] as Date).getTime() : b[sort.field];
			const cmp = av === bv ? 0 : av! > bv! ? 1 : -1;
			return sort.direction === 'desc' ? -cmp : cmp;
		});
		const offset = options.offset ?? 0;
		return rows.slice(offset, options.limit ? offset + options.limit : undefined);
	},
	async get(name: string, id: string | number) { return (tables.get(name) ?? []).find((row) => row.id === id) ?? null; },
	async count(name: string, where?: Where) { return (tables.get(name) ?? []).filter((row) => matches(row, where)).length; },
	async create(name: string, data: Record<string, unknown>) {
		const rows = tables.get(name) ?? [];
		const date = new Date(++tick * 1000);
		const row = { id: `generated-${tick}`, ...data, createdAt: date, updatedAt: date };
		rows.push(row); tables.set(name, rows); return row;
	},
	async update(name: string, id: string | number, data: Record<string, unknown>) {
		const row = (tables.get(name) ?? []).find((doc) => doc.id === id);
		if (!row) return null;
		Object.assign(row, data, { updatedAt: new Date(++tick * 1000) }); return row;
	},
	async delete(name: string, id: string | number) {
		const rows = tables.get(name) ?? []; const index = rows.findIndex((row) => row.id === id);
		return index < 0 ? null : rows.splice(index, 1)[0];
	},
} as unknown as DatabaseAdapter;

const config = {
	name: 'Drafts test', db: adapter, defaultDepth: 0,
	collections: [{
		slug: 'articles', labels: { singular: 'Article', plural: 'Articles' },
		fields: [{ name: 'title', type: 'text' }, { name: 'requiredField', type: 'text', required: true }],
		versions: { maxPerDoc: 10, drafts: { autosave: { interval: 800 } } },
	}, {
		slug: 'validated-articles', labels: { singular: 'Validated Article', plural: 'Validated Articles' },
		fields: [{ name: 'title', type: 'text', required: true }],
		versions: { drafts: { validate: true, autosave: true } },
	}, {
		slug: 'block-pages', labels: { singular: 'Block Page', plural: 'Block Pages' },
		fields: [
			{ name: 'title', type: 'text' },
			{ name: 'sections', type: 'blocks', blocks: [{ slug: 'copy', fields: [{ name: 'content', type: 'text' }] }] },
			{ name: 'items', type: 'array', fields: [{ name: 'label', type: 'text' }] },
		],
		versions: { drafts: true },
	}, {
		slug: 'posts', labels: { singular: 'Public Page', plural: 'Public Pages' }, fields: [{ name: 'title', type: 'text' }],
		versions: { drafts: true },
		access: {
			read: ({ req }: { req: { user: Record<string, unknown> | null } }) => req.user
				? true
				: { or: [{ _status: { equals: 'published' } }, { _status: { exists: false } }] },
		},
	}],
	globals: [{
		slug: 'settings', label: 'Settings', fields: [{ name: 'theme', type: 'text' }],
		versions: { max: 10, drafts: { autosave: true } },
	}],
} as unknown as FlexiCmsConfig;
const flexicms = createFlexicms(config, true);
await adapter.create('settings', { globalType: 'settings', theme: 'initial' });
await adapter.create('posts', { id: 'public-1', title: 'public release', _status: 'published' });
await adapter.create('_posts_versions', {
	id: 'public-draft-version', parent: 'public-1', version: { id: 'public-1', title: 'secret draft', _status: 'draft' }, autosave: false,
});

const emptyDraft = await flexicms.create({ collection: 'articles', data: {}, draft: true });
assert.equal(emptyDraft._status, 'draft');
assert.equal(emptyDraft.requiredField, undefined, 'an empty draft may omit required fields by default');
assert.equal((await adapter.get('articles', emptyDraft.id as string))?.id, emptyDraft.id, 'the initial draft is persisted in the primary store');

const emptyBlocksPage = await flexicms.create({ collection: 'block-pages', data: { title: 'Blank page' }, draft: true });
assert.deepEqual(emptyBlocksPage.sections, [], 'a new draft initializes an omitted blocks field to []');
assert.deepEqual((await adapter.get('block-pages', emptyBlocksPage.id as string))?.sections, [], 'the initial empty blocks array is persisted');
assert.deepEqual(emptyBlocksPage.items, [], 'a new draft initializes an omitted array field to []');
const nullBlocksPage = await flexicms.create({ collection: 'block-pages', data: { title: 'Null blocks', sections: null }, draft: true });
assert.deepEqual(nullBlocksPage.sections, [], 'an explicit null blocks value is normalized to []');
assert.deepEqual((await adapter.get('block-pages', nullBlocksPage.id as string))?.sections, [], 'the normalized empty blocks value is persisted');
await flexicms.update({
	collection: 'block-pages', id: emptyBlocksPage.id as string,
	data: { sections: null }, draft: true,
});
assert.deepEqual((await flexicms.findByID({ collection: 'block-pages', id: emptyBlocksPage.id as string, draft: true }))?.sections, [], 'an update cannot turn blocks into null');
await flexicms.update({
	collection: 'block-pages', id: emptyBlocksPage.id as string,
	data: { _status: 'published' }, draft: true,
});
assert.deepEqual((await adapter.get('block-pages', emptyBlocksPage.id as string))?.sections, [], 'publishing preserves the empty blocks array');

await adapter.create('block-pages', { id: 'legacy-empty-object', title: 'Legacy', sections: {}, items: {}, _status: 'published' });
const normalizedLegacyPage = await flexicms.findByID({ collection: 'block-pages', id: 'legacy-empty-object' });
assert.deepEqual(normalizedLegacyPage?.sections, [], 'legacy JSONB {} values are normalized to [] in API responses');
assert.deepEqual(normalizedLegacyPage?.items, [], 'legacy array JSONB objects are normalized to [] in API responses');
await assert.rejects(
	() => flexicms.create({ collection: 'validated-articles', data: {}, draft: true }),
	'draft validation remains enabled when configured',
);
const validatedDraft = await flexicms.create({ collection: 'validated-articles', data: { title: 'valid' }, draft: true });
const validatedAutosave = await flexicms.update({
	collection: 'validated-articles',
	id: validatedDraft.id as string,
	data: { title: '' },
	autosave: true,
});
assert.equal((validatedAutosave as any)._status, 'draft', 'autosave never applies field validation, even with drafts.validate: true');
await assert.rejects(
	() => flexicms.update({ collection: 'validated-articles', id: validatedDraft.id as string, data: { title: '' }, draft: true }),
	'explicit draft saves keep drafts.validate behavior',
);

const created = await flexicms.create({ collection: 'articles', data: { title: 'initial' }, draft: true });
assert.equal(created._status, 'draft');
assert.equal((await adapter.get('articles', created.id as string))?._status, 'draft', 'first draft create exists in the main store');

await flexicms.update({ collection: 'articles', id: created.id as string, data: { title: 'working copy' }, draft: true });
assert.equal((await adapter.get('articles', created.id as string))?.title, 'working copy', 'never-published drafts mirror their latest edit in the main store');
const draftRead = await flexicms.findByID({ collection: 'articles', id: created.id as string, draft: true });
assert.equal(draftRead?.title, 'working copy');
assert.equal((await flexicms.findByID({ collection: 'articles', id: created.id as string }))?.title, 'working copy');
const snapshotForSearch = draftRead as Record<string, unknown>;
assert.equal(matchesSearch(config.collections[0], snapshotForSearch, 'working copy'), true, 'draft search matches the latest snapshot in memory');
assert.equal(matchesSearch(config.collections[0], snapshotForSearch, 'working missing'), false, 'draft search requires every word in the same field');

await flexicms.update({ collection: 'posts', id: 'public-1', data: { title: 'published edit as draft' }, draft: true });
assert.equal((await adapter.get('posts', 'public-1'))?.title, 'public release', 'draft edits keep the published main row intact');
assert.equal((await flexicms.findByID({ collection: 'posts', id: 'public-1', draft: true }))?.title, 'published edit as draft');
assert.equal((await flexicms.findByID({ collection: 'posts', id: 'public-1' }))?.title, 'public release');

await flexicms.update({ collection: 'articles', id: created.id as string, data: { title: 'autosave 1' }, autosave: true, autosaveRevision: 100 });
await flexicms.update({ collection: 'articles', id: created.id as string, data: { title: 'autosave 2' }, autosave: true, autosaveRevision: 200 });
await flexicms.update({ collection: 'articles', id: created.id as string, data: { title: 'late stale autosave' }, autosave: true, autosaveRevision: 150 });
const history = await flexicms.findVersions({ collection: 'articles', where: { parent: { equals: String(created.id) } } });
assert.equal(history.totalDocs, 3, 'two autosaves reuse one version');
assert.equal(history.docs.filter((version) => version.autosave).length, 1);
assert.equal((await flexicms.findByID({ collection: 'articles', id: created.id as string, draft: true }))?.title, 'autosave 2');
const latestDraftSnapshot = await latestVersionSnapshot(adapter, config.collections[0], 'collection', created.id as string);
assert.equal(latestDraftSnapshot?.title, 'autosave 2', 'the collection list can resolve the latest autosave snapshot');

const versionRows = tables.get('_articles_versions') ?? [];
const tiedUpdatedAt = new Date('2026-10-20T10:00:00.000Z');
versionRows.push(
	{
		id: 'tied-old', parent: 'tied-document', autosave: false,
		createdAt: new Date('2026-10-20T09:00:00.000Z'), updatedAt: tiedUpdatedAt,
		version: { title: '', _status: 'draft' },
	},
	{
		id: 'tied-new', parent: 'tied-document', autosave: false,
		createdAt: new Date('2026-10-20T09:01:00.000Z'), updatedAt: tiedUpdatedAt,
		version: { title: 'latest tied version', _status: 'draft' },
	},
	{
		id: 'published-head', parent: 'stale-autosave-document', autosave: false,
		createdAt: new Date('2026-10-20T09:02:00.000Z'), updatedAt: new Date('2026-10-20T09:02:00.000Z'),
		version: { title: 'published head', _status: 'published' },
	},
	{
		id: 'old-autosave', parent: 'stale-autosave-document', autosave: true,
		autosaveBaseVersionId: 'older-head', autosaveRevision: 900,
		createdAt: new Date('2026-10-20T09:03:00.000Z'), updatedAt: new Date('2026-10-20T09:03:00.000Z'),
		version: { title: '', _status: 'draft' },
	},
	{
		id: 'active-head', parent: 'active-autosave-document', autosave: false,
		createdAt: new Date('2026-10-20T09:04:00.000Z'), updatedAt: new Date('2026-10-20T09:04:00.000Z'),
		version: { title: 'published head', _status: 'published' },
	},
	{
		id: 'active-autosave', parent: 'active-autosave-document', autosave: true,
		autosaveBaseVersionId: 'active-head', autosaveRevision: 100,
		createdAt: new Date('2026-10-20T09:05:00.000Z'), updatedAt: new Date('2026-10-20T09:05:00.000Z'),
		version: { title: 'current working copy', _status: 'draft' },
	},
	{
		id: 'late-stale-autosave', parent: 'active-autosave-document', autosave: true,
		autosaveBaseVersionId: 'previous-head', autosaveRevision: 999,
		createdAt: new Date('2026-10-20T09:06:00.000Z'), updatedAt: new Date('2026-10-20T09:06:00.000Z'),
		version: { title: '', _status: 'draft' },
	},
);
tables.set('_articles_versions', versionRows);

assert.equal(
	(await latestVersionSnapshot(adapter, config.collections[0], 'collection', 'tied-document'))?.title,
	'latest tied version',
	'a createdAt tie-breaker selects the newer non-autosave version when updatedAt is equal',
);
assert.equal(
	(await latestVersionSnapshot(adapter, config.collections[0], 'collection', 'stale-autosave-document'))?.title,
	'published head',
	'an autosave from before Publish cannot replace the current published head',
);
assert.equal(
	(await latestVersionSnapshot(adapter, config.collections[0], 'collection', 'active-autosave-document'))?.title,
	'current working copy',
	'the autosave based on the current head wins over a later stale autosave from another cycle',
);

await flexicms.update({
	collection: 'articles', id: created.id as string,
	data: { title: 'published', requiredField: 'complete', _status: 'published' }, draft: true,
});
assert.equal((await flexicms.findByID({ collection: 'articles', id: created.id as string }))?._status, 'published');
assert.equal((await flexicms.findByID({ collection: 'articles', id: created.id as string }))?.title, 'published');

const lifecycleDoc = await flexicms.create({ collection: 'articles', data: { title: 'initial', requiredField: 'complete' }, draft: true });
const lifecycleParent = String(lifecycleDoc.id);
await flexicms.update({ collection: 'articles', id: lifecycleParent, data: { title: 'autosave before publish' }, autosave: true, autosaveRevision: 100 });
let lifecycleHistory = await flexicms.findVersions({ collection: 'articles', where: { parent: { equals: lifecycleParent } } });
const prePublishAutosave = lifecycleHistory.docs.find((version) => version.autosave)!;
assert.equal(lifecycleHistory.totalDocs, 2, 'the first autosave creates a second version');
assert.equal(prePublishAutosave.autosaveBaseVersionId, lifecycleHistory.docs.find((version) => !version.autosave)?.id);
await flexicms.update({ collection: 'articles', id: lifecycleParent, data: { title: 'latest autosave before publish' }, autosave: true, autosaveRevision: 200 });
lifecycleHistory = await flexicms.findVersions({ collection: 'articles', where: { parent: { equals: lifecycleParent } } });
assert.equal(lifecycleHistory.totalDocs, 2, 'autosaves in one draft cycle reuse a version');
assert.equal(lifecycleHistory.docs.find((version) => version.autosave)?.id, prePublishAutosave.id);
await flexicms.update({ collection: 'articles', id: lifecycleParent, data: { title: 'published', requiredField: 'complete', _status: 'published' }, draft: true });
lifecycleHistory = await flexicms.findVersions({ collection: 'articles', where: { parent: { equals: lifecycleParent } } });
const publishedVersion = lifecycleHistory.docs.find((version) => !version.autosave && version.version._status === 'published')!;
assert.equal(lifecycleHistory.totalDocs, 3, 'publishing creates a third version without deleting the autosave');
assert.equal(lifecycleHistory.docs.find((version) => version.id === prePublishAutosave.id)?.version.title, 'latest autosave before publish');
await flexicms.update({ collection: 'articles', id: lifecycleParent, data: { title: 'changed after publish' }, autosave: true, autosaveRevision: 300 });
lifecycleHistory = await flexicms.findVersions({ collection: 'articles', where: { parent: { equals: lifecycleParent } } });
const postPublishAutosave = lifecycleHistory.docs.find((version) => version.autosave && version.id !== prePublishAutosave.id)!;
assert.equal(lifecycleHistory.totalDocs, 4, 'editing after publish starts a new autosave version');
assert.equal(postPublishAutosave.autosaveBaseVersionId, publishedVersion.id);
await flexicms.update({ collection: 'articles', id: lifecycleParent, data: { title: 'changed again after publish' }, autosave: true, autosaveRevision: 400 });
lifecycleHistory = await flexicms.findVersions({ collection: 'articles', where: { parent: { equals: lifecycleParent } } });
assert.equal(lifecycleHistory.totalDocs, 4, 'subsequent post-publish autosaves reuse the new active version');
assert.equal(lifecycleHistory.docs.find((version) => version.autosave && version.id !== prePublishAutosave.id)?.id, postPublishAutosave.id);

// `find` con `draft: true` es válido cuando la colección tiene Drafts: la
// restricción del contrato (400) aplica solo a colecciones sin Drafts.
const draftList = await flexicms.find({ collection: 'articles', draft: true });
assert.ok('docs' in draftList, 'find con draft:true funciona en una colección con Drafts');
await assert.rejects(
	() => flexicms.findByID({ collection: 'posts', id: 'public-1', draft: true, overrideAccess: false, user: null }),
	(error: unknown) => Boolean(error && typeof error === 'object' && 'status' in error && error.status === 404),
);
const publicDraftList = await flexicms.find({ collection: 'posts', draft: true, overrideAccess: false, user: null });
assert.equal((publicDraftList as { totalDocs?: number }).totalDocs, 0, 'restricted draft reads do not leak the total count');
assert.equal((await flexicms.findByID({ collection: 'posts', id: 'public-1', overrideAccess: false, user: null }))?.title, 'public release');

await flexicms.updateGlobal({ slug: 'settings', data: { theme: 'working global' }, draft: true });
assert.equal(((await adapter.list('settings', { where: { globalType: { equals: 'settings' } }, limit: 1 }))[0])?.theme, 'initial');
assert.equal((await flexicms.findGlobal({ slug: 'settings', draft: true })).theme, 'working global');
await flexicms.updateGlobal({ slug: 'settings', data: { theme: 'autosave global 1' }, autosave: true, autosaveRevision: 100 });
await flexicms.updateGlobal({ slug: 'settings', data: { theme: 'autosave global 2' }, autosave: true, autosaveRevision: 200 });
await flexicms.updateGlobal({ slug: 'settings', data: { theme: 'late stale autosave' }, autosave: true, autosaveRevision: 150 });
const globalHistory = await flexicms.findGlobalVersions({ slug: 'settings' });
assert.equal(globalHistory.totalDocs, 2, 'global autosave also reuses a single version');
assert.equal(globalHistory.docs.filter((version) => version.autosave).length, 1);
assert.equal((await flexicms.findGlobal({ slug: 'settings', draft: true })).theme, 'autosave global 2');
assert.equal(((await adapter.list('settings', { where: { globalType: { equals: 'settings' } }, limit: 1 }))[0])?.theme, 'initial');
await flexicms.updateGlobal({ slug: 'settings', data: { theme: 'published global', _status: 'published' }, draft: true });
assert.equal(((await adapter.list('settings', { where: { globalType: { equals: 'settings' } }, limit: 1 }))[0])?._status, 'published');
assert.equal(((await adapter.list('settings', { where: { globalType: { equals: 'settings' } }, limit: 1 }))[0])?.theme, 'published global');
const publishedGlobalHistory = await flexicms.findGlobalVersions({ slug: 'settings' });
const publishedGlobalVersion = publishedGlobalHistory.docs.find((version) => !version.autosave && version.version._status === 'published')!;
const prePublishGlobalAutosave = publishedGlobalHistory.docs.find((version) => version.autosave)!;
await flexicms.updateGlobal({ slug: 'settings', data: { theme: 'changed global after publish' }, autosave: true, autosaveRevision: 300 });
let changedGlobalHistory = await flexicms.findGlobalVersions({ slug: 'settings' });
const postPublishGlobalAutosave = changedGlobalHistory.docs.find((version) => version.autosave && version.id !== prePublishGlobalAutosave.id)!;
assert.equal(changedGlobalHistory.totalDocs, 4, 'global edits after publish also start a fresh autosave version');
assert.equal(postPublishGlobalAutosave.autosaveBaseVersionId, publishedGlobalVersion.id);
await flexicms.updateGlobal({ slug: 'settings', data: { theme: 'changed global again' }, autosave: true, autosaveRevision: 400 });
changedGlobalHistory = await flexicms.findGlobalVersions({ slug: 'settings' });
assert.equal(changedGlobalHistory.totalDocs, 4, 'global autosaves reuse the post-publish active version');
assert.equal(changedGlobalHistory.docs.find((version) => version.autosave && version.id !== prePublishGlobalAutosave.id)?.id, postPublishGlobalAutosave.id);
});
