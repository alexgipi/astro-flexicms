import { it } from 'vitest';
import assert from 'node:assert/strict';
import type { DatabaseAdapter, ListOptions, Where } from '@flexicms/db';
import { createFlexicms } from '@flexicms/core/local-api/instance';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';

/**
 * Con drafts, `where` se evalúa sobre el snapshot de versión: un slug que solo
 * existe en el borrador debe resolver en el preview (`?draft=true`) aunque la
 * fila base siga publicada con el slug anterior.
 */
it('draft find filtra por el slug del snapshot, no por el de la fila base', async () => {
	const tables = new Map<string, Record<string, unknown>[]>();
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
			const rows = (tables.get(name) ?? []).filter((row) => matches(row, options.where));
			return rows.slice(options.offset ?? 0, options.limit ? (options.offset ?? 0) + options.limit : undefined);
		},
		async get(name: string, id: string | number) { return (tables.get(name) ?? []).find((row) => row.id === id) ?? null; },
		async count(name: string, where?: Where) { return (tables.get(name) ?? []).filter((row) => matches(row, where)).length; },
		async create(name: string, data: Record<string, unknown>) {
			const row = { id: `row-${tables.size + 1}`, createdAt: new Date(), updatedAt: new Date(), ...data };
			tables.set(name, [...(tables.get(name) ?? []), row]);
			return row;
		},
		async update() { return null; },
		async delete() { return null; },
	} as unknown as DatabaseAdapter;

	const config = {
		name: 'Draft slug query', db: adapter, defaultDepth: 0,
		collections: [{
			slug: 'pages', labels: { singular: 'Page', plural: 'Pages' },
			fields: [{ name: 'title', type: 'text' }, { name: 'slug', type: 'text' }],
			versions: { drafts: true },
		}],
	} as unknown as FlexiCmsConfig;
	const flexicms = createFlexicms(config, true);

	await adapter.create('pages', { id: 'page-1', title: 'Publicada', slug: 'old-slug', _status: 'published' });
	await adapter.create('_pages_versions', {
		id: 'draft-1', parent: 'page-1', autosave: false,
		version: { id: 'page-1', title: 'Borrador', slug: 'new-slug', _status: 'draft' },
	});

	const draftResult = await flexicms.find({
		collection: 'pages', draft: true, where: { slug: { equals: 'new-slug' } },
	});
	assert.equal((draftResult as any).totalDocs, 1, 'el slug nuevo del draft debe encontrarse');
	assert.equal(draftResult.docs[0]?.slug, 'new-slug');

	const oldSlugResult = await flexicms.find({
		collection: 'pages', draft: true, where: { slug: { equals: 'old-slug' } },
	});
	assert.equal((oldSlugResult as any).totalDocs, 0, 'el slug antiguo ya no es el slug efectivo del draft');

	const publicResult = await flexicms.find({
		collection: 'pages', where: { slug: { equals: 'new-slug' } },
	});
	assert.equal((publicResult as any).totalDocs, 0, 'sin draft el slug nuevo no existe todavía');
});
