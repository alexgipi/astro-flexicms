import flexicmsConfig from '../../../flexicms.config';
import { ensureSchema, findInvalidRelations, getCollection, getDb } from '../../lib/collections';
import { buildPatch, buildRecord } from '../../lib/casting';
import { populate } from '../../lib/populate';
import { resolveNestedWhere } from '../../lib/nested-where';
import { randomUUID } from 'node:crypto';
import type { APIRoute } from 'astro';
import { parseWhere } from '../../lib/parse-where';
import type { ListOptions } from '../../lib/db';
import { knownColumns, parsePopulate, parseSelect, resolveSelectColumns } from '../../lib/select';
import { buildSearchWhere, SEARCH_TERM_MAX } from '../../lib/search';
import { DEFAULT_LIMIT, paginationMeta } from '../../lib/pagination';
import { normalizeAuth, prepareAuthWriteData, stripHiddenFields } from '../../lib/auth/fields';
import { generateUsername } from '../../lib/auth/usernames';
import { sendVerificationEmail } from '../../lib/auth/email';
import { applySlugAutogenerate } from '../../lib/slug';
import { applyFieldDefaults, validateFieldsData } from '../../lib/validation';
import { forbiddenResponse, jsonError } from '../../lib/api/errors';
import { friendlyDbError, respondDbError } from '../../lib/db/errors';
import {
	buildAccessRequest,
	filterFieldsByAccess,
	mergeWhere,
	resolveAccess,
	stripFieldAccess,
} from '../../lib/access';

export const prerender = false;

const MAX_LIMIT = 100;

const json = (data: unknown, status = 200): Response =>
	new Response(JSON.stringify(data), {
		status,
		headers: { 'Content-Type': 'application/json' },
	});

interface ParsedQuery {
	options: ListOptions;
	depth: number;
	page: number;
	limit: number;
	pagination: boolean;
}

const parseQuery = (params: URLSearchParams): ParsedQuery | { error: Response } => {
	const options: ListOptions = {};

	const depthRaw = params.get('depth');
	let depth = flexicmsConfig.defaultDepth ?? 2;
	if (depthRaw !== null) {
		const n = Number(depthRaw);
		if (!Number.isInteger(n) || n < 0) {
			return { error: jsonError('depth debe ser un entero >= 0', 400) };
		}
		depth = n;
	}

	const sortRaw = params
		.getAll('sort')
		.map((s) => s.trim())
		.filter((s) => s !== '');
	if (sortRaw.length > 0) {
		const keys = sortRaw.flatMap((raw) => raw.split(','));
		const sort: ListOptions['sort'] = [];
		for (const key of keys) {
			const desc = key.startsWith('-');
			const field = key.replace(/^-/, '');
			if (field === '') return { error: jsonError('sort inválido', 400) };
			sort.push({ field, direction: desc ? 'desc' : 'asc' });
		}
		options.sort = sort;
	} else {
		options.sort = [{ field: 'createdAt', direction: 'desc' }];
	}

	let limit = DEFAULT_LIMIT;
	const limitRaw = params.get('limit');
	if (limitRaw !== null) {
		const n = Number(limitRaw);
		if (!Number.isInteger(n) || n < 0) {
			return { error: jsonError('limit debe ser un entero >= 0', 400) };
		}
		limit = Math.min(n, MAX_LIMIT);
	}

	let page = 1;
	const pageRaw = params.get('page');
	if (pageRaw !== null) {
		const n = Number(pageRaw);
		if (!Number.isInteger(n) || n < 1) {
			return { error: jsonError('page debe ser un entero >= 1', 400) };
		}
		page = n;
	}

	const offsetRaw = params.get('offset');
	if (offsetRaw !== null) {
		const n = Number(offsetRaw);
		if (!Number.isInteger(n) || n < 0) {
			return { error: jsonError('offset debe ser un entero >= 0', 400) };
		}
		options.offset = n;
	}

	const whereParsed = parseWhere(params);
	if ('error' in whereParsed) return { error: jsonError(whereParsed.error, 400) };
	options.where = whereParsed.where;

	let pagination = true;
	const paginationRaw = params.get('pagination');
	if (paginationRaw !== null) {
		pagination = paginationRaw !== 'false';
	}
	if (!pagination && limitRaw === null) limit = 0;
	if (limit === 0) pagination = false;

	return { options, depth, page, limit, pagination };
};

const parseBody = async (request: Request): Promise<{ body: Record<string, unknown> } | { error: Response }> => {
	try {
		const body = await request.json();
		if (typeof body !== 'object' || body === null || Array.isArray(body)) {
			return { error: jsonError('El body debe ser un objeto JSON', 400) };
		}
		return { body: body as Record<string, unknown> };
	} catch {
		return { error: jsonError('Invalid JSON body', 400) };
	}
};

export const GET: APIRoute = async ({ params, url, locals }) => {
	const col = params.col;
	const collection = getCollection(col ?? '');
	if (!collection || !col) return jsonError(`Unknown collection: ${col ?? ''}`, 404);

	const parsed = parseQuery(url.searchParams);
	if ('error' in parsed) return parsed.error;

	const invalidSort = parsed.options.sort?.find((key) => !knownColumns(collection).includes(key.field));
	if (invalidSort) return jsonError(`sort inválido: campo '${invalidSort.field}' no existe`, 400);

	const parsedSelect = parseSelect(url.searchParams);
	if ('error' in parsedSelect) return jsonError(parsedSelect.error, 400);
	const parsedPopulate = parsePopulate(url.searchParams);
	if ('error' in parsedPopulate) return jsonError(parsedPopulate.error, 400);

	const searchRaw = url.searchParams.get('search');
	if (searchRaw !== null && searchRaw.trim() !== '') {
		const term = searchRaw.trim().slice(0, SEARCH_TERM_MAX);
		const searchWhere = buildSearchWhere(collection, term);
		const existing = parsed.options.where;
		parsed.options.where =
			existing && Object.keys(existing).length > 0
				? { and: [existing, searchWhere] }
				: searchWhere;
	}

	try {
		const accessReq = buildAccessRequest(collection, locals.user, flexicmsConfig);
		const readResolution = await resolveAccess({ owner: collection, operation: 'read', req: accessReq });
		if (readResolution === false) {
			return forbiddenResponse();
		}
		const effectiveWhere =
			readResolution === true ? parsed.options.where : mergeWhere(parsed.options.where, readResolution);

		await ensureSchema();
		const resolvedWhere = await resolveNestedWhere(col, effectiveWhere);
		if ('error' in resolvedWhere) return jsonError(resolvedWhere.error, 400);
		const offset = parsed.options.offset ?? (parsed.page - 1) * parsed.limit;
		const select = resolveSelectColumns(knownColumns(collection), parsedSelect.select);
		const options: ListOptions = {
			...parsed.options,
			limit: parsed.limit,
			offset,
			where: resolvedWhere.where,
			...(select ? { select } : {}),
		};

		if (!parsed.pagination) {
			const rows = await getDb().list(col, options);
			const docs = await populate(collection, rows, parsed.depth, { populate: parsedPopulate.populate, select });
			const visible = await stripFieldAccess({ owner: collection, req: accessReq, docs });
			return json({ docs: visible });
		}

		const totalDocs = await getDb().count(col, resolvedWhere.where);
		const rows = await getDb().list(col, options);
		const docs = await populate(collection, rows, parsed.depth, { populate: parsedPopulate.populate, select });
		const visible = await stripFieldAccess({ owner: collection, req: accessReq, docs });
		return json({ ...paginationMeta(totalDocs, parsed.page, parsed.limit), docs: visible });
	} catch (error) {
		return respondDbError(error);
	}
};

export const POST: APIRoute = async ({ request, params, locals }) => {
	const col = params.col;
	const collection = getCollection(col ?? '');
	if (!collection || !col) return jsonError(`Unknown collection: ${col ?? ''}`, 404);

	const parsedBody = await parseBody(request);
	if ('error' in parsedBody) return parsedBody.error;

	const id = randomUUID();
	try {
		const accessReq = buildAccessRequest(collection, locals.user, flexicmsConfig);
		await ensureSchema();
		const hasVerify = Boolean(collection.auth && normalizeAuth(collection.auth).verify);
		const writeBody = await filterFieldsByAccess({
			owner: collection,
			operation: 'create',
			req: accessReq,
			body: parsedBody.body,
		});
		const record = { id, ...buildRecord(collection, writeBody) };
		applyFieldDefaults(collection.fields, record, { user: locals.user, req: request });
		applySlugAutogenerate(collection, record, {
			flagInBody: new Set(Object.keys(writeBody)),
		});
		const createResolution = await resolveAccess({
			owner: collection,
			operation: 'create',
			req: accessReq,
			data: record,
		});
		if (createResolution !== true) {
			return forbiddenResponse();
		}
		const validationErrors = validateFieldsData(collection.fields, record, {
			data: record,
			operation: 'create',
			req: request,
		});
		if (validationErrors.length > 0) {
			return json({ errors: validationErrors }, 400);
		}
		const data = await prepareAuthWriteData(collection, record, {
			create: true,
			emailVerificationEnabled: hasVerify,
		});
		if (collection.auth && (data.username === undefined || data.username === null || data.username === '')) {
			data.username = await generateUsername(getDb(), col, data.email);
		}
		const invalid = await findInvalidRelations(collection, data);
		if (invalid.length > 0) {
			return jsonError(
				`Referencias de relación inválidas: ${invalid
					.map((p) => `${p.field}: ${p.invalidIds.join(', ')}`)
					.join('; ')}`,
				400,
			);
		}
		const doc = await getDb().create(col, data);
		const [visible] = stripHiddenFields([doc], collection);
		if (hasVerify && doc) {
			const token = visible?._verificationToken ?? doc._verificationToken;
			if (token) {
				await sendVerificationEmail({
					config: flexicmsConfig,
					collection,
					req: request,
					user: doc,
					token: String(token),
				});
			}
		}
		const [responseDoc] = await stripFieldAccess({ owner: collection, req: accessReq, docs: [visible] });
		return json({ message: `${collection.label} successfully created.`, doc: responseDoc }, 201);
	} catch (error) {
		return respondDbError(error);
	}
};

export const PATCH: APIRoute = async ({ request, params, url, locals }) => {
	const col = params.col;
	const collection = getCollection(col ?? '');
	if (!collection || !col) return jsonError(`Unknown collection: ${col ?? ''}`, 404);

	const parsedBody = await parseBody(request);
	if ('error' in parsedBody) return parsedBody.error;
	const parsedWhere = parseWhere(url.searchParams);
	if ('error' in parsedWhere) return jsonError(parsedWhere.error, 400);

	try {
		const accessReq = buildAccessRequest(collection, locals.user, flexicmsConfig);
		await ensureSchema();
		const writeBody = await filterFieldsByAccess({
			owner: collection,
			operation: 'update',
			req: accessReq,
			body: parsedBody.body,
		});
		const patchData = buildPatch(collection, writeBody);
		const invalid = await findInvalidRelations(collection, patchData);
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
			data: patchData,
		});
		if (updateResolution === false) {
			return forbiddenResponse();
		}

		const effectiveWhere =
			updateResolution === true ? parsedWhere.where : mergeWhere(parsedWhere.where, updateResolution);
		const resolvedWhere = await resolveNestedWhere(col, effectiveWhere);
		if ('error' in resolvedWhere) return jsonError(resolvedWhere.error, 400);

		const docs: Record<string, unknown>[] = [];
		const errors: string[] = [];
		const rows = await getDb().list(col, { where: resolvedWhere.where });
		const flagInBody = new Set(Object.keys(writeBody));
		for (const row of rows) {
			try {
				const perRow = { ...patchData };
				applySlugAutogenerate(collection, perRow, { flagInBody, existing: row });
				const vErrors = validateFieldsData(collection.fields, perRow, {
					data: perRow,
					operation: 'update',
					req: request,
				});
				if (vErrors.length > 0) {
					errors.push(
						`Document ${String(row.id)}: ${vErrors.map((v) => `${v.field}: ${v.message}`).join('; ')}`,
					);
					continue;
				}
				const data = await prepareAuthWriteData(collection, perRow);
				const updated = await getDb().update(col, String(row.id), data);
				if (updated) docs.push(updated);
			} catch (error) {
				errors.push(`Document ${String(row.id)}: ${friendlyDbError(error)}`);
			}
		}
		const visible = await stripFieldAccess({
			owner: collection,
			req: accessReq,
			docs: stripHiddenFields(docs, collection),
		});
		return json({ docs: visible, errors });
	} catch (error) {
		return respondDbError(error);
	}
};

export const DELETE: APIRoute = async ({ params, url, locals }) => {
	const col = params.col;
	const collection = getCollection(col ?? '');
	if (!collection || !col) return jsonError(`Unknown collection: ${col ?? ''}`, 404);

	const parsedWhere = parseWhere(url.searchParams);
	if ('error' in parsedWhere) return jsonError(parsedWhere.error, 400);

	try {
		const accessReq = buildAccessRequest(collection, locals.user, flexicmsConfig);
		await ensureSchema();

		const deleteResolution = await resolveAccess({
			owner: collection,
			operation: 'delete',
			req: accessReq,
		});
		if (deleteResolution === false) {
			return forbiddenResponse();
		}

		const effectiveWhere =
			deleteResolution === true ? parsedWhere.where : mergeWhere(parsedWhere.where, deleteResolution);
		const resolvedWhere = await resolveNestedWhere(col, effectiveWhere);
		if ('error' in resolvedWhere) return jsonError(resolvedWhere.error, 400);
		const docs: Record<string, unknown>[] = [];
		const errors: string[] = [];
		const rows = await getDb().list(col, { where: resolvedWhere.where });
		for (const row of rows) {
			try {
				const deleted = await getDb().delete(col, String(row.id));
				if (deleted) docs.push(deleted);
			} catch (error) {
				errors.push(`Document ${String(row.id)}: ${friendlyDbError(error)}`);
			}
		}
		const visible = await stripFieldAccess({
			owner: collection,
			req: accessReq,
			docs: stripHiddenFields(docs, collection),
		});
		return json({ docs: visible, errors });
	} catch (error) {
		return respondDbError(error);
	}
};