import flexicmsConfig from '@flexicms/config';
import type { APIRoute } from 'astro';
import type { CollectionField, FlexiCmsRequest } from '@flexicms/core/flexi/types';
import type { Where } from '@flexicms/db';
import { getCollection } from '@flexicms/core/collections';
import { findFieldByPath, getCollection as getRawCollection } from '@flexicms/core/flexi/config-helpers';
import { buildAccessRequest, resolveAccess } from '@flexicms/core/access';
import { createHookContext } from '@flexicms/core/hooks/context';
import { getFlexicms } from '@flexicms/core/local-api';
import { addUploadURL, adminThumbnailURL } from '@flexicms/core/uploads/runtime';
import { jsonError } from '@flexicms/core/api/errors';
import { handleLocalError } from '@flexicms/core/local-api/errors';
import { buildFormMeta, requiredCreateFields } from '@flexicms/core/admin/form-meta';
import { hiddenFieldNames } from '@flexicms/core/auth/fields';
import { flattenContainerFields } from '@flexicms/core/layout';
import { normalizeVersionsConfig } from '@flexicms/core/versions/config';

export const prerender = false;

interface UploadReference {
	relationTo: string;
	id: string;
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

function uploadRefs(value: unknown): UploadReference[] {
	if (!Array.isArray(value)) return [];
	return value.flatMap((item) => {
		const ref = record(item);
		return ref && typeof ref.relationTo === 'string' && typeof ref.id === 'string'
			? [{ relationTo: ref.relationTo, id: ref.id }]
			: [];
	});
}

async function withAdminPreview(slug: string, doc: Record<string, unknown>): Promise<Record<string, unknown>> {
	const collection = getCollection(slug);
	if (!collection?.upload) return doc;
	const publicDoc = await addUploadURL(collection, doc, flexicmsConfig);
	const thumbnailURL = await adminThumbnailURL(collection, doc, flexicmsConfig);
	return thumbnailURL ? { ...publicDoc, thumbnailURL } : publicDoc;
}

export const POST: APIRoute = async ({ request, locals }) => {
	let body: Record<string, unknown>;
	try {
		body = await request.json() as Record<string, unknown>;
	} catch {
		return jsonError('Invalid JSON body', 400);
	}
	if (!body || typeof body !== 'object' || Array.isArray(body)) return jsonError('El body debe ser un objeto JSON', 400);

	const ownerSlug = typeof body.ownerCollection === 'string' ? body.ownerCollection : '';
	const fieldPath = typeof body.fieldPath === 'string' ? body.fieldPath : '';
	if (!ownerSlug || !fieldPath) return jsonError('Faltan ownerCollection o fieldPath', 400);

	const rawOwner = getRawCollection(flexicmsConfig, ownerSlug);
	if (!rawOwner) return jsonError(`Unknown collection: ${ownerSlug}`, 404);
	const field = findFieldByPath(rawOwner.fields, fieldPath.split('.'));
	if (!field || field.type !== 'upload' || !field.relationTo) return jsonError('El path no corresponde a un field upload', 400);

	const targetSlugs = Array.isArray(field.relationTo) ? field.relationTo : [field.relationTo];
	const requestedTarget = typeof body.relationTo === 'string' ? body.relationTo : undefined;
	if (requestedTarget && !targetSlugs.includes(requestedTarget)) return jsonError('La colección no está permitida para este field upload', 400);

	const user = locals.user ?? null;
	const flexicms = getFlexicms();
	const context = createHookContext();
	const operation = body.operation === 'update' ? 'update' : 'create';
	const data = record(body.data) ?? {};
	const siblingData = record(body.siblingData) ?? data;
	const filter = (field as CollectionField & { filterOptions?: unknown }).filterOptions;
	const search = typeof body.search === 'string' ? body.search.trim().slice(0, 100) : undefined;
	const selected = uploadRefs(body.selected);
	const validateSelected = body.validateSelected === true;
	const wantsPagination = body.pagination === true || body.page !== undefined || body.limit !== undefined;
	const requestedPage = typeof body.page === 'number' && Number.isInteger(body.page) && body.page > 0 ? body.page : 1;
	const requestedLimit = typeof body.limit === 'number' && Number.isInteger(body.limit) && body.limit > 0 ? Math.min(body.limit, 100) : 40;
	const relatedUseAsTitle: Record<string, string> = {};
	for (const collection of flexicmsConfig.collections) {
		if (collection.admin?.useAsTitle) relatedUseAsTitle[collection.slug] = collection.admin.useAsTitle;
	}

	try {
		const targets = await Promise.all(targetSlugs.map(async (slug) => {
			const target = getCollection(slug);
			if (!target?.upload) return null;
			const accessReq = buildAccessRequest(target, user, flexicmsConfig, context, flexicms);
			const [createAccess, trashAccess, deleteAccess] = await Promise.all([
				resolveAccess({ owner: target, operation: 'create', req: accessReq }),
				target.trash
					? resolveAccess({ owner: target, operation: 'delete', req: accessReq, data: { deletedAt: new Date() } })
					: Promise.resolve(false),
				resolveAccess({ owner: target, operation: 'delete', req: accessReq }),
			]);
			const upload = target.upload === true ? {} : target.upload;
			const hidden = new Set(hiddenFieldNames(target));
			const fields = flattenContainerFields(target.fields)
				.filter((field) => !hidden.has(field.name))
				.map((field) => ({
					name: field.name,
					type: field.type,
					label: field.label ?? field.name,
					relationTo: field.relationTo,
					hasMany: field.hasMany ?? false,
					components: field.admin?.components,
				}));
			const defaultColumns = target.admin?.defaultColumns?.length
				? target.admin.defaultColumns
				: ['id', ...fields.slice(0, 3).map((field) => field.name)];
			return {
				slug,
				labels: target.labels,
				description: target.admin?.description,
				canCreate: createAccess === true,
				displayPreview: typeof field.displayPreview === 'boolean' ? field.displayPreview : upload.displayPreview !== false,
				...(typeof upload.adminThumbnail === 'string' ? { adminThumbnail: upload.adminThumbnail } : {}),
				...(Array.isArray(upload.mimeTypes) ? { mimeTypes: upload.mimeTypes } : {}),
				...(typeof upload.adminThumbnail === 'string' ? { uploadThumbnailSize: upload.adminThumbnail } : {}),
				fields,
				defaultColumns,
				relatedUseAsTitle,
				canTrash: trashAccess === true,
				canDeletePermanently: deleteAccess === true,
				trashEnabled: Boolean(target.trash),
				draftsEnabled: normalizeVersionsConfig(target, 'collection').drafts.enabled,
			};
		}));
		const availableTargets = targets.filter((target): target is NonNullable<typeof target> => target !== null);
		let docs: Record<string, unknown>[] = [];
		let createFields: ReturnType<typeof requiredCreateFields> | undefined;
		let pageMeta: Record<string, unknown> | undefined;

		if (requestedTarget) {
			const target = getCollection(requestedTarget);
			if (!target?.upload) return jsonError(`La colección '${requestedTarget}' no tiene uploads habilitados`, 400);
			if (body.includeCreateFields === true) {
				const targetMeta = availableTargets.find((item) => item.slug === requestedTarget);
				if (targetMeta?.canCreate) {
					const formMeta = await buildFormMeta({ collection: target, user, config: flexicmsConfig, mode: 'create' });
					createFields = requiredCreateFields(formMeta.fields);
				}
			}
			let where: Where = {};
			if (typeof filter === 'function') {
				const filterResult = await filter({
					relationTo: requestedTarget,
					data,
					siblingData,
					operation,
					req: request as FlexiCmsRequest,
					path: fieldPath,
				});
				if (filterResult === false) {
					where = { id: { equals: '__no_upload_matches_filter__' } };
				} else if (filterResult !== true) {
					where = filterResult;
				}
			} else if (filter && typeof filter === 'object') {
				where = filter as Where;
			}

			const result = await flexicms.find({
				collection: requestedTarget,
				where,
				...(search ? { search } : {}),
				...(wantsPagination ? { page: requestedPage, limit: requestedLimit, pagination: true } : { limit: 40, pagination: false }),
				depth: 0,
				overrideAccess: false,
				user,
				req: request,
				context,
			});
			const paginated = result as unknown as {
				totalDocs?: number;
				totalPages?: number;
				page?: number;
				hasPrevPage?: boolean;
				hasNextPage?: boolean;
			};
			docs = await Promise.all(result.docs.map((doc) => withAdminPreview(requestedTarget, doc)));
			if (wantsPagination) {
				pageMeta = {
					totalDocs: paginated.totalDocs ?? docs.length,
					totalPages: paginated.totalPages ?? Math.max(1, Math.ceil(docs.length / requestedLimit)),
					page: paginated.page ?? requestedPage,
					hasPrevPage: paginated.hasPrevPage ?? requestedPage > 1,
					hasNextPage: paginated.hasNextPage ?? false,
				};
			}
		}

		const selectedDocs: Array<{ relationTo: string; doc: Record<string, unknown> }> = [];
		const invalidSelected: string[] = [];
		for (const ref of selected) {
			if (!targetSlugs.includes(ref.relationTo)) continue;
			const target = getCollection(ref.relationTo);
			if (!target?.upload) continue;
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
				if (validateSelected && requestedTarget === ref.relationTo && filter !== undefined) {
					const filterResult = typeof filter === 'function'
						? await filter({ relationTo: ref.relationTo, id: ref.id, data, siblingData, operation, req: request as FlexiCmsRequest, path: fieldPath })
					: filter;
					if (filterResult === false) {
						invalidSelected.push(`${ref.relationTo}:${ref.id}`);
						continue;
					}
					if (filterResult !== true) {
						const match = await flexicms.find({
							collection: ref.relationTo,
							where: { and: [{ id: { equals: ref.id } }, filterResult] },
							limit: 1,
							pagination: false,
							depth: 0,
							overrideAccess: false,
							user,
							req: request,
							context,
						});
						if (match.docs.length === 0) {
							invalidSelected.push(`${ref.relationTo}:${ref.id}`);
							continue;
						}
					}
				}
				selectedDocs.push({ relationTo: ref.relationTo, doc: await withAdminPreview(ref.relationTo, doc) });
			} catch {
				if (validateSelected) invalidSelected.push(`${ref.relationTo}:${ref.id}`);
			}
		}

		return json({ targets: availableTargets, docs, selectedDocs, invalidSelected, ...(pageMeta ?? {}), ...(createFields ? { createFields } : {}) });
	} catch (error) {
		return handleLocalError({ error, config: flexicmsConfig, user, context, flexicms });
	}
};
