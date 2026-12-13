import type { APIRoute } from 'astro';
import { ensureLocksTable } from '@flexicms/core/locks/table';
import { runLockEndpoint, type LockEndpointResult } from '@flexicms/core/locks/endpoint';
import { getGlobal } from '@flexicms/core/collections';
import { getFlexicms } from '@flexicms/core/local-api';
import { jsonError } from '@flexicms/core/api/errors';

/** admin/locked-documents/spec R5 — ciclo del lock de un global (`docId: null`). */
export const prerender = false;

function reply(result: LockEndpointResult): Response {
	return new Response(JSON.stringify(result.body), {
		status: result.status,
		headers: { 'Content-Type': 'application/json' },
	});
}

async function context(slug: string) {
	const global = getGlobal(slug);
	if (!global) return { ok: false as const, error: jsonError(`Unknown global: ${slug}`, 404) };
	const flexicms = getFlexicms();
	await ensureLocksTable(flexicms.config.db);
	return { ok: true as const, global, db: flexicms.config.db };
}

export const GET: APIRoute = async ({ params, locals }) => {
	const slug = params.slug;
	if (!slug) return jsonError('Missing parameters', 400);
	const ctx = await context(slug);
	if (!ctx.ok) return ctx.error;
	return reply(await runLockEndpoint({
		db: ctx.db,
		owner: ctx.global,
		docId: null,
		user: locals.user ?? null,
		operation: 'get',
	}));
};

export const POST: APIRoute = async ({ params, locals, request, url }) => {
	const slug = params.slug;
	if (!slug) return jsonError('Missing parameters', 400);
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
	const ctx = await context(slug);
	if (!ctx.ok) return ctx.error;
	return reply(await runLockEndpoint({
		db: ctx.db,
		owner: ctx.global,
		docId: null,
		user: locals.user ?? null,
		operation: 'acquire',
		takeOver,
	}));
};

export const DELETE: APIRoute = async ({ params, locals }) => {
	const slug = params.slug;
	if (!slug) return jsonError('Missing parameters', 400);
	const ctx = await context(slug);
	if (!ctx.ok) return ctx.error;
	return reply(await runLockEndpoint({
		db: ctx.db,
		owner: ctx.global,
		docId: null,
		user: locals.user ?? null,
		operation: 'release',
	}));
};
