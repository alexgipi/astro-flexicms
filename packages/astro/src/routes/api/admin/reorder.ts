import type { APIRoute } from 'astro';
const flexicmsConfig = (globalThis as any).__flexicmsConfig;
import { buildAccessRequest, resolveAccess } from '@flexicms/core/access';
import { jsonError } from '@flexicms/core/api/errors';
import { createHookContext } from '@flexicms/core/hooks/context';
import { getCollection as getRawCollection, findFieldByPath } from '@flexicms/core/flexi/config-helpers';
import type { Collection, JoinFieldType } from '@flexicms/core/flexi/types';
import type { Where } from '@flexicms/db';
import { getFlexicms } from '@flexicms/core/local-api';
import { updateOrderOperation } from '@flexicms/core/local-api/operations';
import { handleLocalError } from '@flexicms/core/local-api/errors';
import { ensureOrderBackfill, generateKeyBetween, getJoinOrderFieldName } from '@flexicms/core/orderable';
import { normalizeVersionsConfig } from '@flexicms/core/versions/config';
import { matchesAccessWhere } from '@flexicms/core/versions/access';

export const prerender = false;

type Input = {
	kind: 'collection' | 'join';
	collection?: string;
	ownerCollection?: string;
	ownerId?: string;
	fieldPath?: string;
	id: string;
	anchorId: string;
	position: 'before' | 'after';
};

type Row = Record<string, unknown>;

function record(value: unknown): Row | undefined {
	return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Row : undefined;
}

function pathValue(value: Row, path: string): unknown {
	return path.split('.').filter(Boolean).reduce<unknown>((current, part) => {
		if (!current || typeof current !== 'object' || Array.isArray(current)) return undefined;
		return (current as Row)[part];
	}, value);
}

function relationID(value: unknown, ownerSlug: string, relationTo: string | string[]): string | undefined {
	if (Array.isArray(relationTo)) {
		if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
		const ref = value as Row;
		if (ref.relationTo !== ownerSlug) return undefined;
		const id = ref.value;
		if (typeof id === 'string' || typeof id === 'number') return String(id);
		if (id && typeof id === 'object' && (id as Row).id !== undefined) return String((id as Row).id);
		return undefined;
	}
	if (typeof value === 'string' || typeof value === 'number') return String(value);
	if (value && typeof value === 'object' && !Array.isArray(value)) {
		const ref = value as Row;
		const id = ref.id ?? ref.value;
		if (typeof id === 'string' || typeof id === 'number') return String(id);
	}
	return undefined;
}

async function canUpdateDocument(args: {
	collection: Collection;
	id: string;
	user: Row | null;
	context: ReturnType<typeof createHookContext>;
	req: Request;
}): Promise<Row> {
	const flexicms = getFlexicms();
	const draft = normalizeVersionsConfig(args.collection, 'collection').drafts.enabled;
	const doc = await flexicms.findByID({
		collection: args.collection.slug,
		id: args.id,
		draft,
		depth: 0,
		joins: false,
		user: args.user,
		context: args.context,
		req: args.req,
		overrideAccess: false,
		showHiddenFields: true,
	});
	if (!doc) throw new Error('Documento fuera del scope o no disponible.');
	const req = buildAccessRequest(args.collection, args.user, flexicmsConfig, args.context, flexicms);
	const access = await resolveAccess({ owner: args.collection, operation: 'update', req, id: args.id, doc });
	if (access === false) throw Object.assign(new Error('No tienes permiso para reordenar este documento.'), { status: 403 });
	if (access !== true) {
		const matching = await flexicms.find({
			collection: args.collection.slug,
			draft,
			where: { and: [{ id: { equals: args.id } }, access] },
			limit: 1,
			pagination: false,
			depth: 0,
			joins: false,
			user: args.user,
			context: args.context,
			req: args.req,
			overrideAccess: false,
		});
		if (matching.docs.length === 0) throw new Error('Documento fuera del scope o no disponible.');
	}
	return doc as Row;
}

async function orderedRows(args: {
	collection: Collection;
	field: string;
	where?: Where;
	user: Row | null;
	context: ReturnType<typeof createHookContext>;
	req: Request;
}): Promise<Row[]> {
	const result = await getFlexicms().find({
		collection: args.collection.slug,
		...(args.where ? { where: args.where } : {}),
		sort: [{ field: args.field, direction: 'asc' }, { field: 'id', direction: 'asc' }],
		limit: 0,
		pagination: false,
		depth: 0,
		joins: false,
		user: args.user,
		context: args.context,
		req: args.req,
		overrideAccess: false,
		showHiddenFields: true,
	});
	return result.docs as Row[];
}

async function reorder(input: Input, user: Row | null, req: Request): Promise<Response> {
	const flexicms = getFlexicms();
	const context = createHookContext();
	let target: Collection;
	let fieldName: string;
	let where: Where | undefined;
	let join: JoinFieldType | undefined;
	let owner: Collection | undefined;
	let parent: Row | undefined;

	if (input.kind === 'collection') {
		const slug = input.collection ?? '';
		const configured = getRawCollection(flexicmsConfig, slug);
		if (!configured) return jsonError('No se encontró la colección.', 404);
		if (!configured.orderable) return jsonError('La colección no tiene orden manual habilitado.', 400);
		if (configured.defaultSort) return jsonError('El sort configurado desactiva el reordenamiento manual.', 400);
		target = configured;
		fieldName = '_order';
	} else {
		const ownerSlug = input.ownerCollection ?? '';
		const fieldPath = input.fieldPath ?? '';
		owner = getRawCollection(flexicmsConfig, ownerSlug);
		if (!owner || !input.ownerId || !fieldPath) return jsonError('Contexto del Join inválido.', 400);
		const candidate = findFieldByPath(owner.fields, fieldPath.split('.'));
		if (!candidate || candidate.type !== 'join' || candidate.orderable !== true) return jsonError('El Join no permite reordenar.', 400);
		join = candidate;
		if (join.defaultSort) return jsonError('El sort configurado desactiva el reordenamiento manual.', 400);
		target = getRawCollection(flexicmsConfig, join.collection)!;
		if (!target) return jsonError('No se encontró la colección destino.', 404);
		const parentDoc = await flexicms.findByID({
			collection: owner.slug,
			id: input.ownerId,
			draft: normalizeVersionsConfig(owner, 'collection').drafts.enabled,
			depth: 0,
			joins: false,
			user,
			context,
			req,
			overrideAccess: false,
		});
		if (!parentDoc) return jsonError('No se encontró el documento padre del Join.', 404);
		parent = parentDoc as Row;
		const ownerReq = buildAccessRequest(owner, user, flexicmsConfig, context, flexicms);
		const ownerAccess = await resolveAccess({ owner, operation: 'update', req: ownerReq, id: input.ownerId, doc: parent });
		if (ownerAccess === false) return jsonError('No tienes permiso para reordenar este Join.', 403);
		if (ownerAccess !== true && !matchesAccessWhere(parent, ownerAccess)) return jsonError('No tienes permiso para reordenar este Join.', 403);
		const fieldAccess = await resolveAccess({ owner: join, operation: 'update', req: ownerReq, siblingData: parent, id: input.ownerId, doc: parent });
		if (fieldAccess !== true) return jsonError('No tienes permiso para reordenar este Join.', 403);
		const onField = findFieldByPath(target.fields, join.on.split('.'));
		if (!onField || !['relationship', 'upload'].includes(onField.type) || onField.hasMany === true) {
			return jsonError('La relación configurada para este Join no es singular.', 400);
		}
		const parentID = String(input.ownerId);
		const canQueryScope = !join.on.includes('.') && !Array.isArray(onField.relationTo);
		where = canQueryScope ? { [join.on]: { equals: parentID } } : undefined;
		fieldName = getJoinOrderFieldName(owner.slug, fieldPath);
		const filteredTargetRows = await orderedRows({
			collection: target,
			field: fieldName,
			where: join.where && where ? { and: [where, join.where] } : join.where ?? where,
			user,
			context,
			req,
		});
		const visible = filteredTargetRows.filter((row) => relationID(pathValue(row, join!.on), owner!.slug, onField.relationTo ?? '') === parentID);
		if (!visible.some((row) => String(row.id) === input.id) || !visible.some((row) => String(row.id) === input.anchorId)) {
			return jsonError('Documento o anchor fuera del scope visible del Join.', 409);
		}
		// Se confirma la relación por su valor persistido, no solo por el filtro recibido.
		if (!visible.every((row) => relationID(pathValue(row, join!.on), owner!.slug, onField.relationTo ?? '') === parentID)) {
			return jsonError('La relación del Join cambió; vuelve a cargar e inténtalo de nuevo.', 409);
		}
	}

	const definition = input.kind === 'collection'
		? { collection: target.slug, field: fieldName, defaultSort: target.defaultSort }
		: {
			collection: target.slug,
			field: fieldName,
			ownerSlug: owner!.slug,
			joinPath: input.fieldPath,
			on: join!.on,
			defaultSort: join!.defaultSort,
		};
	try {
		await ensureOrderBackfill({ db: flexicms.config.db, config: flexicms.config, definition, ...(input.kind === 'join' ? { parentId: input.ownerId } : {}) });
		const loadedRows = await orderedRows({ collection: target, field: fieldName, where, user, context, req });
		const rows = join && owner && input.ownerId
			? loadedRows.filter((row) => {
				const onField = findFieldByPath(target.fields, join!.on.split('.'));
				return Boolean(onField && relationID(pathValue(row, join!.on), owner!.slug, onField.relationTo ?? '') === input.ownerId);
			})
			: loadedRows;
		const moved = rows.find((row) => String(row.id) === input.id);
		if (!moved || !rows.some((row) => String(row.id) === input.anchorId) || input.id === input.anchorId) {
			return jsonError('El documento o anchor cambió de scope; vuelve a cargar e inténtalo de nuevo.', 409);
		}
		await canUpdateDocument({ collection: target, id: input.id, user, context, req });

		const rest = rows.filter((row) => String(row.id) !== input.id);
		const anchorIndex = rest.findIndex((row) => String(row.id) === input.anchorId);
		if (anchorIndex < 0) return jsonError('El anchor cambió de scope; vuelve a cargar e inténtalo de nuevo.', 409);
		const left = input.position === 'before' ? rest[anchorIndex - 1] : rest[anchorIndex];
		const right = input.position === 'before' ? rest[anchorIndex] : rest[anchorIndex + 1];
		const freshMoved = await flexicms.config.db.get(target.slug, input.id);
		const freshAnchor = await flexicms.config.db.get(target.slug, input.anchorId);
		const freshLeft = left ? await flexicms.config.db.get(target.slug, String(left.id)) : null;
		const freshRight = right ? await flexicms.config.db.get(target.slug, String(right.id)) : null;
		if (!freshMoved || !freshAnchor || freshMoved[fieldName] !== moved[fieldName] ||
			(left && (!freshLeft || freshLeft[fieldName] !== left[fieldName])) ||
			(right && (!freshRight || freshRight[fieldName] !== right[fieldName]))) {
			return jsonError('El orden cambió durante la operación; vuelve a cargar e inténtalo de nuevo.', 409);
		}
		if (join && owner && input.ownerId) {
			const onField = findFieldByPath(target.fields, join.on.split('.'));
			if (!onField || relationID(pathValue(freshMoved, join.on), owner.slug, onField.relationTo ?? '') !== input.ownerId ||
				relationID(pathValue(freshAnchor, join.on), owner.slug, onField.relationTo ?? '') !== input.ownerId) {
				return jsonError('El documento o anchor cambió de scope; vuelve a cargar e inténtalo de nuevo.', 409);
			}
		}
		let key: string;
		try {
			key = generateKeyBetween((freshLeft?.[fieldName] as string | undefined) ?? null, (freshRight?.[fieldName] as string | undefined) ?? null);
		} catch {
			return jsonError('El orden cambió durante la operación; vuelve a cargar e inténtalo de nuevo.', 409);
		}
		await updateOrderOperation(flexicms, {
			collection: target.slug,
			id: input.id,
			data: { [fieldName]: key },
			user,
			context,
			req,
			overrideAccess: false,
		});
		return new Response(JSON.stringify({ ok: true }), { headers: { 'Content-Type': 'application/json' } });
	} catch (error) {
		const status = typeof error === 'object' && error !== null && 'status' in error ? Number((error as { status: unknown }).status) : 500;
		if (status === 403) return jsonError(error instanceof Error ? error.message : 'No tienes permiso para reordenar.', 403);
		return handleLocalError({ error, config: flexicmsConfig, collection: target, user, context, flexicms });
	}
}

export const POST: APIRoute = async ({ request, locals }) => {
	let raw: unknown;
	try {
		raw = await request.json();
	} catch {
		return jsonError('Invalid JSON body', 400);
	}
	const body = record(raw);
	if (!body || (body.kind !== 'collection' && body.kind !== 'join') ||
		typeof body.id !== 'string' || typeof body.anchorId !== 'string' ||
		(body.position !== 'before' && body.position !== 'after')) {
		return jsonError('Solicitud de reorden inválida.', 400);
	}
	return reorder(body as unknown as Input, locals.user ?? null, request);
};
