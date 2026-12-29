import type { FlexicmsAPIContext } from './context';
import { getFlexicmsConfig } from '../collections';
import { getFlexicms } from '../local-api';
import { computePermissions } from '../access/permissions';
import { jsonResponse } from '../access/responses';

/**
 * Access Operation (docs/authentication/operations.md, spec local-api L23):
 * `/api/access` devuelve la reflexión de permisos del usuario de la request.
 * Acepta GET (paridad con la doc de Payload) y POST (paridad con el plan de
 * FlexiCMS). Sin usuario devuelve el mapa con todos los permisos denegados,
 * que es lo que el Admin necesita para ocultar recursos.
 *
 * El middleware ya resolvió `ctx.locals.user` contra la colección admin, así
 * que no hay una segunda resolución de token aquí.
 */
export async function accessOperation(ctx: FlexicmsAPIContext): Promise<Response> {
	const permissions = await computePermissions({
		config: getFlexicmsConfig(),
		user: ctx.locals.user ?? null,
		flexicms: getFlexicms(),
	});
	return jsonResponse(permissions);
}
