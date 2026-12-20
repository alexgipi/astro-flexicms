import flexicmsConfig from '@flexicms/config';
import type { APIRoute } from 'astro';
import type { CollectionField, FlexiCmsRequest } from '@flexicms/core/flexi/types';
import type { SortKey, Where } from '@flexicms/db';
import { getCollection as getRawCollection, getGlobal, findFieldByPath } from '@flexicms/core/flexi/config-helpers';
import { createHookContext } from '@flexicms/core/hooks/context';
import { getFlexicms } from '@flexicms/core/local-api';
import { isTreeSortActive, loadTreeLevels, loadTreePaths, type TreePaths } from '@flexicms/core/admin/collection-tree';
import { jsonError } from '@flexicms/core/api/errors';
import { handleLocalError } from '@flexicms/core/local-api/errors';
import { buildAccessRequest, resolveAccess } from '@flexicms/core/access';

export const prerender = false;

interface RelationshipRef {
	relationTo: string;
	id: string;
}

interface FilterArgs {
	relationTo: string;
	id?: string;
	data: Record<string, unknown>;
	siblingData: Record<string, unknown>;
	operation: 'create' | 'update';
	req: FlexiCmsRequest;
	path: string;
}

const json = (data: unknown, status = 200): Response =>
	new Response(JSON.stringify(data), {
		status,
		headers: { 'Content-Type': 'application/json' },
	});

function record(value: unknown): Record<string, unknown> | undefined {
	return value !== null && typeof value === 'object' && !Array.isArray(value)
		? value as Record<string, unknown>
		: undefined;
}

function idOf(value: unknown): string | undefined {
	if (typeof value === 'string' || typeof value === 'number') return String(value);
	const nested = record(value)?.id;
	return typeof nested === 'string' || typeof nested === 'number' ? String(nested) : undefined;
}

function refs(value: unknown): RelationshipRef[] {
	if (!Array.isArray(value)) return [];
	return value.flatMap((item) => {
		const ref = record(item);
		return ref && typeof ref.relationTo === 'string' && typeof ref.id === 'string'
			? [{ relationTo: ref.relationTo, id: ref.id }]
			: [];
	});
}

function titleFor(slug: string, doc: Record<string, unknown>): Record<string, unknown> {
	const titleField = flexicmsConfig.collections.find((collection: any) => collection.slug === slug)?.admin?.useAsTitle;
	const titleValue = titleField ? doc[titleField] : undefined;
	const title = typeof titleValue === 'string' || typeof titleValue === 'number'
		? String(titleValue)
		: undefined;
	return title ? { ...doc, __flexicmsTitle: title } : doc;
}

function validSort(value: unknown): SortKey[] {
	if (!Array.isArray(value)) return [];
	return value.flatMap((item) => {
		const sort = record(item);
		return sort && typeof sort.field === 'string' && (sort.direction === 'asc' || sort.direction === 'desc')
			? [{ field: sort.field, direction: sort.direction }]
			: [];
	});
}

export const POST: APIRoute = async ({ request, locals }) => {
	let body: Record<string, unknown>;
	try {
		body = await request.json() as Record<string, unknown>;
	} catch {
		return jsonError('Invalid JSON body', 400);
	}
	if (!body || typeof body !== 'object' || Array.isArray(body)) return jsonError('El body debe ser un objeto JSON', 400);

	const ownerCollectionSlug = typeof body.ownerCollection === 'string' ? body.ownerCollection : '';
	const ownerGlobalSlug = typeof body.ownerGlobal === 'string' ? body.ownerGlobal : '';
	const fieldPath = typeof body.fieldPath === 'string' ? body.fieldPath : '';
	if (!fieldPath || Boolean(ownerCollectionSlug) === Boolean(ownerGlobalSlug)) {
		return jsonError('Indica exactamente uno de ownerCollection u ownerGlobal, además de fieldPath', 400);
	}

	const owner = ownerCollectionSlug
		? getRawCollection(flexicmsConfig, ownerCollectionSlug)
		: getGlobal(flexicmsConfig, ownerGlobalSlug);
	if (!owner) {
		return ownerCollectionSlug
			? jsonError(`Unknown collection: ${ownerCollectionSlug}`, 404)
			: jsonError(`Unknown global: ${ownerGlobalSlug}`, 404);
	}
	const field = findFieldByPath(owner.fields, fieldPath.split('.'));
	if (!field || field.type !== 'relationship' || !field.relationTo) {
		return jsonError('El path no corresponde a un field relationship', 400);
	}

	const targetSlugs = Array.isArray(field.relationTo) ? field.relationTo : [field.relationTo];
	const requestedTarget = typeof body.relationTo === 'string' ? body.relationTo : undefined;
	if (requestedTarget && !targetSlugs.includes(requestedTarget)) {
		return jsonError('La colección no está permitida para este field relationship', 400);
	}
	if (body.operation !== 'create' && body.operation !== 'update') {
		return jsonError("'operation' debe ser 'create' o 'update'", 400);
	}
	const user = locals.user ?? null;
	const flexicms = getFlexicms();
	const context = createHookContext();
	const operation = body.operation;
	const ownerReq = buildAccessRequest(owner, user, flexicmsConfig, context, flexicms);
	const ownerFieldAccess = await resolveAccess({
		owner: field,
		operation,
		req: ownerReq,
		siblingData: record(body.siblingData) ?? undefined,
	});
	const ownerFieldCanUse = ownerFieldAccess === true;
	const data = record(body.data) ?? {};
	const siblingData = record(body.siblingData) ?? data;
	const search = typeof body.search === 'string' ? body.search.trim().slice(0, 100) : undefined;
	const selected = refs(body.selected);
	const relationship = field as CollectionField & { filterOptions?: unknown; sortOptions?: unknown };
	const filter = relationship.filterOptions;
	const sortOptions = relationship.sortOptions;

	async function filterFor(relationTo: string, id?: string): Promise<Where | true | false> {
		if (typeof filter === 'function') {
			return await (filter as (args: FilterArgs) => Where | boolean)({
				relationTo,
				...(id ? { id } : {}),
				data,
				siblingData,
				operation,
				req: request as FlexiCmsRequest,
				path: fieldPath,
			});
		}
		if (filter && typeof filter === 'object' && !Array.isArray(filter)) return filter as Where;
		return true;
	}

	async function sortFor(relationTo: string): Promise<SortKey[] | undefined> {
		if (typeof sortOptions === 'function') {
			return validSort(await (sortOptions as (args: Omit<FilterArgs, 'id'>) => unknown)({
				relationTo,
				data,
				siblingData,
				operation,
				req: request as FlexiCmsRequest,
				path: fieldPath,
			}));
		}
		return Array.isArray(sortOptions) ? validSort(sortOptions) : undefined;
	}

	try {
		const targetResults = await Promise.all(targetSlugs.map(async (slug) => {
			const targetCollection = flexicmsConfig.collections.find((collection: any) => collection.slug === slug);
			if (!targetCollection) return null;
			const targetReq = buildAccessRequest(targetCollection, user, flexicmsConfig, context, flexicms);
			const createAccess = await resolveAccess({ owner: targetCollection, operation: 'create', req: targetReq });
			return { slug, labels: targetCollection.labels, canCreate: ownerFieldCanUse && createAccess === true };
		}));
		const targets = targetResults.filter((target): target is NonNullable<typeof target> => target !== null);
		let docs: Record<string, unknown>[] = [];
		let treeLevels: Record<string, number> | undefined;
		const treePathsCache = new Map<string, TreePaths>();

		const loadPathsFor = async (slug: string): Promise<TreePaths> => {
			const cached = treePathsCache.get(slug);
			if (cached) return cached;
			const collection = getRawCollection(flexicmsConfig, slug);
			if (!collection?.admin?.tree) {
				treePathsCache.set(slug, {});
				return {};
			}
			const paths = await loadTreePaths(flexicms, collection, { user, req: request });
			treePathsCache.set(slug, paths);
			return paths;
		};

		if (requestedTarget && body.includeDocs !== false) {
			const targetFilter = await filterFor(requestedTarget);
			const sort = await sortFor(requestedTarget);
			if (targetFilter !== false) {
				const result = await flexicms.find({
					collection: requestedTarget,
					where: targetFilter === true ? {} : targetFilter,
					...(search ? { search } : {}),
					sort: sort ?? undefined,
					limit: 40,
					pagination: false,
					depth: 0,
					overrideAccess: false,
					user,
					req: request,
					context,
				});
				docs = result.docs.map((doc) => titleFor(requestedTarget, doc));
				const targetCollection = getRawCollection(flexicmsConfig, requestedTarget);
				if (isTreeSortActive(targetCollection, (sort?.length ?? 0) > 0)) {
					treeLevels = await loadTreeLevels(flexicms, targetCollection!, { user, req: request });
					const paths = await loadPathsFor(requestedTarget);
					docs = docs.map((doc) => {
						const id = idOf(doc.id);
						const path = id ? paths[id] : undefined;
						return path ? { ...doc, __flexicmsTreePath: path } : doc;
					});
				}
			}
		}

		const selectedDocs: Array<{ relationTo: string; doc: Record<string, unknown>; canEdit: boolean }> = [];
		for (const ref of selected) {
			if (!targetSlugs.includes(ref.relationTo)) continue;
			try {
				const doc = await flexicms.findByID({
					collection: ref.relationTo,
					id: ref.id,
					depth: 0,
					overrideAccess: false,
					user,
					req: request,
					context,
				});
				if (!doc) continue;
				const selectedFilter = await filterFor(ref.relationTo, ref.id);
				if (selectedFilter === false) continue;
				if (selectedFilter !== true) {
					const match = await flexicms.find({
						collection: ref.relationTo,
						where: { and: [{ id: { equals: ref.id } }, selectedFilter] },
						limit: 1,
						pagination: false,
						depth: 0,
						overrideAccess: false,
						user,
						req: request,
						context,
					});
					if (match.docs.length === 0) continue;
				}
				const targetCollection = getRawCollection(flexicmsConfig, ref.relationTo);
				let canEdit = false;
				if (targetCollection) {
					const targetReq = buildAccessRequest(targetCollection, user, flexicmsConfig, context, flexicms);
					const updateAccess = await resolveAccess({ owner: targetCollection, operation: 'update', req: targetReq, id: ref.id, doc });
					canEdit = ownerFieldCanUse && updateAccess === true;
				}
				const titledDoc = titleFor(ref.relationTo, doc);
				if (targetCollection && isTreeSortActive(targetCollection)) {
					const paths = await loadPathsFor(ref.relationTo);
					const docId = idOf(doc.id) ?? ref.id;
					const path = paths[docId];
					if (path) titledDoc.__flexicmsTreePath = path;
				}
				selectedDocs.push({ relationTo: ref.relationTo, doc: titledDoc, canEdit });
			} catch {
				// Selected documents outside the caller's read access stay undisclosed.
			}
		}

		return json({ targets, docs, selectedDocs, ...(treeLevels ? { treeLevels } : {}) });
	} catch (error) {
		return handleLocalError({ error, config: flexicmsConfig, user, context, flexicms });
	}
};
