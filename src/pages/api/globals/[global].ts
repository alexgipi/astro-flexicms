import flexicmsConfig from '../../../../flexicms.config';
import { ensureSchema, findInvalidRelations, getDb, getGlobal } from '../../../lib/collections';
import { buildPatch } from '../../../lib/casting';
import { validateFieldsData } from '../../../lib/validation';
import { populate } from '../../../lib/populate';
import { knownColumns, parsePopulate, parseSelect, resolveSelectColumns } from '../../../lib/select';
import { resolveNestedWhere } from '../../../lib/nested-where';
import type { APIRoute } from 'astro';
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
	const slug = params.global;
	if (!slug) return jsonError('Missing parameters', 400);
	const global = getGlobal(slug);
	if (!global) return jsonError(`Unknown global: ${slug}`, 404);

	const parsedSelect = parseSelect(url.searchParams);
	if ('error' in parsedSelect) return jsonError(parsedSelect.error, 400);
	const parsedPopulate = parsePopulate(url.searchParams);
	if ('error' in parsedPopulate) return jsonError(parsedPopulate.error, 400);

	try {
		const accessReq = buildAccessRequest(global, locals.user, flexicmsConfig);
		const readResolution = await resolveAccess({ owner: global, operation: 'read', req: accessReq });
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
		const select = resolveSelectColumns(knownColumns(global), parsedSelect.select);
		const doc = await getDb().get(slug, slug, select ? { select } : undefined);
		if (!doc) return notFoundResponse();
		if (readResolution !== true) {
			const constrained = await resolveNestedWhere(slug, mergeWhere({ id: { equals: slug } }, readResolution));
			if ('error' in constrained) return jsonError(constrained.error, 400);
			const matches = await getDb().list(slug, { where: constrained.where, limit: 1 });
			if (!matches[0]) return notFoundResponse();
		}
		const [result] = await populate(global, [doc], depth, { populate: parsedPopulate.populate, select });
		const [visible] = await stripFieldAccess({ owner: global, req: accessReq, docs: [result ?? doc] });
		return new Response(JSON.stringify(visible ?? null), {
			status: 200,
			headers: { 'Content-Type': 'application/json' },
		});
	} catch (error) {
		return respondDbError(error);
	}
};

export const POST: APIRoute = async ({ request, params, locals }) => {
	const slug = params.global;
	if (!slug) return jsonError('Missing parameters', 400);
	const global = getGlobal(slug);
	if (!global) return jsonError(`Unknown global: ${slug}`, 404);

	let body: Record<string, unknown>;
	try {
		body = await request.json();
	} catch {
		return jsonError('Invalid JSON body', 400);
	}

	try {
		const accessReq = buildAccessRequest(global, locals.user, flexicmsConfig);
		const updateResolution = await resolveAccess({
			owner: global,
			operation: 'update',
			req: accessReq,
			data: body,
		});
		if (updateResolution !== true) {
			return forbiddenResponse();
		}

		await ensureSchema();
		const writeBody = await filterFieldsByAccess({
			owner: global,
			operation: 'update',
			req: accessReq,
			body,
		});
		const data = buildPatch(global, writeBody);
		const validationErrors = validateFieldsData(global.fields, data, {
			data,
			operation: 'update',
			req: request,
		});
		if (validationErrors.length > 0) {
			return new Response(JSON.stringify({ errors: validationErrors }), {
				status: 400,
				headers: { 'Content-Type': 'application/json' },
			});
		}
		const invalid = await findInvalidRelations(global, data);
		if (invalid.length > 0) {
			return jsonError(
				`Referencias de relación inválidas: ${invalid
					.map((p) => `${p.field}: ${p.invalidIds.join(', ')}`)
					.join('; ')}`,
				400,
			);
		}
		let doc = await getDb().update(slug, slug, data);
		if (!doc) {
			doc = await getDb().create(slug, { id: slug, ...data });
		}
		const [visible] = await stripFieldAccess({ owner: global, req: accessReq, docs: [doc] });
		return new Response(JSON.stringify(visible), {
			status: 200,
			headers: { 'Content-Type': 'application/json' },
		});
	} catch (error) {
		return respondDbError(error);
	}
};