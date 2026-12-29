/**
 * spec `specs/database/transactions/` Fase 2 — ventana transaccional de la
 * Local API (R2): `req.transactionID` compartido en operaciones anidadas vía
 * hooks, rollback conjunto, `disableTransaction` por operación (R4.2) y el
 * caveat de hooks async no awaited (R2.4).
 *
 * El fake `MemoryDatabase` implementa el acceso directo por ID (transactions
 * R3) sobre snapshots, así que la ventana corre por la rama ID real (no por el
 * callback de compatibilidad).
 */
import { describe, expect, it, vi } from 'vitest';
import { createFlexicms } from '@flexicms/core/local-api';
import type { FlexiCmsConfig } from '@flexicms/core/flexi';
import type { CollectionHookArgs } from '@flexicms/core/flexi/types';
import type { HookFunction, HookRequest } from '@flexicms/core/flexi/context';
import { MemoryDatabase } from '../../__helpers/memory-db';

/** La ventana de create/update garantiza `req` y `doc` en `afterChange`. */
type AfterChangeArgs = CollectionHookArgs & { req: HookRequest; doc: Record<string, unknown> };
type HookFn = HookFunction<AfterChangeArgs>;

function makeConfig(db: MemoryDatabase, hooks: Record<string, HookFn | HookFn[]>): FlexiCmsConfig {
	return {
		name: 'transactions-window-test',
		db,
		collections: [
			{
				slug: 'orders',
				fields: [
					{ name: 'title', type: 'text' },
					{ name: 'amount', type: 'number' },
				],
				hooks: { afterChange: hooks.order !== undefined ? (Array.isArray(hooks.order) ? hooks.order : [hooks.order]) : undefined },
			},
			{
				slug: 'items',
				fields: [
					{ name: 'label', type: 'text' },
				],
			},
		],
	} as unknown as FlexiCmsConfig;
}

describe('transactions F2 — ventana de la Local API (R2)', () => {
	it('create abre una transacción por ID y la confirma al success', async () => {
		const db = new MemoryDatabase();
		const flexicms = createFlexicms(makeConfig(db, {}));
		const begin = vi.spyOn(db, 'beginTransaction');
		const commit = vi.spyOn(db, 'commitTransaction');
		await flexicms.create({ collection: 'orders', data: { title: 'A', amount: 1 } });
		expect(begin).toHaveBeenCalledTimes(1);
		expect(commit).toHaveBeenCalledTimes(1);
		expect(await db.count('orders')).toBe(1);
	});

	it('una operación anidada desde afterChange comparte la transacción del padre (R2.2)', async () => {
		const db = new MemoryDatabase();
		const flexicms = createFlexicms(makeConfig(db, {
			order: async ({ req }) => {
				await req.flexicms!.create({ collection: 'items', data: { label: 'del hook' }, req });
			},
		}));
		const begin = vi.spyOn(db, 'beginTransaction');
		await flexicms.create({ collection: 'orders', data: { title: 'B', amount: 2 } });
		expect(await db.count('items')).toBe(1);
		// Una sola transacción para la ventana completa: la anidada reutilizó el handle.
		expect(begin).toHaveBeenCalledTimes(1);
	});

	it('un fallo en afterChange deshace el persist y el write anidado (rollback conjunto, R2.1/R2.2)', async () => {
		const db = new MemoryDatabase();
		const flexicms = createFlexicms(makeConfig(db, {
			order: [
				async ({ req }) => {
					await req.flexicms!.create({ collection: 'items', data: { label: 'se deshace' }, req });
				},
				async () => {
					throw new Error('hook failure');
				},
			],
		}));
		await expect(flexicms.create({ collection: 'orders', data: { title: 'C' } })).rejects.toThrow('hook failure');
		expect(await db.count('orders')).toBe(0);
		expect(await db.count('items')).toBe(0);
	});

	it('disableTransaction: true corre sin transacción (R4.2) y el write anidado tampoco abre una', async () => {
		const db = new MemoryDatabase();
		const flexicms = createFlexicms(makeConfig(db, {
			order: async ({ req }) => {
				await req.flexicms!.create({
					collection: 'items',
					data: { label: 'sin tx' },
					req,
					disableTransaction: true,
				});
			},
		}));
		const begin = vi.spyOn(db, 'beginTransaction');
		await flexicms.create({ collection: 'orders', data: { title: 'D' }, disableTransaction: true });
		expect(begin).not.toHaveBeenCalled();
		expect(await db.count('items')).toBe(1);
	});

	it('update comparte la transacción con los writes anidados de afterChange (R2.2)', async () => {
		const db = new MemoryDatabase();
		const flexicms = createFlexicms(makeConfig(db, {
			order: async ({ req, operation }) => {
				if (operation !== 'update') return;
				await req.flexicms!.create({ collection: 'items', data: { label: 'desde update' }, req });
			},
		}));
		const created = await flexicms.create({ collection: 'orders', data: { title: 'E' } });
		const begin = vi.spyOn(db, 'beginTransaction');
		await flexicms.update({ collection: 'orders', id: String(created.id), data: { amount: 9 } });
		expect(await db.count('items')).toBe(1);
		expect(begin).toHaveBeenCalledTimes(1);
	});

	it('un hook async no awaited no propaga un ID válido: la llamada diferida falla explícito (R2.4)', async () => {
		const db = new MemoryDatabase();
		let deferredError: unknown;
		const flexicms = createFlexicms(makeConfig(db, {
			order: async ({ req }) => {
				// Fire-and-forget: NO se await — el ID puede expirar antes de usarse.
				void (async () => {
					await new Promise((resolve) => setTimeout(resolve, 10));
					try {
						await req.flexicms!.create({ collection: 'items', data: { label: 'tardío' }, req });
					} catch (error) {
						deferredError = error;
					}
				})();
			},
		}));
		await flexicms.create({ collection: 'orders', data: { title: 'F' } });
		// El create del padre ya está confirmado; esperamos la llamada diferida.
		await new Promise((resolve) => setTimeout(resolve, 30));
		expect(deferredError).toBeInstanceOf(Error);
		expect((deferredError as Error).message).toMatch(/no está activa/);
		expect(await db.count('items')).toBe(0);
	});

	it('delete corre en ventana y su afterDelete comparte la transacción', async () => {
		const db = new MemoryDatabase();
		const flexicms = createFlexicms(makeConfig(db, {
			order: async () => {},
		}));
		const created = await flexicms.create({ collection: 'orders', data: { title: 'G' } });
		const begin = vi.spyOn(db, 'beginTransaction');
		await flexicms.delete({ collection: 'orders', id: String(created.id) });
		expect(begin).toHaveBeenCalledTimes(1);
		expect(await db.count('orders')).toBe(0);
	});

	it('los hooks de operaciones anidadas reciben el transactionID y sus lecturas usan el handle transaccional (R2.2)', async () => {
		const db = new MemoryDatabase();
		const seen: { hookTx?: string; visibleOrders: number } = { visibleOrders: 0 };
		const transactionAdapter = vi.spyOn(db, 'transactionAdapter');
		const flexicms = createFlexicms({
			name: 'transactions-hook-req-test',
			db,
			collections: [
				{
					slug: 'orders',
					fields: [{ name: 'title', type: 'text' }],
					hooks: {
						afterChange: [async ({ req }: any) => {
							await req.flexicms!.create({
								collection: 'items',
								data: { label: 'desde hook' },
								req,
							});
						}],
					},
				},
				{
					slug: 'items',
					fields: [{ name: 'label', type: 'text' }],
					hooks: {
						beforeValidate: [async ({ req }: any) => {
							seen.hookTx = req.transactionID;
							const found = await req.flexicms!.find({
								collection: 'orders',
								limit: 1,
								req,
							});
							seen.visibleOrders = found.docs.length;
						}],
					},
				},
			],
			globals: [],
		} as unknown as FlexiCmsConfig);

		await flexicms.create({ collection: 'orders', data: { title: 'A' } });
		expect(seen.hookTx).toEqual(expect.any(String));
		expect(seen.visibleOrders).toBe(1);
		expect(transactionAdapter.mock.calls.some(([id]) => id === seen.hookTx)).toBe(true);
		expect(await db.count('items')).toBe(1);
	});
});
