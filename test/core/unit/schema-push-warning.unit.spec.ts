import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureSchema } from '@flexicms/core/collections';
import { MemoryDatabase } from '../../__helpers/memory-db';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';

/**
 * spec `specs/database/migrations/` Fase 3, R4.4 — el push de Postgres
 * (`ensureSchema` → `syncColumns`) clasifica los drops contra la DB y pide
 * confirmación antes de dropear; nunca en silencio. En vitest no hay TTY, así
 * que el prompt real queda cubierto en `packages/db/tests/schema-diff.test.ts`
 * y aquí se verifican los caminos no interactivos: abort sin flag y aplicar
 * con `FLEXICMS_ACCEPT_DATA_LOSS`.
 */

class PushDatabase extends MemoryDatabase {
	dropped: Array<{ table: string; column: string }> = [];

	async dropColumn(name: string, column: string): Promise<void> {
		this.dropped.push({ table: name, column });
	}
}

function makeConfig(db: PushDatabase): FlexiCmsConfig {
	return {
		name: 'Push warning test',
		collections: [{
			slug: 'categories',
			labels: { singular: 'Category', plural: 'Categories' },
			fields: [{ name: 'title', type: 'text' }],
		}],
		globals: [],
		db,
	};
}

async function makeAdapter(legacyNote: unknown): Promise<PushDatabase> {
	const db = new PushDatabase();
	await db.createTable('categories', []);
	await db.create('categories', { title: 'a', legacyNote });
	await db.create('categories', { title: 'b', legacyNote });
	return db;
}

let errorSpy: ReturnType<typeof vi.spyOn>;
let infoSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
	delete process.env.FLEXICMS_ACCEPT_DATA_LOSS;
	errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
	infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
});

afterEach(() => {
	delete process.env.FLEXICMS_ACCEPT_DATA_LOSS;
	errorSpy.mockRestore();
	infoSpy.mockRestore();
});

describe('migrations F3 — push (ensureSchema/syncColumns) confirma antes de dropear (R4.4)', () => {
	it('columna con datos, sin TTY y sin flag: retiene la columna y lo dice alto', async () => {
		const db = await makeAdapter('old');

		await ensureSchema(makeConfig(db));

		expect(db.dropped).toEqual([]);
		const messages = errorSpy.mock.calls.map((call) => String(call[0]));
		expect(messages.some((m) => m.includes('Poda omitida en "categories"'))).toBe(true);
		expect(messages.some((m) => m.includes('FLEXICMS_ACCEPT_DATA_LOSS'))).toBe(true);
		expect(messages.some((m) => m.includes('legacyNote'))).toBe(true);
	});

	it('columna con datos, con FLEXICMS_ACCEPT_DATA_LOSS: aplica el drop tras imprimir el warning', async () => {
		const db = await makeAdapter('old');
		process.env.FLEXICMS_ACCEPT_DATA_LOSS = 'true';

		await ensureSchema(makeConfig(db));

		expect(db.dropped).toEqual([{ table: 'categories', column: 'legacyNote' }]);
		expect(errorSpy.mock.calls.some((call) => String(call[0]).includes('DATA LOSS WARNING'))).toBe(true);
		expect(errorSpy.mock.calls.some((call) => String(call[0]).includes('2 rows with data'))).toBe(true);
	});

	it('columna sin datos (0 filas, R4.2): dropea sin flag ni warning', async () => {
		const db = await makeAdapter(null);

		await ensureSchema(makeConfig(db));

		expect(db.dropped).toEqual([{ table: 'categories', column: 'legacyNote' }]);
		expect(errorSpy.mock.calls.some((call) => String(call[0]).includes('DATA LOSS WARNING'))).toBe(false);
	});
});
