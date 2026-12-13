import { describe, expect, it } from 'vitest';
import { ensureSchema } from '@flexicms/core/collections';
import { createFlexicms } from '@flexicms/core/local-api/instance';
import { acquireLock, getLock, LOCKS_TABLE } from '@flexicms/core/locks';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { MemoryDatabase } from '../../__helpers/memory-db';

/**
 * admin/locked-documents/spec R4 + R7.1: ciclo completo con la Local API real
 * sobre el adapter memory. Cubre adquisición/renovación/expiración/take over,
 * `overrideLock` (true/false), globals y `lockDocuments: false`.
 */
function config(db: MemoryDatabase): FlexiCmsConfig {
	return {
		name: 'locked-documents-int',
		db,
		collections: [
			{ slug: 'posts', fields: [{ name: 'title', type: 'text' }] },
			{ slug: 'notes', lockDocuments: false, fields: [{ name: 'title', type: 'text' }] },
		],
		globals: [{ slug: 'site_settings', label: 'Site', fields: [{ name: 'title', type: 'text' }] }],
	};
}

async function setup() {
	const db = new MemoryDatabase();
	const cfg = config(db);
	await ensureSchema(cfg);
	const flexicms = createFlexicms(cfg);
	const created = await flexicms.create({ collection: 'posts', data: { title: 'Original' } });
	const id = created.id as string | number;
	return { db, cfg, flexicms, id };
}

const alice = { id: 'u-alice', roles: ['editor'] };
const bob = { id: 'u-bob', roles: ['editor'] };

describe('locked-documents — R4 Local API (F2)', () => {
	it('overrideLock: false rechaza update/delete de un lock ajeno (423) y no toca datos', async () => {
		const { db, flexicms, id } = await setup();
		await acquireLock(db, { slug: 'posts', docId: id, user: bob, duration: 300 });

		await expect(flexicms.update({
			collection: 'posts', id, data: { title: 'Hacked' }, overrideLock: false, user: alice,
		})).rejects.toMatchObject({ status: 423 });
		await expect(flexicms.delete({
			collection: 'posts', id, overrideLock: false, user: alice,
		})).rejects.toMatchObject({ status: 423 });
		expect(await db.get('posts', id)).toMatchObject({ title: 'Original' });
		expect(await getLock(db, { slug: 'posts', docId: id })).toMatchObject({ user: 'u-bob' });
	});

	it('el error identifica al lockeador', async () => {
		const { db, flexicms, id } = await setup();
		await acquireLock(db, { slug: 'posts', docId: id, user: bob, duration: 300 });
		await expect(flexicms.update({
			collection: 'posts', id, data: { title: 'Hacked' }, overrideLock: false, user: alice,
		})).rejects.toThrow(/u-bob/);
	});

	it('overrideLock: true (default) ignora el lock; el lock propio nunca bloquea', async () => {
		const { db, flexicms, id } = await setup();
		await acquireLock(db, { slug: 'posts', docId: id, user: bob, duration: 300 });

		await expect(flexicms.update({
			collection: 'posts', id, data: { title: 'By default' }, user: alice,
		})).resolves.toMatchObject({ title: 'By default' });
		await expect(flexicms.update({
			collection: 'posts', id, data: { title: 'Explicit' }, overrideLock: true, user: alice,
		})).resolves.toMatchObject({ title: 'Explicit' });

		await acquireLock(db, { slug: 'posts', docId: id, user: alice, duration: 300, takeOver: true });
		await expect(flexicms.update({
			collection: 'posts', id, data: { title: 'Own lock' }, overrideLock: false, user: alice,
		})).resolves.toMatchObject({ title: 'Own lock' });
	});

	it('un lock propio identificado por email (sin id) tampoco bloquea', async () => {
		const { db, flexicms, id } = await setup();
		const carol = { email: 'carol@example.com' };
		await acquireLock(db, { slug: 'posts', docId: id, user: carol, duration: 300 });
		expect(await getLock(db, { slug: 'posts', docId: id })).toMatchObject({ user: 'carol@example.com' });
		await expect(flexicms.update({
			collection: 'posts', id, data: { title: 'Own lock by email' }, overrideLock: false, user: carol,
		})).resolves.toMatchObject({ title: 'Own lock by email' });
	});

	it('lock expirado no bloquea (R2.3)', async () => {
		const { db, flexicms, id } = await setup();
		await db.create(LOCKS_TABLE, {
			slug: 'posts', docId: String(id), user: 'u-bob',
			lockedAt: '2026-12-12T09:59:00.000Z', expiresAt: '2026-12-12T10:00:00.000Z',
		});
		await expect(flexicms.update({
			collection: 'posts', id, data: { title: 'Expired' }, overrideLock: false, user: alice,
		})).resolves.toMatchObject({ title: 'Expired' });
		expect(await getLock(db, { slug: 'posts', docId: id })).toBeNull();
	});

	it('lockDocuments: false no consulta ni respeta locks', async () => {
		const { db, flexicms } = await setup();
		const note = await flexicms.create({ collection: 'notes', data: { title: 'Note' } });
		await db.create(LOCKS_TABLE, {
			slug: 'notes', docId: String(note.id), user: 'u-bob',
			lockedAt: '2026-12-12T10:00:00.000Z', expiresAt: '2099-12-12T10:00:00.000Z',
		});
		await expect(flexicms.update({
			collection: 'notes', id: note.id as string | number, data: { title: 'Unlocked' }, overrideLock: false, user: alice,
		})).resolves.toMatchObject({ title: 'Unlocked' });
		await expect(flexicms.delete({
			collection: 'notes', id: note.id as string | number, overrideLock: false, user: alice,
		})).resolves.toMatchObject({ title: 'Unlocked' });
	});

	it('update/delete por where respetan el lock por fila', async () => {
		const { db, flexicms, id } = await setup();
		await acquireLock(db, { slug: 'posts', docId: id, user: bob, duration: 300 });
		await expect(flexicms.update({
			collection: 'posts', where: { id: { equals: id } }, data: { title: 'Bulk' }, overrideLock: false, user: alice,
		})).resolves.toMatchObject({ docs: [], errors: [expect.stringContaining('u-bob')] });
		await expect(flexicms.delete({
			collection: 'posts', where: { id: { equals: id } }, overrideLock: false, user: alice,
		})).resolves.toMatchObject({ docs: [], errors: [expect.stringContaining('u-bob')] });
	});

	it('updateGlobal respeta el lock del global (docId=null)', async () => {
		const { db, flexicms } = await setup();
		await acquireLock(db, { slug: 'site_settings', user: bob, duration: 300 });
		await expect(flexicms.updateGlobal({
			slug: 'site_settings', data: { title: 'Hacked' }, overrideLock: false, user: alice,
		})).rejects.toMatchObject({ status: 423 });
		await expect(flexicms.updateGlobal({
			slug: 'site_settings', data: { title: 'OK' }, user: alice,
		})).resolves.toMatchObject({ title: 'OK' });
	});

	it('take over transfiere el lock al nuevo editor', async () => {
		const { db, id } = await setup();
		const first = await acquireLock(db, { slug: 'posts', docId: id, user: alice, duration: 300 });
		const taken = await acquireLock(db, { slug: 'posts', docId: id, user: bob, duration: 300, takeOver: true });
		expect(taken.id).toBe(first.id);
		expect(taken.user).toBe('u-bob');
		expect(await getLock(db, { slug: 'posts', docId: id })).toMatchObject({ user: 'u-bob' });
	});
});
