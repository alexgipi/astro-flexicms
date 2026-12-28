/**
 * Helpers de presentación de documentos para los widgets del chat: eligen
 * columnas legibles (`useAsTitle` / `admin.defaultColumns` / slug), construyen
 * filas de batch a partir de etiquetas y generan el enlace al documento del
 * Admin. Sin dependencias de Svelte ni del runtime de Astro.
 */

export interface CollectionDisplayMeta {
	slug?: string;
	useAsTitle?: string;
	defaultColumns?: string[];
	slugField?: string;
	trash?: boolean;
}

export interface DocumentDisplayLabel {
	title?: string;
	slug?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** Claves de columna candidatas a partir de los documentos devueltos. */
export function documentColumnKeys(docs: readonly unknown[]): string[] {
	const keys: string[] = [];
	for (const doc of docs) {
		if (!isRecord(doc)) continue;
		for (const key of Object.keys(doc)) {
			if (!keys.includes(key)) keys.push(key);
		}
	}
	return keys;
}

/**
 * Columnas visibles de una tabla de documentos. Prioriza `useAsTitle`, luego
 * `admin.defaultColumns`, luego el campo slug; deja `id` como último recurso
 * (y nunca lo mezcla con columnas legibles). Máximo 5 columnas.
 */
export function pickDocumentColumns(
	docs: readonly unknown[],
	meta?: CollectionDisplayMeta | null,
): string[] {
	const keys = documentColumnKeys(docs);
	const has = (key: string | undefined): key is string =>
		typeof key === 'string' && key !== '' && keys.includes(key);
	const out: string[] = [];
	const add = (key: string | undefined) => {
		if (!has(key) || key === 'id' || out.includes(key)) return;
		out.push(key);
	};
	add(meta?.useAsTitle);
	const configured = Array.isArray(meta?.defaultColumns) ? meta.defaultColumns : [];
	for (const key of configured) add(key);
	add(meta?.slugField);
	if (out.length === 0) {
		for (const key of keys) {
			add(key);
			if (out.length >= 5) break;
		}
	}
	if (out.length === 0 && keys.includes('id')) out.push('id');
	return out.slice(0, 5);
}

/** Fila de batch normalizada; conserva `id` interno para enlazar si existe. */
export function batchDisplayRows(
	raw: readonly unknown[],
	labels?: Record<string, DocumentDisplayLabel> | null,
	meta?: CollectionDisplayMeta | null,
): Record<string, unknown>[] {
	const titleKey = meta?.useAsTitle ?? 'title';
	const slugKey = meta?.slugField ?? 'slug';
	return raw.map((entry) => {
		if (isRecord(entry)) return entry;
		const id = String(entry);
		const label = labels?.[id];
		if (label && (label.title !== undefined || label.slug !== undefined)) {
			return {
				id,
				...(label.title !== undefined ? { [titleKey]: label.title } : {}),
				...(label.slug !== undefined ? { [slugKey]: label.slug } : {}),
			};
		}
		return { id };
	});
}

/** Enlace al documento en el Admin (vista normal o vista de papelera). */
export function documentAdminHref(
	collectionSlug: string | undefined,
	id: unknown,
	options: { trash?: boolean } = {},
): string | undefined {
	if (!collectionSlug || id === undefined || id === null || id === '') return undefined;
	const slug = encodeURIComponent(collectionSlug);
	const docId = encodeURIComponent(String(id));
	return options.trash
		? `/admin/c/${slug}/trash/${docId}`
		: `/admin/c/${slug}/${docId}`;
}
