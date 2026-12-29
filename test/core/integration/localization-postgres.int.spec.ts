import { it } from 'vitest';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { postgresAdapter } from '@flexicms/db/postgres';
import { postgresColumnType } from '@flexicms/db/postgres';
import type { CollectionField } from '@flexicms/core/flexi/types';

const DATABASE_URL = process.env.DATABASE_URL;

/**
 * localization/spec F2 (R5.3): los campos `localized` usan columnas JSONB en
 * PostgreSQL y el round-trip del adapter preserva el objeto por locale,
 * incluidos arrays vacíos dentro de contenedores localizados.
 */

it.skipIf(!DATABASE_URL)('localization postgres: localized mapea a JSONB y round-trips por locale', async () => {
	const databaseURL = process.env.DATABASE_URL;
	if (!databaseURL) throw new Error('DATABASE_URL is required for the localization postgres integration test.');
	const adapter = postgresAdapter({
		pool: { connectionString: databaseURL },
		versionsSuffix: '_versions',
	});
	const rawPool = new Pool({ connectionString: databaseURL });
	const slug = `l10n_${randomUUID().replaceAll('-', '').slice(0, 12)}`;

	try {
		const fields: CollectionField[] = [
			{ name: 'title', type: 'text', localized: true },
			{ name: 'views', type: 'number', localized: true },
			{ name: 'plain', type: 'text' },
			{ name: 'tags', type: 'array', fields: [{ name: 'label', type: 'text', localized: true }] },
			{ name: 'sections', type: 'blocks', localized: true, blocks: [{ slug: 'copy', fields: [{ name: 'content', type: 'text' }] }] },
		];
		await adapter.createTable(slug, fields);

		const columns = await rawPool.query<{ column_name: string; data_type: string }>(
			'SELECT column_name, data_type FROM information_schema.columns WHERE table_name = $1',
			[slug],
		);
		const byColumn = new Map(columns.rows.map((row) => [row.column_name, row.data_type]));
		assert.equal(byColumn.get('title'), 'jsonb', 'localized text persiste como JSONB');
		assert.equal(byColumn.get('views'), 'jsonb', 'localized number persiste como JSONB');
		assert.equal(byColumn.get('plain'), 'text', 'los campos no localizados conservan su tipo');
		assert.equal(byColumn.get('sections'), 'jsonb');
		assert.equal(postgresColumnType({ name: 'title', type: 'text', localized: true }), 'JSONB');

		// ensureColumns sobre una tabla existente también crea la columna JSONB.
		await adapter.ensureColumns(slug, [{ name: 'extra', type: 'text', localized: true } as CollectionField]);
		const extra = await rawPool.query<{ data_type: string }>(
			'SELECT data_type FROM information_schema.columns WHERE table_name = $1 AND column_name = $2',
			[slug, 'extra'],
		);
		assert.equal(extra.rows[0]?.data_type, 'jsonb', 'ensureColumns respeta localized → JSONB');

		const id = randomUUID();
		const created = await adapter.create(slug, {
			id,
			title: { en: 'Hello', es: 'Hola' },
			views: { en: 3 },
			plain: 'sin locale',
			tags: [{ label: { en: 'tag', es: 'etiqueta' } }],
			sections: { en: [{ blockType: 'copy', content: 'content' }], es: [] },
		});
		assert.deepEqual(created.title, { en: 'Hello', es: 'Hola' });
		assert.deepEqual(created.sections, { en: [{ blockType: 'copy', content: 'content' }], es: [] }, 'los arrays vacíos por locale persisten como []');
		assert.deepEqual(created.tags, [{ label: { en: 'tag', es: 'etiqueta' } }]);

		const got = await adapter.get(slug, id);
		assert.deepEqual(got?.title, { en: 'Hello', es: 'Hola' }, 'get devuelve el mapa por locale');
		assert.deepEqual((got?.sections as any)?.es, [], 'el array vacío del locale es se lee como []');

		const updated = await adapter.update(slug, id, { title: { en: 'Hello', es: 'Hola editado' }, views: { en: 4, es: 1 } });
		assert.deepEqual(updated?.title, { en: 'Hello', es: 'Hola editado' }, 'update reemplaza el mapa completo');
		assert.deepEqual(updated?.views, { en: 4, es: 1 });

		const listed = await adapter.list(slug, { where: { id: { equals: id } } });
		assert.deepEqual(listed[0]?.title, { en: 'Hello', es: 'Hola editado' });
	} finally {
		await adapter.dropTable?.(slug);
		await (adapter as any).pool?.end?.().catch(() => {});
		await rawPool.end();
	}
});
