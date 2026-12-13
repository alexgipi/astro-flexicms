import { describe, expect, it } from 'vitest';
import { ensureSchema } from '@flexicms/core/collections';
import { validateConfig } from '@flexicms/core/flexi/config-helpers';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
import {
	acquireLock,
	ensureLocksTable,
	getLock,
	isLockAlive,
	LOCKS_TABLE,
	lockTableFields,
	normalizeLockDocuments,
	renewLock,
	releaseLock,
	validateLockDocuments,
	type LockClock,
} from '@flexicms/core/locks';
import { MemoryDatabase } from '../../__helpers/memory-db';

/** Reloj fijo para renovaciones con fecha distinta (spec F1). */
function clockAt(iso: string): LockClock {
	const current = new Date(iso);
	return { now: () => current };
}

function mutableClock(iso: string) {
	let current = new Date(iso);
	return {
		clock: { now: () => current } as LockClock,
		advance: (ms: number) => { current = new Date(current.getTime() + ms); },
	};
}

function config(db: MemoryDatabase): FlexiCmsConfig {
	return {
		name: 'locked-documents-unit',
		db,
		collections: [{ slug: 'posts', fields: [{ name: 'title', type: 'text' }] }],
		globals: [{ slug: 'site_settings', label: 'Site', fields: [{ name: 'title', type: 'text' }] }],
	};
}

describe('locked-documents — R1 configuración (F1)', () => {
	it('default habilitado con duration 300; true equivale al default; false deshabilita', () => {
		expect(normalizeLockDocuments(undefined)).toEqual({ duration: 300 });
		expect(normalizeLockDocuments({ lockDocuments: true })).toEqual({ duration: 300 });
		expect(normalizeLockDocuments({ lockDocuments: false })).toBeNull();
		expect(normalizeLockDocuments({ lockDocuments: { duration: 600 } })).toEqual({ duration: 600 });
		expect(normalizeLockDocuments({ lockDocuments: {} })).toEqual({ duration: 300 });
	});

	it('duration se valida como entero > 0 en colecciones y globals', () => {
		const errors: string[] = [];
		validateLockDocuments("collection 'posts'", { duration: 0 }, errors);
		validateLockDocuments("global 'site'", { duration: 1.5 }, errors);
		validateLockDocuments("collection 'ok'", { duration: 600 }, errors);
		expect(errors).toHaveLength(2);
		expect(errors[0]).toContain('duration debe ser un entero > 0');
		expect(errors[1]).toContain('global');

		const cfg = config(new MemoryDatabase());
		cfg.collections[0].lockDocuments = { duration: -1 };
		expect(validateConfig(cfg).some((e) => e.includes('lockDocuments.duration'))).toBe(true);
	});
});

describe('locked-documents — R2 tabla interna (F1)', () => {
	it('ensureSchema crea flexicms_locks con índice único slug+docId y no la expone como colección', async () => {
		const db = new MemoryDatabase();
		const cfg = config(db);
		await ensureSchema(cfg);
		expect(await db.tableExists(LOCKS_TABLE)).toBe(true);
		expect(db.compoundIndexes.get(LOCKS_TABLE)).toContainEqual({
			fields: ['slug', 'docId'],
			unique: true,
		});
		expect(lockTableFields().map((f) => (f as { name: string }).name)).toEqual([
			'slug', 'docId', 'user', 'lockedAt', 'expiresAt',
		]);
		expect(cfg.collections.map((c) => c.slug)).not.toContain(LOCKS_TABLE);
		await expect(ensureLocksTable(db)).resolves.toBeUndefined();
	});
});

describe('locked-documents — ciclo de lock con reloj inyectable (F1)', () => {
	it('adquiere, renueva y libera; solo el dueño renueva/libera', async () => {
		const db = new MemoryDatabase();
		await ensureLocksTable(db);
		const { clock } = mutableClock('2026-12-12T10:00:00.000Z');
		const target = { slug: 'posts', docId: 'post-1' };

		const lock = await acquireLock(db, { ...target, user: 'u1', duration: 300, clock });
		expect(lock.user).toBe('u1');
		expect(lock.expiresAt).toBe('2026-12-12T10:05:00.000Z');
		expect(await getLock(db, target, { clock })).toEqual(lock);

		const renewed = await renewLock(db, { ...target, user: 'u1', duration: 300, clock: clockAt('2026-12-12T10:04:00.000Z') });
		expect(renewed?.expiresAt).toBe('2026-12-12T10:09:00.000Z');

		await expect(renewLock(db, { ...target, user: 'u2', clock })).rejects.toMatchObject({
			name: 'LockConflictError',
			status: 423,
		});
		expect(await releaseLock(db, { ...target, user: 'u2', clock })).toBe(false);
		expect(await releaseLock(db, { ...target, user: 'u1', clock })).toBe(true);
		expect(await getLock(db, target, { clock })).toBeNull();
	});

	it('take over transfiere el lock y el anterior lockeador pierde el suyo', async () => {
		const db = new MemoryDatabase();
		await ensureLocksTable(db);
		const { clock } = mutableClock('2026-12-12T10:00:00.000Z');
		const target = { slug: 'posts', docId: 'post-1' };
		await acquireLock(db, { ...target, user: 'u1', duration: 300, clock });

		await expect(acquireLock(db, { ...target, user: 'u2', duration: 300, clock })).rejects.toMatchObject({ status: 423 });
		const taken = await acquireLock(db, { ...target, user: 'u2', duration: 300, takeOver: true, clock });
		expect(taken.user).toBe('u2');
		expect(await getLock(db, target, { clock })).toMatchObject({ user: 'u2' });
		expect(await releaseLock(db, { ...target, user: 'u1', clock })).toBe(false);
	});

	it('un lock expirado no bloquea y puede ser sobreescrito (R2.3)', async () => {
		const db = new MemoryDatabase();
		await ensureLocksTable(db);
		const { clock, advance } = mutableClock('2026-12-12T10:00:00.000Z');
		const target = { slug: 'posts', docId: 'post-1' };
		const lock = await acquireLock(db, { ...target, user: 'u1', duration: 1, clock });
		expect(isLockAlive(lock, clock.now())).toBe(true);
		advance(1001);
		expect(isLockAlive(lock, clock.now())).toBe(false);
		expect(await getLock(db, target, { clock })).toBeNull();
		const next = await acquireLock(db, { ...target, user: 'u2', duration: 300, clock });
		expect(next.user).toBe('u2');
		expect(await db.count(LOCKS_TABLE)).toBe(1);
	});

	it('globals usan docId=null (R2.1)', async () => {
		const db = new MemoryDatabase();
		await ensureLocksTable(db);
		const { clock } = mutableClock('2026-12-12T10:00:00.000Z');
		const global = await acquireLock(db, { slug: 'site_settings', user: 'u1', duration: 300, clock });
		expect(global.docId).toBeNull();
		expect(await getLock(db, { slug: 'site_settings', docId: null }, { clock })).toMatchObject({ user: 'u1' });
	});
});
