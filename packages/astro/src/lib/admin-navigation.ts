import type { Collection, FlexiCmsConfig, Global } from '@flexicms/core/flexi/types';

type AdminResource = Collection | Global;

const hiddenByRequest = new WeakMap<object, Map<string, boolean>>();

/** Evaluate config-only Admin visibility once per resource and SSR request. */
export function isAdminResourceHidden(
	resource: AdminResource,
	user: Record<string, unknown> | null,
	requestLocals?: object,
): boolean {
	let cache: Map<string, boolean> | undefined;
	const cacheKey = `${'label' in resource ? 'global' : 'collection'}:${resource.slug}`;
	if (requestLocals) {
		cache = hiddenByRequest.get(requestLocals);
		if (!cache) {
			cache = new Map();
			hiddenByRequest.set(requestLocals, cache);
		}
		const cached = cache.get(cacheKey);
		if (cached !== undefined) return cached;
	}

	const configured = resource.admin?.hidden;
	let hidden = configured === true;
	if (typeof configured === 'function') {
		try {
			const result: unknown = configured(user);
			if (typeof result !== 'boolean') {
				hidden = true;
				console.error(`FlexiCMS: admin.hidden debe devolver boolean para '${resource.slug}'; el recurso se tratará como oculto.`);
			} else {
				hidden = result;
			}
		} catch (error) {
			hidden = true;
			console.error(`FlexiCMS: admin.hidden falló para '${resource.slug}'; el recurso se tratará como oculto.`, error);
		}
	}
	cache?.set(cacheKey, hidden);
	return hidden;
}

/** True when a collection/global Admin route must respond as if it does not exist. */
export function isHiddenAdminResourcePath(
	config: FlexiCmsConfig,
	pathname: string,
	user: Record<string, unknown> | null,
	requestLocals?: object,
): boolean {
	const segments = pathname.split('/').filter(Boolean);
	if (segments[0] !== 'admin' || (segments[1] !== 'c' && segments[1] !== 'g') || !segments[2]) return false;
	let slug: string;
	try {
		slug = decodeURIComponent(segments[2]);
	} catch {
		return false;
	}
	const resource = segments[1] === 'c'
		? config.collections.find((collection) => collection.slug === slug)
		: config.globals?.find((global) => global.slug === slug);
	return resource ? isAdminResourceHidden(resource, user, requestLocals) : false;
}

export function visibleGlobals(
	config: FlexiCmsConfig,
	user: Record<string, unknown> | null,
	requestLocals?: object,
): Array<Pick<Global, 'slug' | 'label' | 'admin'>> {
	return (config.globals ?? [])
		.filter((global) => !isAdminResourceHidden(global, user, requestLocals))
		.map(({ slug, label, admin }) => ({ slug, label, ...(admin?.group !== undefined ? { admin: { group: admin.group } } : {}) }));
}
