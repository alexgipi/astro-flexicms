import { describe, expect, it } from 'vitest';
import assert from 'node:assert/strict';
import type { DatabaseAdapter, ListOptions, Where } from '@flexicms/db';
import type { Collection, FlexiCmsConfig } from '@flexicms/core/flexi';
import { setFlexicmsConfig as setCoreConfig, ensureSchema } from '@flexicms/core/collections';
import { getFlexicms } from '@flexicms/core/local-api';
import { isValidOrderKey, getJoinOrderFieldName, generateNKeysBetween } from '@flexicms/core/orderable';
import { latestVersionSnapshot } from '@flexicms/core/versions/store';
import { setFlexicmsConfig } from '@flexicms/config';
import * as reorderRoute from '../../packages/astro/src/pages/api/admin/reorder.ts';

/**
 * orderable — E2E HTTP de la mutation Admin `/api/admin/reorder`:
 * Access, scope Join, anchor stale y rollback. Invoca el handler real con un
 * adapter en memoria y la config inyectada (patrón de localization-rest).
 */

class MemoryAdapter implements DatabaseAdapter {
	readonly rows = new Map<string, Record<string, unknown>[]>();
	readonly fields = new Map<string, Collection['fields']>();
	staleAnchorId: string | null = null;
	staleField: string | null = null;
	failUpdate = false;

	async tableExists(name: string) { return this.rows.has(name); }
	async createTable(name: string, fields: Collection['fields']) {
		if (!this.rows.has(name)) this.rows.set(name, []);
		this.fields.set(name, fields);
	}
	async ensureColumns(name: string, fields: Collection['fields']) { this.fields.set(name, fields); }
	async ensureVersionStore(name: string) { if (!this.rows.has(name)) this.rows.set(name, []); }
	getVersionsTableName(slug: string, scope: 'collection' | 'global') {
		return `${scope === 'global' ? '_global_' : '_'}${slug}_versions`;
	}
	async ensureIndexes() {}
	async listColumns() { return []; }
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
		return rows;
	}
	async get(name: string, id: string | number) {
		const row = (this.rows.get(name) ?? []).find((item) => String(item.id) === String(id)) ?? null;
		if (row && this.staleAnchorId === String(id) && this.staleField) {
			// Simula que otro writer cambió el rank entre la lectura y la escritura.
			return { ...row, [this.staleField]: 'stale-rank-value' };
		}
		return row;
	}
	async count(name: string, where?: Where) { return (await this.list(name, { where })).length; }
	async create(name: string, data: Record<string, unknown>) {
		const now = new Date();
		const row = { createdAt: now, updatedAt: now, ...data };
		const rows = this.rows.get(name);
		if (!rows) throw new Error(`Unknown table ${name}`);
		rows.push(row);
		return row;
	}
	async update(name: string, id: string | number, data: Record<string, unknown>) {
		if (this.failUpdate) throw new Error('Simulated adapter update failure');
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
	seed(name: string, rows: Record<string, unknown>[]) {
		this.rows.set(name, rows.map((row) => ({ ...row })));
	}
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
			if ('not_equals' in filter) return String(value) !== String(filter.not_equals);
			if ('exists' in filter) return (value !== undefined && value !== null) === filter.exists;
			if ('in' in filter) return (filter.in as unknown[]).some((item) => String(item) === String(value));
			if ('not_in' in filter) return !(filter.not_in as unknown[]).some((item) => String(item) === String(value));
			if ('contains' in filter) return Array.isArray(value) && value.some((item) => String(item) === String(filter.contains));
			return true;
		});
	}
}

const isAdmin = ({ req }: { req?: { user?: Record<string, unknown> | null } }) =>
	req?.user?.role === 'admin';

const db = new MemoryAdapter();
const config = {
	name: 'orderable-http-test',
	db,
	collections: [
		{
			slug: 'items',
			labels: { singular: 'Item', plural: 'Items' },
			orderable: true,
			fields: [{ name: 'title', type: 'text' }],
			access: { read: () => true, create: () => true, update: isAdmin, delete: () => true },
		},
		{
			slug: 'plain',
			labels: { singular: 'Plain', plural: 'Plain' },
			fields: [{ name: 'title', type: 'text' }],
			access: { read: () => true, create: () => true, update: () => true },
		},
		{
			slug: 'sorted',
			labels: { singular: 'Sorted', plural: 'Sorted' },
			orderable: true,
			defaultSort: 'title',
			fields: [{ name: 'title', type: 'text' }],
			access: { read: () => true, create: () => true, update: () => true },
		},
		{
			slug: 'parents',
			labels: { singular: 'Parent', plural: 'Parents' },
			fields: [
				{ name: 'title', type: 'text' },
				{ name: 'children', type: 'join', collection: 'children', on: 'parent', orderable: true, defaultLimit: 0 },
			],
			access: { read: () => true, create: () => true, update: isAdmin },
		},
		{
			slug: 'children',
			labels: { singular: 'Child', plural: 'Children' },
			orderable: true,
			fields: [
				{ name: 'title', type: 'text' },
				{ name: 'parent', type: 'relationship', relationTo: 'parents' },
			],
			access: { read: () => true, create: () => true, update: () => true },
		},
		{
			slug: 'draft-items',
			labels: { singular: 'Draft item', plural: 'Draft items' },
			orderable: true,
			versions: { drafts: { validate: true } },
			fields: [
				{ name: 'title', type: 'text', required: true },
				{ name: 'slug', type: 'slug', required: true },
			],
			access: { read: () => true, create: () => true, update: () => true },
		},
	],
} as unknown as FlexiCmsConfig;

setFlexicmsConfig(config);
setCoreConfig(config);
await ensureSchema(config);
const flexicms = getFlexicms({ config });
const adminUser = { id: 'u-admin', role: 'admin', email: 'admin@example.com' };

const json = async (response: Response): Promise<Record<string, unknown>> =>
	(await response.json()) as Record<string, unknown>;

const callReorder = (body: unknown, user: Record<string, unknown> | null = adminUser) =>
	reorderRoute.POST({
		request: new Request('http://x/api/admin/reorder', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(body),
		}),
		locals: { user },
	} as never);

const ranks = (name: string, field = '_order') =>
	[...(db.rows.get(name) ?? [])]
		.sort((a, b) => String(a[field] ?? '').localeCompare(String(b[field] ?? '')))
		.map((row) => String(row.id));

const itemA = await flexicms.create({ collection: 'items', data: { title: 'A' } });
const itemB = await flexicms.create({ collection: 'items', data: { title: 'B' } });
const itemC = await flexicms.create({ collection: 'items', data: { title: 'C' } });
const parentA = await flexicms.create({ collection: 'parents', data: { title: 'Parent A' } });
const parentB = await flexicms.create({ collection: 'parents', data: { title: 'Parent B' } });
const childA1 = await flexicms.create({ collection: 'children', data: { title: 'A1', parent: parentA.id } });
const childA2 = await flexicms.create({ collection: 'children', data: { title: 'A2', parent: parentA.id } });
const childB1 = await flexicms.create({ collection: 'children', data: { title: 'B1', parent: parentB.id } });
const joinField = getJoinOrderFieldName('parents', 'children');

describe('orderable: mutation Admin HTTP', () => {
	it('valida la solicitud y los errores de configuración (400/404)', async () => {
		expect((await callReorder({ kind: 'collection' })).status).toBe(400);
		expect((await callReorder({
			kind: 'collection', collection: 'missing', id: 'a', anchorId: 'b', position: 'before',
		})).status).toBe(404);
		expect((await callReorder({
			kind: 'collection', collection: 'plain', id: 'a', anchorId: 'b', position: 'before',
		})).status).toBe(400);
		expect((await callReorder({
			kind: 'collection', collection: 'sorted', id: 'a', anchorId: 'b', position: 'before',
		})).status).toBe(400);
		expect((await callReorder({
			kind: 'join', ownerCollection: 'parents', ownerId: 'x', fieldPath: 'title', id: 'a', anchorId: 'b', position: 'before',
		})).status).toBe(400);
	});

	it('Access denegado (403) no modifica el orden; admin reordena la colección', async () => {
		const before = ranks('items');
		expect(before).toEqual([String(itemA.id), String(itemB.id), String(itemC.id)]);
		const forbidden = await callReorder({
			kind: 'collection', collection: 'items',
			id: String(itemC.id), anchorId: String(itemA.id), position: 'before',
		}, null);
		expect(forbidden.status).toBe(403);
		expect(ranks('items')).toEqual(before);

		const ok = await callReorder({
			kind: 'collection', collection: 'items',
			id: String(itemC.id), anchorId: String(itemA.id), position: 'before',
		});
		expect(ok.status).toBe(200);
		expect(await json(ok)).toEqual({ ok: true });
		expect(ranks('items')).toEqual([String(itemC.id), String(itemA.id), String(itemB.id)]);
		for (const row of db.rows.get('items') ?? []) {
			assert(isValidOrderKey(row._order), `rank válido para ${String(row.id)}`);
		}
	});

	it('anchor stale durante la escritura responde 409 sin cambiar el orden', async () => {
		const before = ranks('items');
		db.staleAnchorId = String(itemB.id);
		db.staleField = '_order';
		const conflict = await callReorder({
			kind: 'collection', collection: 'items',
			id: String(itemA.id), anchorId: String(itemB.id), position: 'after',
		});
		db.staleAnchorId = null;
		db.staleField = null;
		expect(conflict.status).toBe(409);
		expect(JSON.stringify(await json(conflict))).toContain('El orden cambió durante la operación');
		expect(ranks('items')).toEqual(before);
		// El mismo movimiento con el anchor vigente se acepta.
		const moved = await callReorder({
			kind: 'collection', collection: 'items',
			id: String(itemA.id), anchorId: String(itemB.id), position: 'after',
		});
		expect(moved.status).toBe(200);
		expect(ranks('items')).toEqual([String(itemC.id), String(itemB.id), String(itemA.id)]);
	});

	it('fallo del adapter hace rollback lógico (error 5xx) y conserva el orden', async () => {
		const before = ranks('items');
		db.failUpdate = true;
		try {
			const failure = await callReorder({
				kind: 'collection', collection: 'items',
				id: String(itemB.id), anchorId: String(itemC.id), position: 'before',
			});
			expect(failure.status).toBeGreaterThanOrEqual(500);
			expect(ranks('items')).toEqual(before);
		} finally {
			db.failUpdate = false;
		}
	});

	it('Join: scope por padre, Access del owner y rechazo de filas ajenas', async () => {
		const beforeB = String((db.rows.get('children') ?? []).find((row) => row.id === childB1.id)?.[joinField] ?? '');
		expect(ranks('children', joinField)[0]).toBe(String(childA1.id));

		const forbidden = await callReorder({
			kind: 'join', ownerCollection: 'parents', ownerId: String(parentA.id), fieldPath: 'children',
			id: String(childA2.id), anchorId: String(childA1.id), position: 'before',
		}, null);
		expect(forbidden.status).toBe(403);

		const ok = await callReorder({
			kind: 'join', ownerCollection: 'parents', ownerId: String(parentA.id), fieldPath: 'children',
			id: String(childA2.id), anchorId: String(childA1.id), position: 'before',
		});
		expect(ok.status).toBe(200);
		const parentARows = (db.rows.get('children') ?? [])
			.filter((row) => String(row.parent) === String(parentA.id))
			.sort((a, b) => String(a[joinField]).localeCompare(String(b[joinField])));
		expect(parentARows.map((row) => row.id)).toEqual([childA2.id, childA1.id]);
		expect(String((db.rows.get('children') ?? []).find((row) => row.id === childB1.id)?.[joinField])).toBe(beforeB);

		const outsideScope = await callReorder({
			kind: 'join', ownerCollection: 'parents', ownerId: String(parentA.id), fieldPath: 'children',
			id: String(childB1.id), anchorId: String(childA1.id), position: 'before',
		});
		expect(outsideScope.status).toBe(409);
	});

	it('mutation rank-only con Drafts conserva contenido y snapshot incompletos', async () => {
		const [firstRank, secondRank] = generateNKeysBetween(null, null, 2);
		db.seed('draft-items', [
			{ id: 'draft-row', title: null, slug: null, _status: 'draft', _order: firstRank },
			{ id: 'published-row', title: 'Published', slug: 'published', _status: 'published', _order: secondRank },
		]);
		db.seed('_draft-items_versions', []);
		await db.create('_draft-items_versions', {
			id: 'draft-version',
			parent: 'draft-row',
			autosave: false,
			version: { id: 'draft-row', title: 'Draft title', slug: 'draft-title', _status: 'draft', _order: firstRank },
		});
		await db.create('_draft-items_versions', {
			id: 'published-version',
			parent: 'published-row',
			autosave: false,
			version: { id: 'published-row', title: 'Published', slug: 'published', _status: 'published', _order: secondRank },
		});

		const ok = await callReorder({
			kind: 'collection', collection: 'draft-items',
			id: 'draft-row', anchorId: 'published-row', position: 'after',
		});
		expect(ok.status).toBe(200);
		const main = await db.get('draft-items', 'draft-row');
		expect(main?.title).toBeNull();
		expect(main?.slug).toBeNull();
		expect(main?._status).toBe('draft');
		const newRank = String(main?._order);
		assert(newRank > secondRank, 'el draft se mueve después del publicado');
		const snapshot = await latestVersionSnapshot(
			db,
			config.collections.find((collection) => collection.slug === 'draft-items')!,
			'collection',
			'draft-row',
		);
		expect(snapshot?.title).toBe('Draft title');
		expect(snapshot?.slug).toBe('draft-title');
		expect(snapshot?._order).toBe(newRank);
	});
});
