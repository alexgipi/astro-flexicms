import type { APIRoute } from 'astro';
const flexicmsConfig = (globalThis as any).__flexicmsConfig;
import { createHookContext } from '@flexicms/core/hooks/context';
import { getFlexicms } from '@flexicms/core/local-api';
import { handleLocalError } from '@flexicms/core/local-api/errors';
import { jsonError } from '@flexicms/core/api/errors';
import { loadVariantOptionGroups } from '@flexicms/core/commerce/variant-option-groups';

export const prerender = false;

const json = (data: unknown, status = 200): Response => new Response(JSON.stringify(data), {
	status,
	headers: { 'Content-Type': 'application/json' },
});

export const POST: APIRoute = async ({ request, locals }) => {
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return jsonError('Invalid JSON body', 400);
	}
	if (!body || typeof body !== 'object' || Array.isArray(body)) {
		return jsonError('El body debe ser un objeto JSON', 400);
	}
	const productID = (body as Record<string, unknown>).productID;
	if ((typeof productID !== 'string' && typeof productID !== 'number') || String(productID).trim() === '') {
		return jsonError('Indica el ID del producto', 400);
	}

	const user = locals.user ?? null;
	const flexicms = getFlexicms();
	const context = createHookContext();
	try {
		const result = await loadVariantOptionGroups({
			flexicms,
			productID: String(productID),
			user,
			context,
			req: request,
		});
		return json(result);
	} catch (error) {
		return handleLocalError({ error, config: flexicmsConfig, user, context, flexicms });
	}
};
