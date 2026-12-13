import { describe, expect, it, vi } from 'vitest';
import { ensureSchema } from '@flexicms/core/collections';
import { MemoryDatabase } from '../../__helpers/memory-db';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';

/**
 * spec `specs/database/mongodb-adapter/` F2/R2.2 — `ensureSchema` registra los
 * nombres canónicos de las entidades en el adapter (`registerDirectAccessNames`,
 * opcional) para que el acceso directo (`flexicms.db.collections`/`.globals`/
 * `.versions`) resuelva exactamente los mismos nombres que usa el core:
 * collections/globals por slug y versions con el nombre completo del store
 * (sufijo por scope). El adapter sin el método opcional no se ve afectado.
 */

type RegisteredNames = {
	collections?: string[];
	globals?: string[];
	versions?: Array<{ slug: string; name: string }>;
};

class RegisteringDatabase extends MemoryDatabase {
	registered: RegisteredNames[] = [];

	registerDirectAccessNames(names: RegisteredNames): void {
		this.registered.push(names);
	}
}

function makeConfig(db: MemoryDatabase): FlexiCmsConfig {
	return {
		name: 'direct-access-registration',
		collections: [
			{
				slug: 'posts',
				labels: { singular: 'Post', plural: 'Posts' },
				fields: [{ name: 'title', type: 'text' }],
				versions: true,
			},
			{
				slug: 'pages',
				labels: { singular: 'Page', plural: 'Pages' },
				fields: [{ name: 'title', type: 'text' }],
			},
		],
		globals: [
			{
				slug: 'site_settings',
				label: 'Settings',
				fields: [{ name: 'company_name', type: 'text' }],
				versions: true,
			},
		],
		db,
	};
}

describe('mongodb-adapter R2.2 — registro de nombres en ensureSchema', () => {
	it('registra collections/globals por slug, la tabla interna flexicms_jobs y versions con el nombre completo del store', async () => {
		const db = new RegisteringDatabase();
		await ensureSchema(makeConfig(db));
		expect(db.registered.length).toBe(1);
		// jobs/spec R1 (DoD 1): la tabla interna de jobs también se registra
		// (`flexicms.db.collections.flexicms_jobs` en Mongo).
		// admin/locked-documents R2.2: la tabla interna de locks también se registra.
		expect(db.registered[0]?.collections).toEqual(['posts', 'pages', 'flexicms_jobs', 'flexicms_locks']);
		expect(db.registered[0]?.globals).toEqual(['site_settings']);
		expect(db.registered[0]?.versions).toEqual([
			{ slug: 'posts', name: '_posts_versions' },
			{ slug: 'site_settings', name: '_global_site_settings_versions' },
		]);
	});

	it('entities sin versions no registran store de versions', async () => {
		const db = new RegisteringDatabase();
		await ensureSchema(makeConfig(db));
		// 'pages' (colección) y ninguna más: solo los que declaran `versions`.
		expect(db.registered[0]?.versions?.map((v) => v.slug)).toEqual(['posts', 'site_settings']);
	});

	it('el adapter sin registerDirectAccessNames (opcional) inicializa igual', async () => {
		const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
		try {
			const config: FlexiCmsConfig = {
				...makeConfig(new MemoryDatabase()),
			};
			// MemoryDatabase sin el método: acceso directo ausente, sin fallo.
			delete (config.db as unknown as Record<string, unknown>).registerDirectAccessNames;
			await expect(ensureSchema(config)).resolves.toBeUndefined();
		} finally {
			infoSpy.mockRestore();
		}
	});
});
