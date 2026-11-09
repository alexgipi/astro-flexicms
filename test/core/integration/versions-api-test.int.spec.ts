import { it } from 'vitest';
import assert from 'node:assert/strict';
import type { DatabaseAdapter, ListOptions, Where } from '@flexicms/db';
import { createFlexicms } from '@flexicms/core/local-api/instance';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';

it('versions API: endpoints de colección y global', async () => {

const tables = new Map<string, Record<string, unknown>[]>();
let timestamp = 0;

function matches(row: Record<string, unknown>, where: Where | undefined): boolean {
	for (const [key, condition] of Object.entries(where ?? {})) {
		if (key === 'and') {
			if (!(condition as Where[]).every((part) => matches(row, part))) return false;
			continue;
		}
		if (key === 'or') {
			if (!(condition as Where[]).some((part) => matches(row, part))) return false;
			continue;
		}
		if (condition && typeof condition === 'object' && !Array.isArray(condition)) {
			const filters = condition as Record<string, unknown>;
			if (Object.hasOwn(filters, 'equals') && row[key] !== filters.equals) return false;
			if (Object.hasOwn(filters, 'not_equals') && row[key] === filters.not_equals) return false;
		} else if (row[key] !== condition) return false;
	}
	return true;
}

const adapter = {
	getVersionsTableName(slug: string, scope: 'collection' | 'global') {
		return `_${scope === 'global' ? 'global_' : ''}${slug}_versions`;
	},
	async tableExists() { return true; },
	async createTable() {},
	async ensureColumns() {},
	async ensureIndexes() {},
	async ensureVersionStore() {},
	async list(name: string, options: ListOptions = {}) {
		let rows = (tables.get(name) ?? []).filter((row) => matches(row, options.where));
		for (const sort of [...(options.sort ?? [])].reverse()) {
			rows = [...rows].sort((a, b) => {
				const av = a[sort.field] instanceof Date ? (a[sort.field] as Date).getTime() : a[sort.field];
				const bv = b[sort.field] instanceof Date ? (b[sort.field] as Date).getTime() : b[sort.field];
				const cmp = av === bv ? 0 : av! > bv! ? 1 : -1;
				return sort.direction === 'desc' ? -cmp : cmp;
			});
		}
		const offset = options.offset ?? 0;
		return rows.slice(offset, options.limit ? offset + options.limit : undefined);
	},
	async get(name: string, id: string | number) {
		return (tables.get(name) ?? []).find((row) => row.id === id) ?? null;
	},
	async count(name: string, where?: Where) {
		return (tables.get(name) ?? []).filter((row) => matches(row, where)).length;
	},
	async create(name: string, data: Record<string, unknown>) {
		const rows = tables.get(name) ?? [];
		const now = new Date(++timestamp * 1000);
		const row = { ...data, createdAt: now, updatedAt: now };
		rows.push(row);
		tables.set(name, rows);
		return row;
	},
	async update(name: string, id: string | number, data: Record<string, unknown>) {
		const row = (tables.get(name) ?? []).find((item) => item.id === id);
		if (!row) return null;
		Object.assign(row, data, { updatedAt: new Date(++timestamp * 1000) });
		return row;
	},
	async delete(name: string, id: string | number) {
		const rows = tables.get(name) ?? [];
		const index = rows.findIndex((row) => row.id === id);
		return index < 0 ? null : rows.splice(index, 1)[0];
	},
} as unknown as DatabaseAdapter;

const config = {
	name: 'Versions API test',
	db: adapter,
	defaultDepth: 0,
	collections: [
		{
			slug: 'articles',
			labels: { singular: 'Article', plural: 'Articles' },
			fields: [{ name: 'title', type: 'text' }],
			versions: true,
			access: {
				readVersions: ({ req }: { req: { user: Record<string, unknown> | null } }) =>
					req.user ? { parent: { equals: 'article-1' } } : false,
			},
		},
	],
	globals: [{ slug: 'settings', label: 'Settings', fields: [{ name: 'theme', type: 'text' }], versions: true }],
} as unknown as FlexiCmsConfig;

const flexicms = createFlexicms(config, true);
await adapter.create('articles', { id: 'article-1', title: 'current' });
await adapter.create('_articles_versions', {
	id: 'version-1', parent: 'article-1', version: { id: 'article-1', title: 'historic' }, autosave: false,
	createdBy: { type: 'user', id: 'u1', collection: 'users' },
});
await adapter.create('_articles_versions', {
	id: 'version-hidden', parent: 'article-2', version: { id: 'article-2', title: 'secret' }, autosave: false,
});
await adapter.create('_global_settings_versions', {
	id: 'global-version-1', version: { id: 'settings', theme: 'dark' }, autosave: false,
});

const versions = await flexicms.findVersions({
	collection: 'articles',
	where: { parent: { equals: 'article-1' } },
	limit: 10,
	overrideAccess: false,
	user: { id: 'u1' },
});
assert.equal(versions.totalDocs, 1);
assert.equal(versions.docs[0].version.title, 'historic');
assert.equal((versions.docs[0].createdBy as Record<string, unknown>).id, 'u1');

const version = await flexicms.findVersionByID({
	collection: 'articles', id: 'version-1', overrideAccess: false, user: { id: 'u1' },
});
assert.equal(version?.id, 'version-1');
await assert.rejects(
	() => flexicms.findVersionByID({ collection: 'articles', id: 'version-hidden', overrideAccess: false, user: { id: 'u1' } }),
	(error: unknown) => Boolean(error && typeof error === 'object' && 'status' in error && error.status === 404),
);
await assert.rejects(
	() => flexicms.findVersions({ collection: 'articles', overrideAccess: false }),
	(error: unknown) => Boolean(error && typeof error === 'object' && 'status' in error && error.status === 403),
);
await assert.rejects(
	() => flexicms.restoreVersion({ collection: 'articles', id: 'version-hidden', overrideAccess: false, user: { id: 'u1' } }),
	(error: unknown) => Boolean(error && typeof error === 'object' && 'status' in error && error.status === 404),
);

const restored = await flexicms.restoreVersion({ collection: 'articles', id: 'version-1', overrideAccess: false, user: { id: 'u1' } });
assert.equal(restored.title, 'historic');
assert.equal(await adapter.count('_articles_versions'), 3, 'restore keeps prior versions and adds a new auditable version');

const globalVersion = await flexicms.findGlobalVersionByID({ slug: 'settings', id: 'global-version-1' });
assert.equal(globalVersion?.parent, undefined);
assert.equal(globalVersion?.version.theme, 'dark');
});
