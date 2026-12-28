import { documentTitle } from '@flexicms/core/admin/document-title';
import { getCollection } from '@flexicms/core/collections';
import { parseDocumentID } from '@flexicms/core/custom-id';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { getFlexicms } from '@flexicms/core/local-api';
import type { VersionDocument } from '@flexicms/core/local-api/types';

/**
 * Resuelve el título visible de la persona autora de cada versión usando
 * `admin.useAsTitle` de la colección de usuarios. Si no existe `useAsTitle` o
 * el usuario ya no se puede leer, la vista cae al ID almacenado en la versión.
 */
export async function resolveVersionUpdatedByLabels(args: {
	versions: readonly Pick<VersionDocument, 'id' | 'createdBy'>[];
	config: FlexiCmsConfig;
	user: Record<string, unknown> | null;
}): Promise<Map<string, string>> {
	const { versions, config, user } = args;
	const labels = new Map<string, string>();
	if (versions.length === 0) return labels;

	const defaultUserCollection =
		config.admin?.user ??
		config.collections.find((collection) => Boolean(collection.auth))?.slug;
	const requests = new Map<string, { ids: Set<string> }>();

	for (const version of versions) {
		const createdBy = version.createdBy;
		if (!createdBy || createdBy.type !== 'user') continue;
		const collectionSlug = createdBy.collection ?? defaultUserCollection;
		if (!collectionSlug) continue;
		const target = getCollection(collectionSlug, config);
		if (!target?.admin?.useAsTitle) continue;
		const request = requests.get(collectionSlug) ?? { ids: new Set<string>() };
		request.ids.add(String(createdBy.id));
		requests.set(collectionSlug, request);
	}

	if (requests.size === 0) return labels;
	const flexicms = getFlexicms();

	for (const [collectionSlug, request] of requests) {
		const target = getCollection(collectionSlug, config);
		const useAsTitle = target?.admin?.useAsTitle;
		if (!target || !useAsTitle) continue;
		const ids = [...request.ids];
		try {
			const found = await flexicms.find({
				collection: collectionSlug,
				where: { id: { in: ids.map((id) => parseDocumentID(target, id)) } },
				limit: ids.length,
				depth: 0,
				overrideAccess: false,
				user,
			});
			const titlesById = new Map<string, string>();
			for (const doc of found.docs) {
				const record = doc as Record<string, unknown>;
				const title = documentTitle(useAsTitle, record, '');
				if (title !== '') titlesById.set(String(record.id), title);
			}
			for (const version of versions) {
				const createdBy = version.createdBy;
				if (!createdBy || createdBy.type !== 'user') continue;
				const slug = createdBy.collection ?? defaultUserCollection;
				if (slug !== collectionSlug) continue;
				const title = titlesById.get(String(createdBy.id));
				if (title) labels.set(version.id, title);
			}
		} catch {
			// La atribución es informativa: si falla la lectura se conserva el ID.
		}
	}

	return labels;
}
