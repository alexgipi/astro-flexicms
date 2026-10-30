/**
 * Estado de papelera compartido por el Admin.
 *
 * Un documento con `deletedAt` vive en el trash: su único destino válido es la
 * vista de papelera (`/admin/c/{slug}/trash/{id}`), nunca el formulario de
 * edición normal. Cuando se intenta abrir el form normal, el Admin redirige al
 * listado con `?notFound={id}` y el listado muestra el aviso con ese ID.
 */

export { isTrashed, notTrashedWhere, trashedWhere } from '../trash';

/** URL del listado de la colección con el aviso `notFound` para `id`. */
export function trashedDocListURL(collectionSlug: string, id: string): string {
	return `/admin/c/${encodeURIComponent(collectionSlug)}?notFound=${encodeURIComponent(id)}`;
}

/** Mensaje del aviso rojo del listado, con el ID solicitado. */
export function documentNotFoundMessage(id: string): string {
	return `El documento con ID ${id} no se pudo encontrar. Puede haber sido eliminado o nunca haber existido, o puede que no tengas acceso a él.`;
}
