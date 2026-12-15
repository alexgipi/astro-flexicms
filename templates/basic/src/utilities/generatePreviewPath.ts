/**
 * Espejo de la utilidad `generatePreviewPath` de Payload (website template):
 * una única ruta de preview sirve tanto al enlace "Preview" (`admin.preview`)
 * como al iframe de Live Preview (`admin.livePreview.url`). El funnel
 * `/preview` valida la sesión y redirige a la ruta real con `?draft=true`.
 *
 * Caso co-ubicado: la cookie de sesión viaja sola, no hace falta
 * `previewSecret` (la receta del secret para frontend separado vive en
 * `docs-flexicms/admin/preview.md`).
 */
const collectionPrefixMap = {
	posts: "/posts",
	pages: "",
} as const;

export type PreviewCollection = keyof typeof collectionPrefixMap;

type GeneratePreviewPathArgs = {
	collection: PreviewCollection;
	slug?: string | null;
	locale?: string;
};

export const generatePreviewPath = ({
	collection,
	slug,
	locale,
}: GeneratePreviewPathArgs): string | null => {
	if (slug === undefined || slug === null || slug === "") return null;

	// Encode para soportar slugs con caracteres especiales.
	const params = new URLSearchParams({
		path: `${collectionPrefixMap[collection]}/${encodeURIComponent(slug)}`,
	});
	if (locale) params.set("locale", locale);

	return `/preview?${params.toString()}`;
};
