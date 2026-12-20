import { buildAccessRequest, resolveAccess } from '@flexicms/core/access';
import { flattenFieldPaths } from '@flexicms/core/layout';
import { createHookContext } from '@flexicms/core/hooks/context';
import { getFlexicms } from '@flexicms/core/local-api';
import type { Collection, CollectionLabels, FlexiCmsConfig, Global } from '@flexicms/core/flexi/types';

export interface RelationshipTargetBootstrap {
	slug: string;
	labels?: CollectionLabels;
	canCreate: boolean;
}

/** Metadatos iniciales de targets por path de campo relationship (`a.b`). */
export type RelationshipTargetsBootstrap = Record<string, RelationshipTargetBootstrap[]>;

interface BuildRelationshipTargetsArgs {
	config: FlexiCmsConfig;
	owner: Collection | Global;
	data?: Record<string, unknown> | null;
	operation: 'create' | 'update';
	user?: Record<string, unknown> | null;
}

/**
 * Resuelve en SSR los targets y el permiso de creación de los campos
 * relationship para que el botón `+` y el ancho del control nazcan estables
 * (sin salto de layout tras la petición inicial de opciones).
 */
export async function buildRelationshipTargetsBootstrap(
	args: BuildRelationshipTargetsArgs,
): Promise<RelationshipTargetsBootstrap> {
	const { config, owner, data, operation, user } = args;
	const relationshipFields = flattenFieldPaths(owner.fields).filter(
		({ field }) => field.type === 'relationship',
	);
	if (relationshipFields.length === 0) return {};

	const flexicms = getFlexicms();
	const context = createHookContext();
	const ownerReq = buildAccessRequest(owner, user, config, context, flexicms);
	const result: RelationshipTargetsBootstrap = {};

	for (const { path, field } of relationshipFields) {
		const relationTo = (field as { relationTo?: unknown }).relationTo;
		const slugs = Array.isArray(relationTo)
			? relationTo.filter((slug): slug is string => typeof slug === 'string')
			: typeof relationTo === 'string'
				? [relationTo]
				: [];
		if (slugs.length === 0) continue;

		const ownerFieldAccess = await resolveAccess({
			owner: field,
			operation,
			req: ownerReq,
			siblingData: data ?? undefined,
		});
		const ownerFieldCanUse = ownerFieldAccess === true;
		const targets = (await Promise.all(slugs.map(async (slug) => {
			const target = config.collections.find((collection) => collection.slug === slug);
			if (!target) return null;
			const targetReq = buildAccessRequest(target, user, config, context, flexicms);
			const createAccess = await resolveAccess({ owner: target, operation: 'create', req: targetReq });
			return {
				slug,
				...(target.labels ? { labels: target.labels } : {}),
				canCreate: ownerFieldCanUse && createAccess === true,
			} satisfies RelationshipTargetBootstrap;
		}))).filter((target): target is RelationshipTargetBootstrap => target !== null);
		if (targets.length > 0) result[path] = targets;
	}

	return result;
}
