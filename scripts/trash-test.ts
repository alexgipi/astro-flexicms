import assert from 'node:assert/strict';
import type { Collection, FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { createFlexicms } from '@flexicms/core/local-api/instance';
import { setFlexicmsConfig } from '@flexicms/core/collections';
import { MemoryDatabase } from './lib/memory-db';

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
	label: 'Posts',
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
	label: 'Notes',
	fields: [{ name: 'title', type: 'text' }],
	access: { read: () => true },
};

const config: FlexiCmsConfig = {
	name: 'trash-test',
	db: new MemoryDatabase(),
	collections: [posts, notes],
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

// `deletedAt` ya no es escribible desde el body público: no se puede restaurar
// (ni trashear) por `update`, porque eso saltearía el access `delete` (S18).
await flexicms.delete({ collection: 'posts', id: String(second.id), overrideAccess: true });
await flexicms.update({ collection: 'posts', id: String(second.id), data: { deletedAt: null }, overrideAccess: true });
assert.deepEqual(await titles(), ['primero'], 'update con deletedAt:null no restaura el documento');
const secondRow = await config.db.get('posts', String(second.id));
assert.ok(secondRow?.deletedAt, 'la fila sigue en trash tras un update con deletedAt');

// El resto de los campos se sigue actualizando normalmente.
await flexicms.update({ collection: 'posts', id: String(second.id), data: { title: 'segundo editado' }, overrideAccess: true });
assert.equal((await config.db.get('posts', String(second.id)))?.title, 'segundo editado');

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

console.log('Trash core checks passed');
