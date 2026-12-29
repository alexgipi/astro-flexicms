import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { ensureSchema } from '@flexicms/core/collections';
import { readSchemaPushMarker } from '@flexicms/db/schema-diff';
import { MIGRATIONS_TABLE } from '@flexicms/db/schema-diff';
import { MemoryDatabase } from '../../__helpers/memory-db';
import type { CollectionField, FlexiCmsConfig } from '@flexicms/core/flexi/types';

/**
 * spec `specs/database/migrations/` Fase 3, R4.4 — el push de Postgres
 * (`ensureSchema` → `syncColumns`) clasifica los drops contra la DB y pide
 * confirmación antes de dropear; nunca en silencio. En vitest no hay TTY, así
 * que el prompt real queda cubierto en `packages/db/tests/schema-diff.test.ts`
 * y aquí se verifican los caminos no interactivos: abort sin flag y aplicar
 * con `FLEXICMS_ACCEPT_DATA_LOSS`.
 *
 * R4.5 (parity dev con Payload `pushDevSchema`): el mismo flujo cubre los
 * cambios de tipo incompatibles — caso nominal `localized` ↔ simple
 * (localization/spec R5.3): convertir el campo no destruye en silencio y el
 * esquema pedido por la config no queda a medias sin avisar.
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
let warnSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
	delete process.env.FLEXICMS_ACCEPT_DATA_LOSS;
	errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
	infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
	warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
	delete process.env.FLEXICMS_ACCEPT_DATA_LOSS;
	errorSpy.mockRestore();
	infoSpy.mockRestore();
	warnSpy.mockRestore();
});

describe('migrations F3 — push (ensureSchema/syncColumns) confirma antes de dropear (R4.4)', () => {
	it('columna con datos, sin TTY y sin flag: retiene la columna y lo dice alto', async () => {
		const db = await makeAdapter('old');

		await ensureSchema(makeConfig(db));

		expect(db.dropped).toEqual([]);
		const messages: string[] = errorSpy.mock.calls.map((call: unknown[]) => String(call[0]));
		expect(messages.some((m) => m.includes('Poda omitida en "categories"'))).toBe(true);
		expect(messages.some((m) => m.includes('FLEXICMS_ACCEPT_DATA_LOSS'))).toBe(true);
		expect(messages.some((m) => m.includes('legacyNote'))).toBe(true);
	});

	it('columna con datos, con FLEXICMS_ACCEPT_DATA_LOSS: aplica el drop tras imprimir el warning', async () => {
		const db = await makeAdapter('old');
		process.env.FLEXICMS_ACCEPT_DATA_LOSS = 'true';

		await ensureSchema(makeConfig(db));

		expect(db.dropped).toEqual([{ table: 'categories', column: 'legacyNote' }]);
		expect(errorSpy.mock.calls.some((call: unknown[]) => String(call[0]).includes('DATA LOSS WARNING'))).toBe(true);
		expect(errorSpy.mock.calls.some((call: unknown[]) => String(call[0]).includes('2 rows with data'))).toBe(true);
	});

	it('columna sin datos (0 filas, R4.2): dropea sin flag ni warning', async () => {
		const db = await makeAdapter(null);

		await ensureSchema(makeConfig(db));

		expect(db.dropped).toEqual([{ table: 'categories', column: 'legacyNote' }]);
		expect(errorSpy.mock.calls.some((call: unknown[]) => String(call[0]).includes('DATA LOSS WARNING'))).toBe(false);
	});
});

/** Adapter con la capacidad `columnTypeOf` (migrations R4.5): diff de tipos del push. */
class TypedPushDatabase extends PushDatabase {
	columnTypeOf(field: CollectionField): string {
		return (field as CollectionField & { localized?: boolean }).localized === true ? 'JSONB' : 'TEXT';
	}
}

function makeLocalizedConfig(db: TypedPushDatabase): FlexiCmsConfig {
	return {
		name: 'Push type-change test',
		localization: { locales: ['en', 'es'], defaultLocale: 'en' },
		collections: [{
			slug: 'categories',
			labels: { singular: 'Category', plural: 'Categories' },
			fields: [{ name: 'title', type: 'text', localized: true }],
		}],
		globals: [],
		db,
	};
}

async function makeLocalizedAdapter(rows: number): Promise<TypedPushDatabase> {
	const db = new TypedPushDatabase();
	await db.createTable('categories', []);
	for (let i = 0; i < rows; i++) await db.create('categories', { title: `row ${i}` });
	db.declaredColumnTypes.set('categories', new Map([['title', 'text']]));
	return db;
}

describe('migrations R4.5 — push detecta cambios de tipo (localized ↔ simple) como Payload', () => {
	it('title con datos pasa a localized: sin TTY ni flag retiene la columna TEXT y lo dice alto', async () => {
		const db = await makeLocalizedAdapter(2);

		await ensureSchema(makeLocalizedConfig(db));

		// La columna no se convierte: sin confirmación no hay pérdida en silencio.
		expect(db.dropped).toEqual([]);
		const messages: string[] = errorSpy.mock.calls.map((call: unknown[]) => String(call[0]));
		expect(messages.some((m) => m.includes('DATA LOSS WARNING'))).toBe(true);
		expect(messages.some((m) => m.includes('conversión simple → localized'))).toBe(true);
		expect(messages.some((m) => m.includes('2 rows with data'))).toBe(true);
		expect(messages.some((m) => m.includes('Cambios de tipo retenidos en "categories"'))).toBe(true);
		expect(messages.some((m) => m.includes('migrate:create'))).toBe(true);
	});

	it('title con datos pasa a localized con FLEXICMS_ACCEPT_DATA_LOSS: convierte tras el warning', async () => {
		const db = await makeLocalizedAdapter(2);
		process.env.FLEXICMS_ACCEPT_DATA_LOSS = 'true';

		await ensureSchema(makeLocalizedConfig(db));

		expect(db.dropped).toEqual([{ table: 'categories', column: 'title' }]);
		expect(errorSpy.mock.calls.some((call: unknown[]) => String(call[0]).includes('DATA LOSS WARNING'))).toBe(true);
		expect(infoSpy.mock.calls.some((call: unknown[]) => String(call[0]).includes('Cambios de tipo aplicados en "categories"'))).toBe(true);
	});

	it('title sin datos (0 filas, R4.2): convierte sin flag ni warning', async () => {
		const db = await makeLocalizedAdapter(0);

		await ensureSchema(makeLocalizedConfig(db));

		expect(db.dropped).toEqual([{ table: 'categories', column: 'title' }]);
		expect(errorSpy.mock.calls.some((call: unknown[]) => String(call[0]).includes('DATA LOSS WARNING'))).toBe(false);
	});

	it('sin cambio de tipo no hay candidatos ni avisos', async () => {
		const db = await makeLocalizedAdapter(1);

		// El campo no está localizado: el tipo esperado (TEXT) coincide con el vivo.
		await ensureSchema(makeConfig(db));

		expect(db.dropped).toEqual([]);
		expect(errorSpy.mock.calls.some((call: unknown[]) => String(call[0]).includes('DATA LOSS WARNING'))).toBe(false);
		expect(errorSpy.mock.calls.some((call: unknown[]) => String(call[0]).includes('Cambios de tipo'))).toBe(false);
	});
});

describe('migrations R4.5 — el push de esquema corre al guardar la config en dev (parity pushDevSchema)', () => {
	it('el watcher de config dispara ensureSchema con guard de dev y opt-out', () => {
		const integration = readFileSync('../packages/astro/src/index.ts', 'utf8');
		expect(integration.includes("import { ensureSchema } from '@flexicms/core/collections'")).toBe(true);
		expect(integration.includes('runtimeConfig.applyFlexicmsConfig(fresh)')).toBe(true);
		expect(integration.includes('await ensureSchema(fresh as FlexiCmsConfig)')).toBe(true);
		expect(integration.includes("process.env.NODE_ENV !== 'production' && process.env.FLEXICMS_DB_PUSH !== '0'")).toBe(true);
	});

	it('el CLI de migraciones queda expuesto como script flexicms', () => {
		const root = JSON.parse(readFileSync('../package.json', 'utf8')) as { scripts: Record<string, string> };
		expect(root.scripts.flexicms).toContain('tsx packages/cli/src/cli.ts');
		const template = JSON.parse(readFileSync('../templates/basic/package.json', 'utf8')) as { scripts: Record<string, string> };
		expect(template.scripts.flexicms).toBe('flexicms');
	});
});

describe('migrations F4 — anti-mix push/migraciones (R5.2)', () => {
	it('el push con cambios estructurales registra el marker (solo dev) y no avisa sin migraciones', async () => {
		const db = new PushDatabase();

		await ensureSchema(makeConfig(db));

		expect(await readSchemaPushMarker(db)).toMatch(/^\d{4}-\d{2}-\d{2}T/);
		expect(warnSpy.mock.calls.some((call: unknown[]) => String(call[0]).includes('R5.2'))).toBe(false);
	});

	it('el push con cambios sobre una DB con migraciones aplicadas avisa una vez', async () => {
		const db = new PushDatabase();
		await db.createTable(MIGRATIONS_TABLE, []);
		await db.create(MIGRATIONS_TABLE, { name: '2026_12_10_000000_seed', batch: 1 });

		await ensureSchema(makeConfig(db));
		await ensureSchema(makeConfig(db));

		const messages: string[] = warnSpy.mock.calls.map((call: unknown[]) => String(call[0]));
		expect(messages.filter((m) => m.includes('push y migrate no se usan de forma intercambiable'))).toHaveLength(1);
		expect(messages.some((m) => m.includes('spec migrations R5.2'))).toBe(true);
	});

	it('sin cambios estructurales no se registra el marker (segunda pasada sobre la misma config)', async () => {
		const db = new PushDatabase();
		await ensureSchema(makeConfig(db));
		const marker = await readSchemaPushMarker(db);
		expect(marker).not.toBeNull();

		// Segunda pasada: la tabla ya existe y nada cambia → el marker conserva
		// su fecha original (la señal es "hubo push con cambios", no "hubo boot").
		warnSpy.mockClear();
		const before = marker as string;
		await new Promise((resolve) => setTimeout(resolve, 5));
		await ensureSchema(makeConfig(db));

		expect(await readSchemaPushMarker(db)).toBe(before);
	});

	it('en producción no se registra el marker (el esquema se gestiona con migraciones, R5.1)', async () => {
		const previous = process.env.NODE_ENV;
		process.env.NODE_ENV = 'production';
		const db = new PushDatabase();
		try {
			await ensureSchema(makeConfig(db));
		} finally {
			process.env.NODE_ENV = previous;
		}

		expect(await readSchemaPushMarker(db)).toBeNull();
	});
});
