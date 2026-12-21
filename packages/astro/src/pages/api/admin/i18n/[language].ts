import type { APIRoute } from 'astro';
import flexicmsConfig from '@flexicms/config';
import { jsonError } from '@flexicms/core/api/errors';
import { getAdminI18nLanguageResources } from '../../../../i18n';

/**
 * Diccionario de un idioma del Admin para el cambio de idioma bajo demanda:
 * el layout solo incrusta el idioma activo y el fallback; al cambiar a otro
 * idioma habilitado el cliente pide su diccionario aquí.
 */
export const prerender = false;

export const GET: APIRoute = async ({ params, locals }) => {
	if (!locals.user) return jsonError('Se requiere una sesión de Admin', 401);
	const language = params.language;
	if (!language) return jsonError('Idioma no encontrado', 404);
	const resources = getAdminI18nLanguageResources(language, flexicmsConfig);
	if (!resources) return jsonError(`Idioma no habilitado: ${language}`, 404);
	return new Response(JSON.stringify({ language, resources }), {
		status: 200,
		headers: {
			'Content-Type': 'application/json; charset=utf-8',
			'Cache-Control': 'private, max-age=300',
		},
	});
};
