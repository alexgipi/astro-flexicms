import { buildAccessRequest, resolveAccess } from "@flexicms/core/access";
import type { Collection, ConfiguredLabel, FlexiCmsConfig } from "@flexicms/core/flexi/types";
import { isAdminResourceHidden } from "./admin-navigation";

export interface AccessibleCollection {
	slug: string;
	labels: Collection["labels"];
	admin?: { group?: ConfiguredLabel | false };
}

export async function accessibleCollections(
	config: FlexiCmsConfig,
	user: Record<string, unknown> | null,
	requestLocals?: object,
): Promise<AccessibleCollection[]> {
	const result = await Promise.all(
		config.collections.map(async (collection: Collection): Promise<AccessibleCollection | null> => {
			if (isAdminResourceHidden(collection, user, requestLocals)) return null;
			try {
				const req = buildAccessRequest(collection, user, config);
				const read = await resolveAccess({ owner: collection, operation: "read", req });
				if (read === false) return null;
			} catch {
				// fail-open: no ocultar colecciones si el access no se puede evaluar
			}
			return {
				slug: collection.slug,
				labels: collection.labels,
				...(collection.admin?.group !== undefined ? { admin: { group: collection.admin.group } } : {}),
			};
		}),
	);
	return result.filter((item): item is AccessibleCollection => item !== null);
}
