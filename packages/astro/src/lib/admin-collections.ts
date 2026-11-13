import { buildAccessRequest, resolveAccess } from "@flexicms/core/access";
import type { Collection, FlexiCmsConfig } from "@flexicms/core/flexi/types";

export interface AccessibleCollection {
	slug: string;
	labels: Collection["labels"];
}

export async function accessibleCollections(
	config: FlexiCmsConfig,
	user: Record<string, unknown> | null,
): Promise<AccessibleCollection[]> {
	const result = await Promise.all(
		config.collections.map(async (collection: Collection) => {
			try {
				const req = buildAccessRequest(collection, user, config);
				const read = await resolveAccess({ owner: collection, operation: "read", req });
				if (read === false) return null;
			} catch {
				// fail-open: no ocultar colecciones si el access no se puede evaluar
			}
			return { slug: collection.slug, labels: collection.labels };
		}),
	);
	return result.filter((item): item is AccessibleCollection => item !== null);
}