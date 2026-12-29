import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { MongoClient } from 'mongodb';
import { postgresAdapter } from '@flexicms/db/postgres';
import { mongoAdapter } from '@flexicms/db/mongo';
import { createFlexicms } from '@flexicms/core/local-api';
import type { FlexiCmsConfig } from '@flexicms/core/flexi';
import type { CollectionHookArgs } from '@flexicms/core/flexi/types';
import type { HookFunction, HookRequest } from '@flexicms/core/flexi/context';

/**
 * spec `specs/database/transactions/` Fase 4 — all-or-nothing real contra
 * motores vivos: Order + Items con rollback conjunto (anidadas vía hooks),
 * acceso directo con ID sintético (R3.3), `disableTransaction` (R4.2) y modo
 * degradado (`transactionOptions: false`, R4.1; Mongo sin replica set, R1.2).
 *
 * Postgres corre con `DATABASE_URL`; Mongo es condicional (`MONGO_URI`) y sus
 * tests de transacción se saltan sin replica set. Aislamiento: base de datos
 * desechable por bloque (patrón de `test/migrations/`).
 */

const DATABASE_URL = process.env.DATABASE_URL;
const MONGO_URI = process.env.MONGO_URI;

/** La ventana de create/update garantiza `req` y `doc` en `afterChange`. */
type AfterChangeArgs = CollectionHookArgs & { req: HookRequest; doc: Record<string, unknown> };
type HookFn = HookFunction<AfterChangeArgs>;

interface HookBag {
	order?: HookFn | HookFn[];
}

function makeConfig(db: unknown, hooks: HookBag = {}, extra: Partial<FlexiCmsConfig> = {}): FlexiCmsConfig {
	return {
		name: 'transactions-int-test',
		db,
		collections: [
			{
				slug: 'orders',
				fields: [
					{ name: 'title', type: 'text', required: true },
					{ name: 'amount', type: 'number' },
				],
				hooks: hooks.order !== undefined
					? { afterChange: Array.isArray(hooks.order) ? hooks.order : [hooks.order] }
					: undefined,
			},
			{
				slug: 'items',
				fields: [
					{ name: 'label', type: 'text', required: true },
					{ name: 'orderId', type: 'text' },
				],
			},
		],
		globals: [],
		...extra,
	} as unknown as FlexiCmsConfig;
}

describe.skipIf(!DATABASE_URL)('transactions contra PostgreSQL (live)', () => {
	it('Order + Items: el write anidado del hook comparte la transacción y el fallo deshace todo (R2.1/R2.2)', async () => {
		const admin = new Pool({ connectionString: DATABASE_URL });
		const dbName = `flexicms_tx_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
		const base = new URL(DATABASE_URL as string);
		base.pathname = `/${dbName}`;
		await admin.query(`CREATE DATABASE "${dbName}"`);
		try {
			const adapter = postgresAdapter({
				pool: { connectionString: base.toString(), max: 2, idleTimeoutMillis: 300, allowExitOnIdle: true },
			});
			const flexicms = createFlexicms(makeConfig(adapter, {
				order: [
					async ({ req, doc }) => {
						// Anidada vía `req`: comparte la transacción del padre (R2.2).
						await req.flexicms!.create({
							collection: 'items',
							data: { label: `item-de-${String(doc.id)}`, orderId: String(doc.id) },
							req,
						});
					},
					async () => {
						throw new Error('boom después del write anidado');
					},
				],
			}));
			await expect(flexicms.create({ collection: 'orders', data: { title: 'fallará', amount: 1 } }))
				.rejects.toThrow('boom después del write anidado');
			expect(await adapter.count('orders')).toBe(0);
			expect(await adapter.count('items')).toBe(0);
		} finally {
			// Margen de idle: el pool del adapter (`allowExitOnIdle`) cierra sus
			// conexiones antes del DROP (patrón de `test/migrations/`).
			await new Promise((resolve) => setTimeout(resolve, 400));
			await admin.query(`DROP DATABASE "${dbName}"`);
			await admin.end();
		}
	});

	it('Order + Items: sin fallo, el write anidado persiste junto al padre (R2.2)', async () => {
		const admin = new Pool({ connectionString: DATABASE_URL });
		const dbName = `flexicms_tx_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
		const base = new URL(DATABASE_URL as string);
		base.pathname = `/${dbName}`;
		await admin.query(`CREATE DATABASE "${dbName}"`);
		try {
			const adapter = postgresAdapter({
				pool: { connectionString: base.toString(), max: 2, idleTimeoutMillis: 300, allowExitOnIdle: true },
			});
			const flexicms = createFlexicms(makeConfig(adapter, {
				order: async ({ req, doc }) => {
					await req.flexicms!.create({
						collection: 'items',
						data: { label: 'committed', orderId: String(doc.id) },
						req,
					});
				},
			}));
			const order = await flexicms.create({ collection: 'orders', data: { title: 'ok', amount: 2 } });
			expect(await adapter.count('orders')).toBe(1);
			const items = await adapter.list('items', { where: { orderId: { equals: String(order.id) } } });
			expect(items).toHaveLength(1);
		} finally {
			// Margen de idle antes del DROP (patrón de `test/migrations/`).
			await new Promise((resolve) => setTimeout(resolve, 400));
			await admin.query(`DROP DATABASE "${dbName}"`);
			await admin.end();
		}
	});

	it('acceso directo con ID sintético: commit persiste y rollback descarta (R3.3)', async () => {
		const admin = new Pool({ connectionString: DATABASE_URL });
		const dbName = `flexicms_tx_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
		const base = new URL(DATABASE_URL as string);
		base.pathname = `/${dbName}`;
		await admin.query(`CREATE DATABASE "${dbName}"`);
		try {
			const adapter = postgresAdapter({
				pool: { connectionString: base.toString(), max: 2, idleTimeoutMillis: 300, allowExitOnIdle: true },
			});
			const flexicms = createFlexicms(makeConfig(adapter));

			// Commit: la petición sintética `{ transactionID }` fuera del ciclo HTTP.
			const txID = await adapter.beginTransaction!();
			expect(typeof txID).toBe('string');
			const created = await flexicms.create({
				collection: 'orders',
				data: { title: 'committed', amount: 3 },
				req: { transactionID: txID! },
			});
			await adapter.commitTransaction!(txID!);
			expect(await adapter.count('orders')).toBe(1);
			expect(String(created.id)).toBeTruthy();

			// Rollback: nada persiste.
			const rollbackID = await adapter.beginTransaction!();
			await flexicms.create({
				collection: 'orders',
				data: { title: 'discarded', amount: 4 },
				req: { transactionID: rollbackID! },
			});
			await adapter.rollbackTransaction!(rollbackID!);
			expect(await adapter.count('orders')).toBe(1);

			// El ID finalizado no se reutiliza: error explícito (R2.4/R3.2).
			await expect(flexicms.create({
				collection: 'orders',
				data: { title: 'stale', amount: 5 },
				req: { transactionID: rollbackID! },
			})).rejects.toThrow(/no está activa/);
		} finally {
			// Margen de idle antes del DROP (patrón de `test/migrations/`).
			await new Promise((resolve) => setTimeout(resolve, 400));
			await admin.query(`DROP DATABASE "${dbName}"`);
			await admin.end();
		}
	});

	it('lecturas y validaciones anidadas ven escrituras no confirmadas de la transacción (R2.2)', async () => {
		const admin = new Pool({ connectionString: DATABASE_URL });
		const dbName = `flexicms_tx_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
		const base = new URL(DATABASE_URL as string);
		base.pathname = `/${dbName}`;
		await admin.query(`CREATE DATABASE "${dbName}"`);
		try {
			const adapter = postgresAdapter({
				pool: { connectionString: base.toString(), max: 2, idleTimeoutMillis: 300, allowExitOnIdle: true },
			});
			let hookSawAuthor = false;
			const flexicms = createFlexicms({
				name: 'transactions-int-nested-reads',
				db: adapter,
				collections: [
					{
						slug: 'orders',
						fields: [{ name: 'title', type: 'text', required: true }],
					},
					{
						slug: 'items',
						fields: [
							{ name: 'label', type: 'text', required: true },
							{ name: 'order', type: 'relationship', relationTo: 'orders', required: true },
						],
						hooks: {
							beforeValidate: [async ({ req }: any) => {
								const found = await req.flexicms!.find({
									collection: 'orders',
									limit: 10,
									req,
								});
								hookSawAuthor = found.docs.length > 0;
							}],
						},
					},
				],
				globals: [],
			} as unknown as FlexiCmsConfig);

			const txID = await adapter.beginTransaction!();
			const order = await flexicms.create({
				collection: 'orders',
				data: { title: 'padre' },
				req: { transactionID: txID! },
			});
			const item = await flexicms.create({
				collection: 'items',
				data: { label: 'hijo', order: String(order.id) },
				req: { transactionID: txID! },
			});
			// La relación recién creada dentro de la misma transacción es válida
			// y el hook beforeValidate la ve con su req transaccional.
			expect(String(item.id)).toBeTruthy();
			expect(hookSawAuthor).toBe(true);
			await adapter.commitTransaction!(txID!);
			expect(await adapter.count('orders')).toBe(1);
			expect(await adapter.count('items')).toBe(1);
		} finally {
			await new Promise((resolve) => setTimeout(resolve, 400));
			await admin.query(`DROP DATABASE "${dbName}"`);
			await admin.end();
		}
	});

	it('disableTransaction corre sin transacción (R4.2) y transactionOptions: false degrada (R4.1)', async () => {
		const admin = new Pool({ connectionString: DATABASE_URL });
		const dbName = `flexicms_tx_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
		const base = new URL(DATABASE_URL as string);
		base.pathname = `/${dbName}`;
		await admin.query(`CREATE DATABASE "${dbName}"`);
		try {
			const adapter = postgresAdapter({
				pool: { connectionString: base.toString(), max: 2, idleTimeoutMillis: 300, allowExitOnIdle: true },
			});
			const flexicms = createFlexicms(makeConfig(adapter, {
				order: async ({ req, doc }) => {
					await req.flexicms!.create({
						collection: 'items',
						data: { label: 'sin-tx', orderId: String(doc.id) },
						req,
						disableTransaction: true,
					});
				},
			}));
			await flexicms.create({ collection: 'orders', data: { title: 'no-tx', amount: 6 }, disableTransaction: true });
			expect(await adapter.count('orders')).toBe(1);
			expect(await adapter.count('items')).toBe(1);

			// R4.1: adapter con transacciones deshabilitadas — beginTransaction → null.
			const disabled = postgresAdapter({
				pool: { connectionString: base.toString(), max: 2, idleTimeoutMillis: 300, allowExitOnIdle: true },
				transactionOptions: false,
			});
			expect(await disabled.beginTransaction!()).toBeNull();
			const disabledFlexicms = createFlexicms(makeConfig(disabled));
			await disabledFlexicms.create({ collection: 'orders', data: { title: 'degradado', amount: 7 } });
			// Mismo DB que el adapter anterior: 'no-tx' + 'degradado' = 2.
			expect(await disabled.count('orders')).toBe(2);
		} finally {
			await admin.query(`DROP DATABASE "${dbName}"`);
			await admin.end();
		}
	});
});

describe.skipIf(!MONGO_URI)('transactions contra MongoDB (live, condicional)', () => {
	it('con replica set: rollback conjunto del write anidado; sin replica set: modo degradado con null (R1.2)', async () => {
		const client = new MongoClient(MONGO_URI as string, { serverSelectionTimeoutMS: 5_000 });
		const dbName = `flexicms_tx_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
		try {
			await client.connect();
		} catch (error) {
			// Sin close() los monitors de topología quedan vivos en el worker.
			await client.close().catch(() => undefined);
			throw error;
		}
		await client.db(dbName).dropDatabase();
		try {
			const adapter = mongoAdapter({ url: MONGO_URI, dbName });
			const firstID = await adapter.beginTransaction!();
			if (firstID === null) {
				// R1.2: sin replica set el modo degradado es explícito, no un fallo.
				expect(firstID).toBeNull();
				return;
			}
			await adapter.rollbackTransaction!(firstID);

			const flexicms = createFlexicms(makeConfig(adapter, {
				order: [
					async ({ req, doc }) => {
						await req.flexicms!.create({
							collection: 'items',
							data: { label: 'mongo-nested', orderId: String(doc.id) },
							req,
						});
					},
					async () => {
						throw new Error('mongo boom');
					},
				],
			}));
			await expect(flexicms.create({ collection: 'orders', data: { title: 'mongo-rollback' } }))
				.rejects.toThrow('mongo boom');
			expect(await adapter.count('orders')).toBe(0);
			expect(await adapter.count('items')).toBe(0);

			// R3.3 con Mongo: ID sintético + commit. Instancia sin hooks — el
			// `afterChange` que lanza 'mongo boom' aplica solo al bloque de
			// rollback anterior y correría también sobre este create.
			const txID = await adapter.beginTransaction!();
			const plainFlexicms = createFlexicms(makeConfig(adapter));
			const created = await plainFlexicms.create({
				collection: 'orders',
				data: { title: 'mongo-commit' },
				req: { transactionID: txID! },
			});
			await adapter.commitTransaction!(txID!);
			expect(await adapter.count('orders')).toBe(1);
			expect(String(created.id)).toBeTruthy();
		} finally {
			await client.db(dbName).dropDatabase();
			await client.close();
		}
	});
});
