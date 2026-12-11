/**
 * spec `specs/database/mongodb-adapter/` F3/R3.2 — `bulkOperationsSingleTransaction`:
 * con el atributo del contrato activo, los bulk update/delete de la Local API
 * procesan cada documento en su **propia** ventana transaccional en lugar de
 * una compartida all-or-nothing (DocumentDB/Azure Cosmos con límites de
 * transacción). El fake `MemoryDatabase` implementa el acceso directo por ID,
 * así que la ventana corre por la rama real.
 */
import { describe, expect, it, vi } from 'vitest';
import { createFlexicms } from '@flexicms/core/local-api';
import type { FlexiCmsConfig } from '@flexicms/core/flexi';
import { MemoryDatabase } from '../../__helpers/memory-db';

function makeConfig(db: MemoryDatabase): FlexiCmsConfig {
	return {
		name: 'bulk-single-transaction-test',
		db,
		collections: [
			{
				slug: 'orders',
				fields: [
					{ name: 'title', type: 'text' },
					{ name: 'amount', type: 'number' },
				],
			},
		],
	} as unknown as FlexiCmsConfig;
}

describe('mongodb-adapter R3.2 — bulkOperationsSingleTransaction (ventanas por fila)', () => {
	it('default: el bulk update comparte una única transacción (all-or-nothing)', async () => {
		const db = new MemoryDatabase();
		const flexicms = createFlexicms(makeConfig(db));
		await flexicms.create({ collection: 'orders', data: { title: 'A' } });
		await flexicms.create({ collection: 'orders', data: { title: 'B' } });
		const begin = vi.spyOn(db, 'beginTransaction');
		const { docs } = await flexicms.update({ collection: 'orders', where: {}, data: { amount: 1 } });
		expect(docs).toHaveLength(2);
		expect(begin).toHaveBeenCalledTimes(1);
	});

	it('con el atributo activo: una transacción por documento', async () => {
		const db = new MemoryDatabase();
		db.bulkOperationsSingleTransaction = true;
		const flexicms = createFlexicms(makeConfig(db));
		await flexicms.create({ collection: 'orders', data: { title: 'A' } });
		await flexicms.create({ collection: 'orders', data: { title: 'B' } });
		await flexicms.create({ collection: 'orders', data: { title: 'C' } });
		const begin = vi.spyOn(db, 'beginTransaction');
		const { docs } = await flexicms.update({ collection: 'orders', where: {}, data: { amount: 2 } });
		expect(docs).toHaveLength(3);
		expect(begin).toHaveBeenCalledTimes(3);
	});

	it('con el atributo activo: el bulk delete también abre una transacción por documento', async () => {
		const db = new MemoryDatabase();
		db.bulkOperationsSingleTransaction = true;
		const flexicms = createFlexicms(makeConfig(db));
		await flexicms.create({ collection: 'orders', data: { title: 'A' } });
		await flexicms.create({ collection: 'orders', data: { title: 'B' } });
		const begin = vi.spyOn(db, 'beginTransaction');
		const { docs, errors } = await flexicms.delete({ collection: 'orders', where: {} });
		expect(errors).toEqual([]);
		expect(docs).toHaveLength(2);
		expect(begin).toHaveBeenCalledTimes(2);
		expect(await db.count('orders')).toBe(0);
	});

	it('una fila fallida no deshace las demás: los errors por fila se mantienen', async () => {
		const db = new MemoryDatabase();
		db.bulkOperationsSingleTransaction = true;
		const config = makeConfig(db);
		(config.collections as unknown as Array<{ hooks: unknown }>)[0].hooks = {
			beforeChange: [
				async ({ originalDoc }: { originalDoc?: Record<string, unknown> }) => {
					if (originalDoc?.title === 'B') throw new Error('row failure');
				},
			],
		};
		const flexicms = createFlexicms(config);
		await flexicms.create({ collection: 'orders', data: { title: 'A' } });
		await flexicms.create({ collection: 'orders', data: { title: 'B' } });
		const { docs, errors } = await flexicms.update({ collection: 'orders', where: {}, data: { amount: 3 } });
		const manyErrors = errors as string[];
		expect(docs).toHaveLength(1);
		expect(manyErrors).toHaveLength(1);
		expect(manyErrors[0]).toContain('row failure');
		// La fila fallida no se escribió; la otra sí.
		const rows = await db.list('orders', {});
		expect(rows).toHaveLength(2);
		expect(rows.find((r) => r.title === 'A')?.amount).toBe(3);
		expect(rows.find((r) => r.title === 'B')?.amount).toBe(undefined);
	});
});
