import type { APIRoute } from 'astro';
import flexicmsConfig from '@flexicms/config';
import { getAdminUserCollection } from '@flexicms/core/collections';
import { createFirstUser } from '@flexicms/core/auth/first-user';
import { createHookContext } from '@flexicms/core/hooks/context';
import { getFlexicms } from '@flexicms/core/local-api';
import { handleLocalError } from '@flexicms/core/local-api/errors';
import { jsonError } from '@flexicms/core/api/errors';

export const prerender = false;

/**
 * first-user-setup R3.3/R4.1: creación server-side del primer usuario del
 * Admin. Vuelve a comprobar el estado vacío dentro de `createFirstUser` (la
 * comprobación del GET no es un control de seguridad) y usa el pipeline de auth
 * de FlexiCMS: validación, hooks y hash de contraseña. Es un endpoint acotado
 * al bootstrap: no amplía el CRUD genérico ni habilita registro público
 * (R4.3/R4.4).
 */
export const POST: APIRoute = async (context) => {
	const config = flexicmsConfig;
	const adminCol = getAdminUserCollection(config);
	// R1.4: sin colección de auth para el Admin, el bootstrap no existe.
	if (!adminCol) return jsonError('First user setup is not available.', 404);

	let data: Record<string, unknown>;
	try {
		data = (await context.request.json()) as Record<string, unknown>;
	} catch {
		return jsonError('Invalid JSON body.', 400);
	}

	try {
		const { verifyRequired } = await createFirstUser({
			config,
			data,
			req: context.request,
			context: createHookContext(),
		});
		return new Response(JSON.stringify({ message: 'ok', verifyRequired }), {
			status: 201,
			headers: { 'Content-Type': 'application/json' },
		});
	} catch (error) {
		// R3.4: los errores se formatean como el REST (`{ errors }`) sin revelar
		// secretos ni detalles internos de la base de datos.
		return handleLocalError({
			error,
			config,
			collection: adminCol,
			user: null,
			flexicms: getFlexicms(),
		});
	}
};
