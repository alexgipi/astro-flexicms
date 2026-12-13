import type { APIRoute } from 'astro';
import { ensureLocksTable } from '@flexicms/core/locks/table';
import { runLockEndpoint, type LockEndpointResult } from '@flexicms/core/locks/endpoint';
import { getCollection } from '@flexicms/core/collections';
import { getFlexicms } from '@flexicms/core/local-api';
import { parseDocumentID } from '@flexicms/core/custom-id';
import { jsonError } from '@flexicms/core/api/errors';

/**
 * admin/locked-documents/spec R5 — ciclo del lock de un documento de
 * colección. Auth obligatoria (middleware de `/api/admin/*`), sin access
 * específico de locks: la sesión es la única fuente de identidad.
 *
 * - `GET  /api/admin/locks/{slug}/{id}` → `{ enabled, lock, ownedByMe }`
 * - `POST /api/admin/locks/{slug}/{id}` → adquiere/renueva; `{ takeOver: true }`
 *   transfiere un lock ajeno (Parse booleano estricto).
 * - `DELETE /api/admin/locks/{slug}/{id}` → libera solo si es el dueño.
 */
export const prerender = false;

function reply(result: LockEndpointResult): Response {
	return new Response(JSON.stringify(result.body), {
		status: result.status,
		headers: { 'Content-Type': 'application/json' },
	});
}

async function context(slug: string, id: string) {
	const flexicms = getFlexicms();
	const collection = getCollection(slug, flexicms.config);
	if (!collection) return { ok: false as const, error: jsonError(`Unknown collection: ${slug}`, 404) };
	await ensureLocksTable(flexicms.config.db);
	return { ok: true as const, flexicms, collection, docId: parseDocumentID(collection, id), db: flexicms.config.db };
}

export const GET: APIRoute = async ({ params, locals }) => {
	const { slug, id } = params;
	if (!slug || !id) return jsonError('Missing parameters', 400);
	const ctx = await context(slug, id);
	if (!ctx.ok) return ctx.error;
	return reply(await runLockEndpoint({
		db: ctx.db,
		owner: ctx.collection,
		docId: ctx.docId,
		user: locals.user ?? null,
		operation: 'get',
	}));
};

export const POST: APIRoute = async ({ params, locals, request, url }) => {
	const { slug, id } = params;
	if (!slug || !id) return jsonError('Missing parameters', 400);
	let takeOver = url.searchParams.get('takeOver') === 'true' ? true : undefined;
	if (url.searchParams.has('takeOver') && !['true', 'false'].includes(url.searchParams.get('takeOver') ?? '')) {
		return jsonError('takeOver debe ser boolean', 400);
	}
	if ((request.headers.get('content-type') ?? '').toLowerCase().includes('application/json')) {
		const body: unknown = await request.json().catch(() => null);
		if (body && typeof body === 'object' && !Array.isArray(body)) {
			const value = (body as Record<string, unknown>).takeOver;
			if (value !== undefined) {
				if (typeof value !== 'boolean') return jsonError('takeOver debe ser boolean', 400);
				takeOver = value;
			}
		} else if (body !== null) {
			return jsonError('El body debe ser un objeto JSON', 400);
		}
	}
	const ctx = await context(slug, id);
	if (!ctx.ok) return ctx.error;
	return reply(await runLockEndpoint({
		db: ctx.db,
		owner: ctx.collection,
		docId: ctx.docId,
		user: locals.user ?? null,
		operation: 'acquire',
		takeOver,
	}));
};

export const DELETE: APIRoute = async ({ params, locals }) => {
	const { slug, id } = params;
	if (!slug || !id) return jsonError('Missing parameters', 400);
	const ctx = await context(slug, id);
	if (!ctx.ok) return ctx.error;
	return reply(await runLockEndpoint({
		db: ctx.db,
		owner: ctx.collection,
		docId: ctx.docId,
		user: locals.user ?? null,
		operation: 'release',
	}));
};
