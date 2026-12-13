import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFlexicms } from '@flexicms/core/local-api';
import type { FlexiCms } from '@flexicms/core/local-api';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { postgresAdapter } from '@flexicms/db/postgres';

/**
 * Regresión live: migración de un global legacy (`id = slug`, sin `globalType`)
 * a la identidad de Payload (`id` uuid + `globalType`). Verifica que se
 * conservan los valores de campos, que los defaults se aplican a campos sin
 * valor y que `findGlobal` localiza el singleton por `globalType` (spec L29).
 * Solo con `TEST_LIVE=1` + `DATABASE_URL`.
 */
const LIVE = Boolean(process.env.TEST_LIVE);
const slug = `test_global_${randomUUID().replace(/-/g, '').slice(0, 10)}`;
const connectionString = process.env.DATABASE_URL ?? 'postgres://postgres:Postgres@127.0.0.1:5432/flexicms';

describe.skipIf(!LIVE)('globals sobre Postgres: legacy → id + globalType (live)', () => {
	const db = postgresAdapter({ pool: { connectionString }, idType: 'uuid' });
	let flexicms: FlexiCms;

	beforeAll(async () => {
		// Tabla legacy: id de texto con el slug como valor, sin `globalType`.
		await db.createTable(slug, [
			{ name: 'id', type: 'text', required: true },
			{ name: 'title', type: 'text' },
			{ name: 'tagline', type: 'text' },
		]);
		await db.create(slug, { id: slug, title: 'Legacy title' });
		const config: FlexiCmsConfig = {
			name: 'globals-uuid-test',
			db,
			collections: [],
			globals: [{
				slug,
				label: slug,
				fields: [
					{ name: 'title', type: 'text' },
					{ name: 'tagline', type: 'text', defaultValue: 'Default tagline' },
				],
			}],
		};
		flexicms = createFlexicms(config);
	});

	afterAll(async () => {
		await db.dropTable!(slug);
	});

	it('conserva los datos, regenera el id y expone globalType', async () => {
		// `createFlexicms` ejecuta `ensureSchema` de forma perezosa, en la
		// primera operación (aquí, `findGlobal`).
		const doc = await flexicms.findGlobal({ slug, depth: 0, overrideAccess: true });
		expect(doc.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
		expect(doc.globalType).toBe(slug);
		expect(doc.title).toBe('Legacy title');
		expect(doc.tagline).toBe('Default tagline');

		const idColumn = (await db.listColumns!(slug)).find((column) => column.column === 'id');
		expect(idColumn?.type).toBe('UUID');
		const stored = await db.get(slug, doc.id as string);
		expect(stored?.globalType).toBe(slug);
	});
});
