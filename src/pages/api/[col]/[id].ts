import flexicmsConfig from '../../../../flexicms.config';
import { ensureSchema, findInvalidRelations, getCollection, getDb } from '../../../lib/collections';
import { buildPatch } from '../../../lib/casting';
import { populate } from '../../../lib/populate';
import { knownColumns, parsePopulate, parseSelect, resolveSelectColumns } from '../../../lib/select';
import { resolveNestedWhere } from '../../../lib/nested-where';
import type { APIRoute } from 'astro';
import { prepareAuthWriteData, stripHiddenFields } from '../../../lib/auth/fields';
import { applySlugAutogenerate } from '../../../lib/slug';
import { validateFieldsData } from '../../../lib/validation';
import { forbiddenResponse, jsonError, notFoundResponse } from '../../../lib/api/errors';
import { respondDbError } from '../../../lib/db/errors';
import {
	buildAccessRequest,
	filterFieldsByAccess,
	mergeWhere,
	resolveAccess,
	stripFieldAccess,
} from '../../../lib/access';

export const prerender = false;

export const GET: APIRoute = async ({ params, url, locals }) => {
	const { col, id } = params;
	if (!col || !id) return jsonError('Missing parameters', 400);
	const collection = getCollection(col);
	if (!collection) return jsonError(`Unknown collection: ${col}`, 404);

	const parsedSelect = parseSelect(url.searchParams);
	if ('error' in parsedSelect) return jsonError(parsedSelect.error, 400);
	const parsedPopulate = parsePopulate(url.searchParams);
	if ('error' in parsedPopulate) return jsonError(parsedPopulate.error, 400);

	try {
		const accessReq = buildAccessRequest(collection, locals.user, flexicmsConfig);
		const readResolution = await resolveAccess({ owner: collection, operation: 'read', req: accessReq, id });
		if (readResolution === false) return forbiddenResponse();

		const depthRaw = url.searchParams.get('depth');
		let depth = flexicmsConfig.defaultDepth ?? 2;
		if (depthRaw !== null) {
			const n = Number(depthRaw);
			if (!Number.isInteger(n) || n < 0) {
				return jsonError('depth debe ser un entero >= 0', 400);
			}
			depth = n;
		}

		await ensureSchema();
		const select = resolveSelectColumns(knownColumns(collection), parsedSelect.select);
		const doc = await getDb().get(col, id, select ? { select } : undefined);
		if (!doc) return notFoundResponse();
		if (readResolution !== true) {
			const constrained = await resolveNestedWhere(col, mergeWhere({ id: { equals: id } }, readResolution));
			if ('error' in constrained) return jsonError(constrained.error, 400);
			const matches = await getDb().list(col, { where: constrained.where, limit: 1 });
			if (!matches[0]) return notFoundResponse();
		}
		const result = await populate(collection, [doc], depth, { populate: parsedPopulate.populate, select });
		const visible = await stripFieldAccess({ owner: collection, req: accessReq, docs: result });
		return new Response(JSON.stringify(visible[0] ?? null), {
			status: 200,
			headers: { 'Content-Type': 'application/json' },
		});
	} catch (error) {
		return respondDbError(error);
	}
};

export const PATCH: APIRoute = async ({ request, params, locals }) => {
	const { col, id } = params;
	if (!col || !id) return jsonError('Missing parameters', 400);
	const collection = getCollection(col);
	if (!collection) return jsonError(`Unknown collection: ${col}`, 404);

	let body: Record<string, unknown>;
	try {
		body = await request.json();
	} catch {
		return jsonError('Invalid JSON body', 400);
	}

	try {
		const accessReq = buildAccessRequest(collection, locals.user, flexicmsConfig);
		await ensureSchema();
		const writeBody = await filterFieldsByAccess({
			owner: collection,
			operation: 'update',
			req: accessReq,
			body,
			id,
		});
		const existing = await getDb().get(col, id);
		if (!existing) return notFoundResponse();
		const patchData = buildPatch(collection, writeBody);
		applySlugAutogenerate(collection, patchData, {
			flagInBody: new Set(Object.keys(body)),
			existing,
		});
		const validationErrors = validateFieldsData(collection.fields, patchData, {
			data: { ...existing, ...patchData },
			siblingData: { ...existing, ...patchData },
			operation: 'update',
			req: request,
			id,
		});
		if (validationErrors.length > 0) {
			return new Response(JSON.stringify({ errors: validationErrors }), {
				status: 400,
				headers: { 'Content-Type': 'application/json' },
			});
		}
		const data = await prepareAuthWriteData(collection, patchData);
		const invalid = await findInvalidRelations(collection, data);
		if (invalid.length > 0) {
			return jsonError(
				`Referencias de relación inválidas: ${invalid
					.map((p) => `${p.field}: ${p.invalidIds.join(', ')}`)
					.join('; ')}`,
				400,
			);
		}
		const updateResolution = await resolveAccess({
			owner: collection,
			operation: 'update',
			req: accessReq,
			id,
			data,
		});
		if (updateResolution === false) return forbiddenResponse();
		if (updateResolution !== true) {
			const constrained = await resolveNestedWhere(col, mergeWhere({ id: { equals: id } }, updateResolution));
			if ('error' in constrained) return jsonError(constrained.error, 400);
			const matches = await getDb().list(col, { where: constrained.where, limit: 1 });
			if (!matches[0]) return notFoundResponse();
		}
		const result = await getDb().update(col, id, data);
		if (!result) return notFoundResponse();
		const [visible] = stripHiddenFields([result], collection);
		const [responseDoc] = await stripFieldAccess({ owner: collection, req: accessReq, docs: [visible] });
		return new Response(JSON.stringify({ message: 'Updated successfully.', doc: responseDoc }), {
			status: 200,
			headers: { 'Content-Type': 'application/json' },
		});
	} catch (error) {
		return respondDbError(error);
	}
};

export const DELETE: APIRoute = async ({ params, locals }) => {
	const { col, id } = params;
	if (!col || !id) return jsonError('Missing parameters', 400);
	const collection = getCollection(col);
	if (!collection) return jsonError(`Unknown collection: ${col}`, 404);

	try {
		const accessReq = buildAccessRequest(collection, locals.user, flexicmsConfig);
		await ensureSchema();
		const deleteResolution = await resolveAccess({
			owner: collection,
			operation: 'delete',
			req: accessReq,
			id,
		});
		if (deleteResolution === false) return forbiddenResponse();
		if (deleteResolution !== true) {
			const constrained = await resolveNestedWhere(col, mergeWhere({ id: { equals: id } }, deleteResolution));
			if ('error' in constrained) return jsonError(constrained.error, 400);
			const matches = await getDb().list(col, { where: constrained.where, limit: 1 });
			if (!matches[0]) return notFoundResponse();
		}
		const deleted = await getDb().delete(col, id);
		if (!deleted) return notFoundResponse();
		const [visible] = stripHiddenFields([deleted], collection);
		const [responseDoc] = await stripFieldAccess({ owner: collection, req: accessReq, docs: [visible] });
		return new Response(JSON.stringify(responseDoc), {
			status: 200,
			headers: { 'Content-Type': 'application/json' },
		});
	} catch (error) {
		return respondDbError(error);
	}
};