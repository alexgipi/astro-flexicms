import assert from 'node:assert/strict';
import { it } from 'vitest';
import type { Collection, FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { createFlexicms } from '@flexicms/core/local-api/instance';
import { setFlexicmsConfig } from '@flexicms/core/collections';
import { MemoryDatabase } from '../../__helpers/memory-db';

/**
 * Regresión: con Drafts, `find` sustituye la fila base por el snapshot de
 * versión. `deletedAt` es estado de ciclo de vida (no versionable), así que el
 * snapshot puede ser anterior al trash/restore. Si se filtra por el snapshot,
 * un documento trasheado sigue visible en el listado del Admin y al abrirlo
 * `[id].astro` redirige con `?notFound=` porque lee la fila real.
 */
it('trash + drafts: find respeta el deletedAt de la fila base, no del snapshot', async () => {
	const articles: Collection = {
		slug: 'articles',
		labels: { singular: 'Article', plural: 'Articles' },
		trash: true,
		versions: { drafts: true },
		fields: [{ name: 'title', type: 'text' }],
		access: { read: () => true },
	};
	const config: FlexiCmsConfig = {
		name: 'trash-drafts-find',
		db: new MemoryDatabase(),
		collections: [articles],
	};
	setFlexicmsConfig(config);
	const flexicms = createFlexicms(config);

	const doc = await flexicms.create({ collection: 'articles', data: { title: 'uno' }, overrideAccess: true });
	const id = String(doc.id);
	const titles = async (args: Record<string, unknown> = {}) => {
		const result = await flexicms.find({ collection: 'articles', draft: true, ...args });
		assert.ok('docs' in result);
		return result.docs.map((d) => String(d.title));
	};

	assert.deepEqual(await titles(), ['uno'], 'el documento vivo se ve con draft:true');

	// Snapshot de versión con deletedAt:null (anterior al trash) + fila base trasheada.
	await flexicms.delete({ collection: 'articles', id, overrideAccess: true });
	assert.ok((await config.db.get('articles', id))?.deletedAt, 'la fila base está en papelera');
	assert.deepEqual(await titles(), [], 'find(draft:true) no devuelve el documento trasheado');

	const trashed = await titles({ trash: true });
	assert.deepEqual(trashed, ['uno'], 'find(draft:true, trash:true) sí lo devuelve');
	const trashedByID = await flexicms.findByID({ collection: 'articles', id, draft: true, trash: true, overrideAccess: true });
	assert.ok(trashedByID?.deletedAt, 'findByID(draft:true, trash:true) conserva deletedAt de la fila base');

	// Tras restore, vuelve a ser visible aunque el snapshot siga siendo antiguo.
	await flexicms.restore({ collection: 'articles', id, overrideAccess: true });
	assert.deepEqual(await titles(), ['uno'], 'find(draft:true) lo ve de nuevo tras restore');
});
