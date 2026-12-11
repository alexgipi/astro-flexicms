/**
 * spec `specs/database/mongodb-adapter/` F4/R3.4 — threading del locale: con
 * `localization` en la config, el locale activo de la operación viaja en
 * `ListOptions.locale` hasta el adapter (que lo usa como locale de collation);
 * sin `localization` no se threadea nada.
 */
import { describe, expect, it, vi } from 'vitest';
import { createFlexicms } from '@flexicms/core/local-api';
import type { FlexiCmsConfig } from '@flexicms/core/flexi';
import { MemoryDatabase } from '../../__helpers/memory-db';

function makeConfig(db: MemoryDatabase, localization?: FlexiCmsConfig['localization']): FlexiCmsConfig {
	return {
		name: 'collation-threading-test',
		db,
		localization,
		collections: [
			{
				slug: 'posts',
				fields: [{ name: 'title', type: 'text' }],
			},
		],
	} as unknown as FlexiCmsConfig;
}

describe('mongodb-adapter R3.4 — threading del locale hacia el adapter', () => {
	it('con localization, find pasa el locale activo en ListOptions.locale', async () => {
		const db = new MemoryDatabase();
		const flexicms = createFlexicms(makeConfig(db, {
			locales: ['en', 'es'],
			defaultLocale: 'es',
		}));
		await flexicms.create({ collection: 'posts', data: { title: 'x' } });
		const list = vi.spyOn(db, 'list');
		await flexicms.find({ collection: 'posts', locale: 'es' });
		expect(list).toHaveBeenCalled();
		expect((list.mock.calls[0] as unknown[])[1]).toMatchObject({ locale: 'es' });
	});

	it('el locale pedido (no el default) es el que viaja', async () => {
		const db = new MemoryDatabase();
		const flexicms = createFlexicms(makeConfig(db, {
			locales: ['en', 'es'],
			defaultLocale: 'en',
		}));
		await flexicms.create({ collection: 'posts', data: { title: 'x' } });
		const list = vi.spyOn(db, 'list');
		await flexicms.find({ collection: 'posts', locale: 'es' });
		expect((list.mock.calls[0] as unknown[])[1]).toMatchObject({ locale: 'es' });
	});

	it('sin localization no se threadea ningún locale', async () => {
		const db = new MemoryDatabase();
		const flexicms = createFlexicms(makeConfig(db));
		await flexicms.create({ collection: 'posts', data: { title: 'x' } });
		const list = vi.spyOn(db, 'list');
		await flexicms.find({ collection: 'posts' });
		const options = (list.mock.calls[0] as unknown[])[1] as Record<string, unknown> | undefined;
		expect(options?.locale).toBeUndefined();
	});
});
