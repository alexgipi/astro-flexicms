import { it } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compile } from 'svelte/compiler';
import {
  documentNotFoundMessage,
  isTrashed,
  trashedDocListURL,
} from '@flexicms/core/admin/trash';

// Un documento está en papelera solo cuando `deletedAt` tiene valor real: el
// resto de los casos debe seguir abriendo el formulario de edición normal.
assert.equal(isTrashed(null), false, 'sin documento no hay papelera');
assert.equal(isTrashed(undefined), false, 'sin documento no hay papelera');
assert.equal(
  isTrashed({ id: '1' }),
  false,
  'un documento vivo (sin deletedAt) se edita normalmente',
);
assert.equal(isTrashed({ deletedAt: null }), false, 'deletedAt null es documento vivo');
assert.equal(
  isTrashed({ deletedAt: undefined }),
  false,
  'deletedAt sin definir es documento vivo',
);
assert.equal(isTrashed({ deletedAt: '' }), false, 'deletedAt vacío es documento vivo');
assert.equal(
  isTrashed({ deletedAt: '   ' }),
  false,
  'deletedAt con solo espacios es documento vivo',
);
assert.equal(
  isTrashed({ deletedAt: '2024-05-01T10:00:00.000Z' }),
  true,
  'deletedAt con fecha es documento en papelera',
);

// El redirect lleva el ID al listado con el query param que Payload usa.
assert.equal(
  trashedDocListURL('products', '3c935725-859b-46e6-9d76-9656fe6bc69b'),
  '/admin/c/products?notFound=3c935725-859b-46e6-9d76-9656fe6bc69b',
  'el redirect apunta al listado de la colección con notFound=<id>',
);
assert.equal(
  trashedDocListURL('blog posts', 'a/b'),
  '/admin/c/blog%20posts?notFound=a%2Fb',
  'slug e ID se escapan como segmentos de URL',
);

// El aviso rojo del listado nombra el ID solicitado.
assert.equal(
  documentNotFoundMessage('15'),
  'El documento con ID 15 no se pudo encontrar. Puede haber sido eliminado o nunca haber existido, o puede que no tengas acceso a él.',
  'el aviso nombra el ID solicitado',
);
assert.ok(
  documentNotFoundMessage('3c935725-859b-46e6-9d76-9656fe6bc69b').includes(
    '3c935725-859b-46e6-9d76-9656fe6bc69b',
  ),
  'el aviso incluye el ID completo',
);

// Cableado del Admin: el form normal corta antes de construir el formulario y
// el listado muestra el aviso leído del query param.
const editPage = readFileSync(
  '../packages/astro/src/pages/admin/c/[collection]/[id].astro',
  'utf8',
);
const redirectIndex = editPage.indexOf(
  'return Astro.redirect(trashedDocListURL(coll.slug, String(id)), 302);',
);
assert.ok(
  editPage.includes("import { isTrashed, trashedDocListURL } from \"@flexicms/core/admin/trash\";"),
  'el edit form importa el guard de papelera',
);
assert.ok(
  editPage.includes('if (isTrashed(doc)) {'),
  'el edit form comprueba deletedAt del documento persistido',
);
assert.ok(redirectIndex > -1, 'el edit form redirige al listado cuando el documento está en papelera');
assert.ok(
  redirectIndex < editPage.indexOf('meta = await buildFormMeta('),
  'el redirect ocurre antes de construir el formulario de edición',
);
assert.ok(
  redirectIndex > editPage.indexOf('doc = await getDb().get(coll.slug, String(id));'),
  'el redirect usa el documento persistido, no el overlay de draft',
);

const listPage = readFileSync(
  '../packages/astro/src/pages/admin/c/[collection].astro',
  'utf8',
);
assert.ok(
  listPage.includes('Astro.url.searchParams.get("notFound") ?? ""'),
  'el listado lee el query param notFound',
);
assert.ok(
  listPage.includes('initialNotFound={initialNotFound}'),
  'el listado entrega el ID del aviso a CollectionView',
);

const collectionView = readFileSync(
  '../packages/astro/src/components/admin/CollectionView.svelte',
  'utf8',
);
compile(collectionView, { filename: 'CollectionView.svelte', generate: 'server' });
assert.ok(
  collectionView.includes("import { documentNotFoundMessage } from '@flexicms/core/admin/trash';"),
  'CollectionView compone el aviso con el helper compartido',
);
assert.ok(
  collectionView.includes('{#if notFoundId !== \'\'}'),
  'el aviso solo se renderiza cuando hay un notFound en la URL',
);
assert.ok(
  collectionView.includes('<div class="admin-collection-alert" role="alert">'),
  'el aviso es un role=alert encima de la tabla',
);
assert.ok(
  collectionView.includes('{documentNotFoundMessage(notFoundId)}'),
  'el aviso muestra el mensaje con el ID solicitado',
);
assert.ok(
  collectionView.indexOf('admin-collection-alert')
    < collectionView.indexOf('<div class="admin-collection-table-wrap">'),
  'el aviso se renderiza antes de la tabla',
);
assert.ok(
  collectionView.includes("url.searchParams.delete('notFound');"),
  'cerrar el aviso limpia el query param',
);

console.log('Trash Admin guard and notFound alert checks passed');

// ---------------------------------------------------------------------------
// Permisos granulares: trashear vs borrar definitivamente (S19).
// El access `delete` recibe `data.deletedAt` al trashear y `data` undefined al
// borrar para siempre, así que cada pantalla resuelve los dos permisos.
// ---------------------------------------------------------------------------
const docForm = readFileSync(
  '../packages/astro/src/components/admin/DocForm.svelte',
  'utf8',
);
compile(docForm, { filename: 'DocForm.svelte', generate: 'server' });
assert.ok(
  collectionView.includes('const canDelete = $derived(canTrash || canDeletePermanently);'),
  'el listado muestra el borrado si puede trashear o borrar definitivamente',
);
assert.ok(
  collectionView.includes('checkboxLabel={trashEnabled && !trashView && canTrash && canDeletePermanently'),
  'el checkbox "Skip trash" exige permiso de borrado definitivo',
);
assert.ok(
  collectionView.includes('const permanentDelete = $derived(trashView || skipTrash || !canTrash);'),
  'sin permiso de trash (o en la vista trash) el borrado es definitivo',
);
assert.ok(
  docForm.includes('const permanentDelete = $derived(trashed || skipTrash || !canTrash);'),
  'el form decide soft vs permanente con el mismo criterio',
);
assert.ok(
  docForm.includes('{#if canDelete || canTrash}'),
  'el form muestra Eliminar si puede trashear aunque no borrar definitivamente',
);
assert.ok(
  docForm.includes('checkboxLabel={!trashed && trashEnabled && canTrash && canDelete'),
  'el form oculta el checkbox sin permiso de borrado definitivo',
);

assert.ok(
  listPage.includes('canTrash={canTrash}') &&
    listPage.includes('canDeletePermanently={canDeletePermanently}'),
  'el listado pasa los dos permisos de borrado a CollectionView',
);
assert.ok(
  listPage.includes('data: { deletedAt: new Date() }'),
  'el listado resuelve el access delete con data.deletedAt para el permiso de trash',
);
const editPageAgain = readFileSync(
  '../packages/astro/src/pages/admin/c/[collection]/[id].astro',
  'utf8',
);
assert.ok(
  editPageAgain.includes('canTrash={canTrash}'),
  'el form normal distingue trash de borrado definitivo',
);

console.log('Trash Admin delete-permission checks passed');

// ---------------------------------------------------------------------------
// Vista Trash correcta: filtro persistente, guard del doc vivo y bulk actions
// (S10, S11, S12, S14).
// ---------------------------------------------------------------------------
assert.ok(
  collectionView.includes("params.set('where[deletedAt][exists]', 'true');"),
  'la vista Trash conserva el filtro deletedAt al recargar (S10)',
);
assert.ok(
  collectionView.includes("params.set('trash', 'true');"),
  'la vista Trash pide trash=true en cada recarga (S10)',
);
assert.ok(
  collectionView.includes('async function restoreSelected()') &&
    collectionView.includes('body: JSON.stringify({ restore: true }),'),
  'el bulk Restore llama a la operación restore por documento (S11)',
);
assert.ok(
  collectionView.includes('async function confirmEmptyTrash()') &&
    collectionView.includes('where[deletedAt][exists]=true'),
  'Empty Trash borra definitivamente todos los trashed (S11)',
);
assert.ok(
  collectionView.includes('Eliminar definitivamente (${selectedIds.length})'),
  'el bulk delete de la vista Trash es definitivo, no otro soft delete (S11)',
);

const trashPage = readFileSync(
  '../packages/astro/src/pages/admin/c/[collection]/trash/index.astro',
  'utf8',
);
assert.ok(
  trashPage.includes('if (coll && !coll.trash)') && trashPage.includes('Astro.redirect'),
  'la vista Trash de una colección sin trash redirige al listado',
);

const trashDocPage = readFileSync(
  '../packages/astro/src/pages/admin/c/[collection]/trash/[id].astro',
  'utf8',
);
assert.ok(
  trashPage.includes('canTrash={canTrash}') &&
    trashPage.includes('canDeletePermanently={canDeletePermanently}'),
  'la vista Trash pasa los dos permisos de borrado',
);

assert.ok(
  trashDocPage.includes('import { isTrashed } from "@flexicms/core/admin/trash";'),
  'la vista de un documento trashed conoce isTrashed',
);
assert.ok(
  trashDocPage.includes('if (doc && !isTrashed(doc)) {'),
  'un documento vivo no se abre en la vista de papelera (S14)',
);
assert.ok(
  trashDocPage.indexOf('if (doc && !isTrashed(doc)) {') <
    trashDocPage.indexOf('meta = await buildFormMeta('),
  'el guard corre antes de construir el form',
);
assert.ok(
  trashDocPage.includes('if (coll && !coll.trash)'),
  'la vista de documento trashed de una colección sin trash redirige',
);

// Read-only real del form trashed (S12).
assert.ok(
  docForm.includes('<fieldset class="admin-docform-readonly" disabled={trashed}>'),
  'los campos del documento trashed quedan disabled (S12)',
);
assert.ok(
  docForm.includes('if (trashed) return;'),
  'el submit del form trashed no guarda (S12)',
);
assert.ok(
  docForm.includes('mode === "edit" && !trashed && draftsEnabled && autosaveOptions.enabled'),
  'el autosave no corre en un documento trashed (S12)',
);
assert.ok(
  docForm.indexOf('if (trashed) return;') < docForm.indexOf('save();\n        }}'),
  'el guard del submit precede al save',
);

assert.ok(
  trashDocPage.includes('canTrash={canTrash}'),
  'la vista de un documento trashed distingue Restore de Permanently Delete',
);

console.log('Trash Admin view checks passed');

it('trash-admin-check checks', () => {});
