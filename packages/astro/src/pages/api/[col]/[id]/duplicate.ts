import flexicmsConfig from '@flexicms/config';
import { getCollection } from '@flexicms/core/collections';
import { getFlexicms } from '@flexicms/core/local-api/instance';
import { handleLocalError } from '@flexicms/core/local-api/errors';
import { createHookContext } from '@flexicms/core/hooks/context';
import { jsonError } from '@flexicms/core/api/errors';
import { localeParamsFromSearchParams } from '@flexicms/core/localization/rest';
import { parseDocumentID } from '@flexicms/core/custom-id';
import type { APIRoute } from 'astro';
import { getAdminCollectionLabels, getAdminI18nPageContext, LANGUAGE_KEY } from '../../../../i18n';

export const prerender = false;

const json = (data: unknown, status = 200): Response =>
	new Response(JSON.stringify(data), {
		status,
		headers: { 'Content-Type': 'application/json' },
	});

/**
 * R4/G4 — `POST /api/{col}/{id}/duplicate`: delega en `flexicms.duplicate`
 * (spec local-api L14). El pipeline —acceso `read` sobre el origen y `create`
 * sobre el resultante, hooks con `operation: 'duplicate'`, sufijo ` (Duplicated)`
 * en `slug`/`unique`/`useAsTitle` con reintentos— vive ya en la Local API; aquí
 * solo se resuelve la colección y se envuelve la respuesta en `{ message, doc }`.
 */
export const POST: APIRoute = async ({ params, url, locals, cookies }) => {
	const { col, id } = params;
	if (!col || !id) return jsonError('Missing parameters', 400);
	const collection = getCollection(col);
	if (!collection) return jsonError(`Unknown collection: ${col}`, 404);

	const hookContext = createHookContext();
	try {
		const flexicms = getFlexicms();
		const doc = await flexicms.duplicate({
			collection: col,
			id: parseDocumentID(collection, id),
			overrideAccess: false,
			user: locals.user,
			context: hookContext,
			...localeParamsFromSearchParams(url.searchParams),
		});
		const { language } = getAdminI18nPageContext(cookies.get(LANGUAGE_KEY)?.value, flexicmsConfig);
		const labels = getAdminCollectionLabels(collection, language, flexicmsConfig);
		return json({ message: `${labels.singular}: documento duplicado.`, doc }, 201);
	} catch (error) {
		return handleLocalError({
			error,
			config: flexicmsConfig,
			collection,
			user: locals.user,
			context: hookContext,
			flexicms: getFlexicms(),
		});
	}
};
