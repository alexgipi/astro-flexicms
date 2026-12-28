import type { PreviewPayload } from '../preview-client';

/** Tipo de documento editable con el mismo `DocForm`. */
export type DocumentEntity = 'collection' | 'global';

export interface DocumentEndpointTarget {
	entity: DocumentEntity;
	slug: string;
	id?: string | number | null;
}

function encode(value: string): string {
	return encodeURIComponent(value);
}

function collectionUrl(target: DocumentEndpointTarget): string {
	const base = `/api/${encode(target.slug)}`;
	if (target.id === undefined || target.id === null || target.id === '') return base;
	return `${base}/${encode(String(target.id))}`;
}

export function appendQuery(
	url: string,
	params: Record<string, string | number | boolean | null | undefined>,
): string {
	const search = new URLSearchParams();
	for (const [key, value] of Object.entries(params)) {
		if (value === undefined || value === null || value === '') continue;
		search.set(key, String(value));
	}
	const query = search.toString();
	if (!query) return url;
	return `${url}${url.includes('?') ? '&' : '?'}${query}`;
}

/** URL REST del documento individual (también sirve de enlace de la pestaña API). */
export function documentItemUrl(target: DocumentEndpointTarget): string {
	if (target.entity === 'global') {
		return `/api/globals/${encode(target.slug)}`;
	}
	return collectionUrl(target);
}

/** URL del visor API del documento dentro del Admin (parity Payload). */
export function documentApiViewUrl(target: DocumentEndpointTarget): string {
	if (target.entity === 'global') {
		return `/admin/g/${encode(target.slug)}/api`;
	}
	const id = target.id === undefined || target.id === null ? '' : String(target.id);
	return `/admin/c/${encode(target.slug)}/${encode(id)}/api`;
}

/** URL de create: solo las colecciones crean documentos por esta vía. */
export function documentCreateUrl(slug: string): string {
	return `/api/${encode(slug)}`;
}

/** URL base de versiones del documento/global. */
export function documentVersionsUrl(target: DocumentEndpointTarget): string {
	if (target.entity === 'global') {
		return `/api/globals/${encode(target.slug)}/versions`;
	}
	return `/api/${encode(target.slug)}/versions`;
}

/** URL de una versión concreta (revertir o consultar). */
export function documentVersionUrl(
	target: DocumentEndpointTarget,
	versionId: string | number,
): string {
	return `${documentVersionsUrl(target)}/${encode(String(versionId))}`;
}

/** URL de recuento de versiones: colección acotada al documento, global toda la historia. */
export function documentVersionCountUrl(target: DocumentEndpointTarget): string {
	if (target.entity === 'global') {
		return appendQuery(documentVersionsUrl(target), { limit: 1 });
	}
	return appendQuery(documentVersionsUrl(target), {
		where: JSON.stringify({ parent: { equals: String(target.id ?? '') } }),
		limit: 1,
	});
}

export interface SavedDocumentResponse {
	doc?: Record<string, unknown>;
}

/** La colección responde `{ doc }`; los globals devuelven el documento en crudo. */
export function extractSavedDocument(
	entity: DocumentEntity,
	data: unknown,
): Record<string, unknown> | undefined {
	if (!data || typeof data !== 'object' || Array.isArray(data)) return undefined;
	if (entity === 'global') return data as Record<string, unknown>;
	return (data as SavedDocumentResponse).doc;
}

/** Método de escritura: POST para crear o actualizar un global; PATCH en edición de colección. */
export function saveMethod(entity: DocumentEntity, mode: 'create' | 'edit'): 'POST' | 'PATCH' {
	if (mode === 'create' || entity === 'global') return 'POST';
	return 'PATCH';
}

/** Payload de Preview/Live Preview con el discriminador correcto. */
export function documentPreviewPayload(
	target: DocumentEndpointTarget,
	doc: Record<string, unknown>,
	locale: string | undefined,
): PreviewPayload {
	const id = target.id ?? undefined;
	return {
		...(target.entity === 'global' ? { global: target.slug } : { collection: target.slug }),
		...(id !== undefined && id !== null && id !== ''
			? { id: id as string | number }
			: {}),
		doc,
		...(locale ? { locale } : {}),
	};
}

/** Payload del job de publicación programada. */
export function schedulePublishPayload(
	target: DocumentEndpointTarget,
	options: { status: 'published' | 'draft'; waitUntil: string; allLocales: boolean },
): Record<string, unknown> {
	if (target.entity === 'global') {
		return {
			global: target.slug,
			status: options.status,
			waitUntil: options.waitUntil,
			allLocales: options.allLocales,
		};
	}
	return {
		collection: target.slug,
		id: String(target.id ?? ''),
		status: options.status,
		waitUntil: options.waitUntil,
		allLocales: options.allLocales,
	};
}
