import flexicmsConfig from '../../../../../flexicms.config';
import { ensureSchema, findInvalidRelations, getCollection, getDb } from '../../../../lib/collections';
import { resolveNestedWhere } from '../../../../lib/nested-where';
import { randomUUID } from 'node:crypto';
import type { APIRoute } from 'astro';
import { forbiddenResponse, jsonError, notFoundResponse } from '../../../../lib/api/errors';
import { respondDbError } from '../../../../lib/db/errors';
import {
	buildAccessRequest,
	filterFieldsByAccess,
	mergeWhere,
	resolveAccess,
} from '../../../../lib/access';

export const prerender = false;

const json = (data: unknown, status = 200): Response =>
	new Response(JSON.stringify(data), {
		status,
		headers: { 'Content-Type': 'application/json' },
	});

const slugify = (value: string): string =>
	value
		.toLowerCase()
		.replace(/[^a-z0-9\s-]/g, '')
		.replace(/[\s_]+/g, '-')
		.replace(/-{2,}/g, '-')
		.replace(/^-+|-+$/g, '');

function suffixFields(collection: {
	fields: { name: string; type: string; unique?: boolean }[];
	admin?: { useAsTitle?: string };
}): { name: string; isSlug: boolean }[] {
	const seen = new Set<string>();
	const fields: { name: string; isSlug: boolean }[] = [];
	for (const field of collection.fields) {
		if (field.type !== 'slug' && !field.unique) continue;
		fields.push({ name: field.name, isSlug: field.type === 'slug' });
		seen.add(field.name);
	}
	if (collection.admin?.useAsTitle && !seen.has(collection.admin.useAsTitle)) {
		fields.push({ name: collection.admin.useAsTitle, isSlug: false });
	}
	return fields;
}

const suffixFor = (attempt: number): string =>
	attempt === 1 ? ' (Duplicated)' : ` (Duplicated ${attempt})`;

async function collides(
	table: string,
	fields: string[],
	candidate: Record<string, unknown>,
): Promise<boolean> {
	for (const field of fields) {
		const value = candidate[field];
		if (typeof value !== 'string' || value.trim().length === 0) continue;
		const count = await getDb().count(table, { [field]: { equals: value } });
		if (count > 0) return true;
	}
	return false;
}

export const POST: APIRoute = async ({ params, locals }) => {
	const { col, id } = params;
	if (!col || !id) return jsonError('Missing parameters', 400);
	const collection = getCollection(col);
	if (!collection) return jsonError(`Unknown collection: ${col}`, 404);

	try {
		const accessReq = buildAccessRequest(collection, locals.user, flexicmsConfig);
		await ensureSchema();

		const readResolution = await resolveAccess({ owner: collection, operation: 'read', req: accessReq, id });
		if (readResolution === false) return forbiddenResponse();

		const row = await getDb().get(col, id);
		if (!row) return jsonError('Not found', 404);
		if (readResolution !== true) {
			const constrained = await resolveNestedWhere(col, mergeWhere({ id: { equals: id } }, readResolution));
			if ('error' in constrained) return jsonError(constrained.error, 400);
			const matches = await getDb().list(col, { where: constrained.where, limit: 1 });
			if (!matches[0]) return notFoundResponse();
		}

		const base: Record<string, unknown> = { ...row };
		delete base.id;
		delete base.createdAt;
		delete base.updatedAt;

		const fields = suffixFields(collection);

		for (let attempt = 1; attempt <= 10; attempt++) {
			const candidate: Record<string, unknown> = { ...base };
			let modified = false;
			for (const { name, isSlug } of fields) {
				const value = candidate[name];
				if (typeof value === 'string' && value.trim().length > 0) {
					candidate[name] = isSlug
						? slugify(`${value}${suffixFor(attempt)}`)
						: `${value}${suffixFor(attempt)}`;
					modified = true;
				}
			}

			const fieldNames = fields.map((f) => f.name);
			if (!modified || !(await collides(col, fieldNames, candidate))) {
				const filtered = await filterFieldsByAccess({
					owner: collection,
					operation: 'create',
					req: accessReq,
					body: candidate,
				});
				const data = { id: randomUUID(), ...filtered };
				const createResolution = await resolveAccess({
					owner: collection,
					operation: 'create',
					req: accessReq,
					data,
				});
				if (createResolution !== true) {
					return forbiddenResponse();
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
				return json({ message: `${collection.label}: documento duplicado.`, doc }, 201);
			}
		}

		return jsonError(
			`No se pudo duplicar el documento: los valores generados colisionan con documentos existentes`,
			409,
		);
	} catch (error) {
		return respondDbError(error);
	}
};