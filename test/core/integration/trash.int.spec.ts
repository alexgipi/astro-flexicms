import assert from 'node:assert/strict';
import { it } from 'vitest';
import type { Collection, FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { createFlexicms } from '@flexicms/core/local-api/instance';
import { setFlexicmsConfig } from '@flexicms/core/collections';
import { MemoryDatabase } from '../../__helpers/memory-db';

it('trash: soft delete, restore, purge y versiones', async () => {

/**
 * Trash (soft delete) — contrato de `docs/trash/overview.mdx`.
 *
 * Cubre el núcleo: soft delete por defecto, filtro por defecto, borrado
 * definitivo, access `delete` con `data.deletedAt` / `data` undefined, y
 * `restore` como operación de la Local API (hooks + validación, `deletedAt`
 * fuera del body público).
 */

const accessCalls: { data: unknown; doc: Record<string, unknown> | null | undefined; id: string | number | undefined }[] = [];
const hookCalls: { phase: string; data?: unknown; originalDoc?: unknown }[] = [];

const posts: Collection = {
	slug: 'posts',
	labels: { singular: 'Post', plural: 'Posts' },
	trash: true,
	fields: [{ name: 'title', type: 'text' }],
	access: {
		read: () => true,
		delete: ({ req, data, doc, id }) => {
			accessCalls.push({ data, doc: doc ?? null, id });
			if ((req as { user?: { roles?: string[] } | null }).user?.roles?.includes('admin')) return true;
			// Patrón de la doc: trashear (data.deletedAt) está permitido, el borrado
			// definitivo (data undefined) queda solo para admins.
			return Boolean((data as { deletedAt?: unknown } | undefined)?.deletedAt);
		},
	},
	hooks: {
		beforeChange: [(args) => { hookCalls.push({ phase: 'beforeChange', data: args.data, originalDoc: args.originalDoc }); }],
		afterChange: [(args) => { hookCalls.push({ phase: 'afterChange', data: args.data }); }],
	},
};

const notes: Collection = {
	slug: 'notes',
	labels: { singular: 'Note', plural: 'Notes' },
	fields: [{ name: 'title', type: 'text' }],
	access: { read: () => true },
};

// Colección con Versions + trash: para el contrato de S15/S20.
const articles: Collection = {
	slug: 'articles',
	labels: { singular: 'Article', plural: 'Articles' },
	trash: true,
	versions: { drafts: true },
	fields: [{ name: 'title', type: 'text' }],
	access: { read: () => true },
};

const config: FlexiCmsConfig = {
	name: 'trash-test',
	db: new MemoryDatabase(),
	collections: [posts, notes, articles],
};
setFlexicmsConfig(config);
const flexicms = createFlexicms(config);

const editor = { id: 'u-editor', roles: ['editor'] };
const admin = { id: 'u-admin', roles: ['admin'] };

const createPost = (title: string) => flexicms.create({ collection: 'posts', data: { title }, overrideAccess: true });
const titles = async (args: Parameters<typeof flexicms.find>[0] = { collection: 'posts' }) => {
	const result = await flexicms.find(args);
	assert.ok('docs' in result);
	return result.docs.map((doc) => String(doc.title)).sort();
};

// --- Soft delete por defecto -------------------------------------------------
const first = await createPost('primero');
const second = await createPost('segundo');

const trashed = await flexicms.delete({ collection: 'posts', id: String(first.id), overrideAccess: true });
assert.ok(!('docs' in trashed), 'el borrado por id devuelve un documento');
assert.ok(trashed.deletedAt, 'el borrado por defecto setea deletedAt (soft delete)');
assert.deepEqual(await titles(), ['segundo'], 'el listado por defecto oculta los documentos en trash');
assert.deepEqual(await titles({ collection: 'posts', trash: true }), ['primero', 'segundo'], 'trash:true incluye los soft-deleted');
assert.deepEqual(
	await titles({ collection: 'posts', trash: true, where: { deletedAt: { exists: true } } }),
	['primero'],
	'trash:true + where deletedAt exists devuelve solo los trashed',
);
assert.deepEqual(
	await titles({ collection: 'posts', trash: false }),
	['segundo'],
	'trash:false devuelve solo los no trashed',
);
// `count` y `findDistinct` siguen la misma visibilidad por defecto que `find`.
assert.equal(
	(await flexicms.count({ collection: 'posts', overrideAccess: true })).totalDocs,
	1,
	'count por defecto excluye los documentos en papelera',
);
assert.equal(
	(await flexicms.count({ collection: 'posts', trash: true, overrideAccess: true })).totalDocs,
	2,
	'count con trash:true incluye los documentos en papelera',
);
assert.equal(
	(
		await flexicms.count({
			collection: 'posts',
			trash: true,
			where: { deletedAt: { exists: true } },
			overrideAccess: true,
		})
	).totalDocs,
	1,
	'count trash:true + where deletedAt exists cuenta solo los trashed',
);
assert.deepEqual(
	(await flexicms.findDistinct({ collection: 'posts', field: 'title', overrideAccess: true })).values,
	['segundo'],
	'findDistinct por defecto excluye los valores de documentos en papelera',
);
assert.deepEqual(
	(await flexicms.findDistinct({ collection: 'posts', field: 'title', trash: true, overrideAccess: true })).values,
	['primero', 'segundo'],
	'findDistinct con trash:true incluye los valores de documentos en papelera',
);

// --- Restore como operación de la Local API ----------------------------------
hookCalls.length = 0;
const restored = await flexicms.restore({ collection: 'posts', id: String(first.id), overrideAccess: true });
assert.equal(restored.deletedAt, null, 'restore limpia deletedAt');
assert.deepEqual(await titles(), ['primero', 'segundo'], 'el documento restaurado vuelve al listado por defecto');
assert.deepEqual(hookCalls.map((call) => call.phase), ['beforeChange', 'afterChange'], 'restore corre los hooks de update');
assert.equal(
	(hookCalls[0]?.data as Record<string, unknown> | undefined)?.deletedAt,
	null,
	'los hooks ven el deletedAt limpio',
);
assert.equal(
	(hookCalls[0]?.originalDoc as Record<string, unknown> | undefined)?.deletedAt != null,
	true,
	'los hooks ven el deletedAt original como originalDoc',
);

// `deletedAt` ya no es escribible desde el body público, y un documento en
// papelera no es editable por la API sin `trash: true` (S15/S18).
await flexicms.delete({ collection: 'posts', id: String(second.id), overrideAccess: true });
await assert.rejects(
	() => flexicms.update({ collection: 'posts', id: String(second.id), data: { deletedAt: null }, overrideAccess: true }),
	/not found|no encontrado/i,
	'update sobre un documento en papelera es 404',
);
assert.deepEqual(await titles(), ['primero'], 'update con deletedAt:null no restaura el documento');
const secondRow = await config.db.get('posts', String(second.id));
assert.ok(secondRow?.deletedAt, 'la fila sigue en trash tras un update con deletedAt');

// El resto de los campos se sigue actualizando cuando se pide el trashed explícito.
await flexicms.update({
	collection: 'posts',
	id: String(second.id),
	data: { title: 'segundo editado' },
	trash: true,
	overrideAccess: true,
});
assert.equal((await config.db.get('posts', String(second.id)))?.title, 'segundo editado');
assert.ok((await config.db.get('posts', String(second.id)))?.deletedAt, 'editar un trashed no lo restaura');

await flexicms.restore({ collection: 'posts', id: String(second.id), overrideAccess: true });

// --- Access control: delete con data.deletedAt / data undefined --------------
accessCalls.length = 0;
const third = await createPost('tercero');
await flexicms.delete({
	collection: 'posts',
	id: String(third.id),
	overrideAccess: false,
	user: editor,
});
const trashCall = accessCalls.at(-1);
assert.ok(trashCall, 'el access delete corre al trashear');
assert.ok(
	(trashCall.data as { deletedAt?: unknown } | undefined)?.deletedAt,
	'el access delete recibe data.deletedAt al trashear (S17)',
);
assert.equal(trashCall.doc?.id, third.id, 'el access delete recibe el documento objetivo');
assert.equal(
	(await config.db.get('posts', String(third.id)))?.deletedAt != null,
	true,
	'un editor con permiso de trash mueve el documento a la papelera',
);

// Restore: se rige por el mismo access `delete` con data.deletedAt.
accessCalls.length = 0;
const editorRestored = await flexicms.restore({
	collection: 'posts',
	id: String(third.id),
	overrideAccess: false,
	user: editor,
});
assert.equal(editorRestored.deletedAt, null, 'un editor con permiso de trash puede restaurar');
assert.ok(
	(accessCalls.at(-1)?.data as { deletedAt?: unknown } | undefined)?.deletedAt,
	'restore pasa data.deletedAt al access delete',
);

// Borrado definitivo: data undefined y sin acceso para el editor.
await flexicms.delete({ collection: 'posts', id: String(third.id), overrideAccess: true });
accessCalls.length = 0;
await assert.rejects(
	() => flexicms.delete({
		collection: 'posts',
		id: String(third.id),
		trash: false,
		overrideAccess: false,
		user: editor,
	}),
	/not allowed|Forbidden/i,
	'el editor no puede borrar definitivamente',
);
assert.equal(accessCalls.at(-1)?.data, undefined, 'el access delete recibe data undefined al borrar definitivamente (S17)');
assert.ok(await config.db.get('posts', String(third.id)), 'un borrado definitivo rechazado no toca la fila');

// El admin sí puede borrar definitivamente.
const adminDeleted = await flexicms.delete({
	collection: 'posts',
	id: String(third.id),
	trash: false,
	overrideAccess: false,
	user: admin,
});
if ('docs' in adminDeleted) throw new Error('el borrado por id debe devolver un documento');
assert.equal(adminDeleted.id, third.id);
assert.equal(await config.db.get('posts', String(third.id)), null, 'el admin borra definitivamente');
assert.deepEqual(await titles(), ['primero', 'segundo editado'], 'el borrado definitivo desaparece del listado');

// --- Errores de restore ------------------------------------------------------
await assert.rejects(
	() => flexicms.restore({ collection: 'posts', id: String(first.id), overrideAccess: true }),
	/Document is not in trash/,
	'restore de un documento vivo es un 400 explícito',
);
await assert.rejects(
	() => flexicms.restore({ collection: 'notes', id: String(first.id), overrideAccess: true }),
	/Trash is not enabled/,
	'restore en una colección sin trash es un 400 explícito',
);
await assert.rejects(
	() => flexicms.restore({ collection: 'posts', id: 'no-existe', overrideAccess: true }),
	/not found|no encontrado/i,
	'restore de un id inexistente es 404',
);

// --- Colecciones sin trash siguen borrando de verdad -------------------------
const note = await flexicms.create({ collection: 'notes', data: { title: 'nota' }, overrideAccess: true });
await flexicms.delete({ collection: 'notes', id: String(note.id), overrideAccess: true });
assert.equal(await config.db.get('notes', String(note.id)), null, 'sin trash:true el borrado es definitivo');

// --- S15: findByID / update no alcanzan documentos en papelera ----------------
const article = await flexicms.create({ collection: 'articles', data: { title: 'articulo' }, overrideAccess: true });
assert.equal((await flexicms.findByID({ collection: 'articles', id: String(article.id), overrideAccess: true }))?.id, article.id);
await flexicms.delete({ collection: 'articles', id: String(article.id), overrideAccess: true });
await assert.rejects(
	() => flexicms.findByID({ collection: 'articles', id: String(article.id), overrideAccess: true }),
	/not found|no encontrado/i,
	'findByID de un documento en papelera es 404',
);
assert.equal(
	(await flexicms.findByID({ collection: 'articles', id: String(article.id), trash: true, overrideAccess: true }))?.id,
	article.id,
	'findByID con trash:true devuelve el documento en papelera',
);
await assert.rejects(
	() => flexicms.update({ collection: 'articles', id: String(article.id), data: { title: 'x' }, overrideAccess: true }),
	/not found|no encontrado/i,
	'update de un documento en papelera es 404',
);
await flexicms.update({ collection: 'articles', id: String(article.id), data: { title: 'editado en trash' }, trash: true, overrideAccess: true });
assert.equal((await config.db.get('articles', String(article.id)))?.title, 'editado en trash', 'update con trash:true sí edita un trashed');

// updateMany no alcanza documentos en papelera por defecto.
const liveArticle = await flexicms.create({ collection: 'articles', data: { title: 'vivo' }, overrideAccess: true });
const bulk = await flexicms.update({ collection: 'articles', where: {}, data: { title: 'masivo' }, overrideAccess: true });
assert.ok('docs' in bulk, 'update por where devuelve docs/errors');
const bulkDocs = ((bulk as { docs?: unknown[] }).docs ?? []);
assert.equal(bulkDocs.length, 1, 'el update masivo solo toca documentos vivos');
assert.equal((await config.db.get('articles', String(article.id)))?.title, 'editado en trash');
assert.equal((await config.db.get('articles', String(liveArticle.id)))?.title, 'masivo');

// --- S20: versiones de un documento en papelera -------------------------------
const visibleHistory = await flexicms.findVersions({ collection: 'articles', trash: true, where: { parent: { equals: String(article.id) } }, overrideAccess: true });
assert.ok(visibleHistory.totalDocs > 0, 'findVersions con trash:true ve el historial de un trashed');
const hiddenHistory = await flexicms.findVersions({ collection: 'articles', where: { parent: { equals: String(article.id) } }, overrideAccess: true });
assert.equal(hiddenHistory.totalDocs, 0, 'findVersions sin trash omite las versiones de un trashed');

const versionId = String(visibleHistory.docs[0]?.id ?? '');
assert.ok(versionId, 'hay una versión para probar');
await assert.rejects(
	() => flexicms.findVersionByID({ collection: 'articles', id: versionId, overrideAccess: true }),
	/not found|no encontrado/i,
	'findVersionByID sin trash no devuelve la versión de un trashed',
);
assert.ok(
	await flexicms.findVersionByID({ collection: 'articles', id: versionId, trash: true, overrideAccess: true }),
	'findVersionByID con trash:true sí la devuelve',
);
await assert.rejects(
	() => flexicms.restoreVersion({ collection: 'articles', id: versionId, overrideAccess: true }),
	/papelera/i,
	'restaurar una versión de un documento en papelera falla explícito (S20)',
);

await flexicms.restore({ collection: 'articles', id: String(article.id), overrideAccess: true });
const restoredVersion = await flexicms.restoreVersion({ collection: 'articles', id: versionId, overrideAccess: true });
assert.ok(!('docs' in restoredVersion), 'restoreVersion devuelve un documento');
assert.equal(restoredVersion.id, article.id, 'restaurar la versión escribe sobre el documento padre');
assert.equal((await flexicms.findByID({ collection: 'articles', id: String(article.id), overrideAccess: true }))?.id, article.id);
});
