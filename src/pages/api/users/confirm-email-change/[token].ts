import { createHash } from 'node:crypto';
import type { APIRoute } from 'astro';
import { jsonError } from '../../../../lib/api/errors';
import { ensureSchema, getCollection, getDb } from '../../../../lib/collections';
import { clearTokenCookie } from '../../../../lib/auth/cookies';
import { normalizeAuth } from '../../../../lib/auth/fields';
import { deleteSessionsForUser } from '../../../../lib/auth/sessions';
import { getFlexicms } from '../../../../lib/local-api';

export const prerender = false;

function hashToken(token: string): string {
	return createHash('sha256').update(token).digest('hex');
}

function isValidEmail(email: string): boolean {
	return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

async function clearPendingEmail(
	userId: string,
	user: Record<string, unknown> | null,
	request: Request,
): Promise<void> {
	await getFlexicms().update({
		collection: 'users',
		id: userId,
		data: {
			pendingEmail: null,
			emailChangeTokenHash: null,
			emailChangeExpiresAt: null,
		},
		overrideAccess: true,
		user,
		req: request,
	});
}

export const POST: APIRoute = async ({ params, request, locals }) => {
	const token = params.token ?? '';
	if (!token) return jsonError('El enlace de confirmación no es válido.', 400);

	const collection = getCollection('users');
	if (!collection?.auth) return jsonError('La autenticación de usuarios no está configurada.', 404);

	try {
		await ensureSchema();
		const db = getDb();
		const tokenHash = hashToken(token);
		const matches = await db.list('users', {
			where: { emailChangeTokenHash: { equals: tokenHash } },
			limit: 1,
		});
		const account = matches[0];
		if (!account) return jsonError('El enlace de confirmación no es válido o ya se ha usado.', 400);

		const userId = String(account.id);
		const pendingEmail = typeof account.pendingEmail === 'string'
			? account.pendingEmail.trim().toLowerCase()
			: '';
		const expiresAt = new Date(account.emailChangeExpiresAt as string | Date).getTime();
		if (!isValidEmail(pendingEmail) || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
			try {
				await clearPendingEmail(userId, locals.user ?? null, request);
			} catch (error) {
				console.error('Failed to clear expired email change request.', error);
			}
			return jsonError('El enlace de confirmación ha caducado. Solicita otro desde tu perfil.', 400);
		}

		const duplicates = await db.list('users', {
			where: {
				and: [
					{ id: { not_equals: userId } },
					{ email: { equals: pendingEmail } },
				],
			},
			limit: 1,
		});
		if (duplicates.length > 0) {
			await clearPendingEmail(userId, locals.user ?? null, request);
			return jsonError('Ese correo ya está asociado a otra cuenta. Solicita otro cambio.', 409);
		}

		const flexicms = getFlexicms();
		const oldEmail = String(account.email ?? '').trim().toLowerCase();
		try {
			await flexicms.update({
				collection: 'users',
				id: userId,
				data: {
					email: pendingEmail,
					pendingEmail: null,
					emailChangeTokenHash: null,
					emailChangeExpiresAt: null,
				},
				overrideAccess: true,
				user: locals.user ?? null,
				req: request,
			});
		} catch (error) {
			console.error('Failed to apply confirmed email change.', error);
			try {
				await clearPendingEmail(userId, locals.user ?? null, request);
			} catch (cleanupError) {
				console.error('Failed to clear an unapplied email change.', cleanupError);
			}
			return jsonError('No se pudo aplicar el cambio. Solicita otro enlace e inténtalo de nuevo.', 409);
		}

		const auth = normalizeAuth(collection.auth);
		if (auth.useSessions) await deleteSessionsForUser(db, 'users', userId);

		if (oldEmail && oldEmail !== pendingEmail) {
			try {
				await flexicms.sendEmail({
					message: {
						to: oldEmail,
						subject: 'El correo de tu cuenta ha cambiado',
						text: 'Se ha confirmado un cambio en el correo de tu cuenta. Si no lo solicitaste, contacta con soporte.',
						html: '<p>Se ha confirmado un cambio en el correo de tu cuenta.</p><p>Si no lo solicitaste, contacta con soporte.</p>',
					},
				});
			} catch (error) {
				console.error('Failed to notify the previous email address.', error);
			}
		}

		const response = new Response(
			JSON.stringify({ message: 'Correo electrónico actualizado. Inicia sesión de nuevo.' }),
			{ status: 200, headers: { 'Content-Type': 'application/json' } },
		);
		if (String(locals.user?.id ?? '') === userId) {
			clearTokenCookie(response.headers, { ...auth.cookies });
		}
		return response;
	} catch (error) {
		console.error('Failed to confirm email change.', error);
		return jsonError('No se pudo confirmar el cambio de correo.', 500);
	}
};
