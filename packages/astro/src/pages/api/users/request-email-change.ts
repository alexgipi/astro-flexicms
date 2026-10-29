import { createHash, randomBytes } from 'node:crypto';
import type { APIRoute } from 'astro';
import { jsonError } from '@flexicms/core/api/errors';
import { ensureSchema, getDb } from '@flexicms/core/collections';
import { getFlexicms } from '@flexicms/core/local-api';

export const prerender = false;

const EMAIL_CHANGE_TOKEN_TTL_MS = 30 * 60 * 1000;

function hashToken(token: string): string {
	return createHash('sha256').update(token).digest('hex');
}

function isValidEmail(email: string): boolean {
	return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

async function clearPendingEmail(userId: string, user: Record<string, unknown>, req: Request) {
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
		req,
	});
}

export const POST: APIRoute = async ({ request, locals }) => {
	const user = locals.user;
	if (!user?.id) return jsonError('Debes iniciar sesión para cambiar tu correo.', 401);

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return jsonError('El body debe ser JSON válido.', 400);
	}
	if (!body || typeof body !== 'object' || Array.isArray(body)) {
		return jsonError('El body debe ser un objeto JSON.', 400);
	}

	const emailValue = (body as { email?: unknown }).email;
	const pendingEmail = typeof emailValue === 'string' ? emailValue.trim().toLowerCase() : '';
	if (!isValidEmail(pendingEmail)) return jsonError('Introduce un correo electrónico válido.', 400);

	const flexicms = getFlexicms();
	const db = getDb();
	const userId = String(user.id);
	try {
		await ensureSchema();
		const currentUser = await db.get('users', userId);
		if (!currentUser) return jsonError('No se encontró la cuenta.', 404);

		const currentEmail = String(currentUser.email ?? '').trim().toLowerCase();
		if (pendingEmail === currentEmail) {
			return jsonError('Ese ya es el correo de tu cuenta.', 400);
		}

		const duplicates = await db.list('users', {
			where: {
				and: [
					{ id: { not_equals: userId } },
					{
						or: [
							{ email: { equals: pendingEmail } },
							{ pendingEmail: { equals: pendingEmail } },
						],
					},
				],
			},
			limit: 1,
		});
		if (duplicates.length > 0) {
			return jsonError('Ese correo ya está asociado a otra cuenta.', 409);
		}

		const token = randomBytes(32).toString('base64url');
		const tokenHash = hashToken(token);
		const expiresAt = new Date(Date.now() + EMAIL_CHANGE_TOKEN_TTL_MS);
		await flexicms.update({
			collection: 'users',
			id: userId,
			data: {
				pendingEmail,
				emailChangeTokenHash: tokenHash,
				emailChangeExpiresAt: expiresAt,
			},
			overrideAccess: true,
			user,
			req: request,
		});

		const baseURL = (flexicms.config.serverURL || new URL(request.url).origin).replace(/\/+$/, '');
		const confirmationURL = `${baseURL}/auth/verify-email-change/${encodeURIComponent(token)}`;
		try {
			await flexicms.sendEmail({
				message: {
					to: pendingEmail,
					subject: 'Confirma tu nueva dirección de correo',
					text: `Confirma el cambio de correo de tu cuenta abriendo este enlace: ${confirmationURL}\nEl enlace caduca en 30 minutos. El correo de tu cuenta no cambiará hasta que lo confirmes.`,
					html: `<p>Hemos recibido una solicitud para cambiar el correo de tu cuenta.</p><p><a href="${confirmationURL}">Confirmar nueva dirección</a></p><p>El enlace caduca en 30 minutos. Tu correo actual seguirá activo hasta que confirmes esta dirección.</p>`,
				},
			});
		} catch (error) {
			try {
				const latest = await db.get('users', userId);
				if (latest?.emailChangeTokenHash === tokenHash) {
					await clearPendingEmail(userId, user, request);
				}
			} catch (cleanupError) {
				console.error('Failed to clear pending email change after delivery failure.', cleanupError);
			}
			console.error('Failed to send email change confirmation.', error);
			return jsonError('No se pudo enviar el correo de confirmación. Inténtalo de nuevo.', 500);
		}

		if (currentEmail) {
			try {
				await flexicms.sendEmail({
					message: {
						to: currentEmail,
						subject: 'Solicitud de cambio de correo',
						text: 'Se ha solicitado cambiar el correo de tu cuenta. El cambio no se aplicará hasta que se confirme la nueva dirección. Si no lo solicitaste, inicia sesión y revisa la seguridad de tu cuenta.',
						html: '<p>Se ha solicitado cambiar el correo de tu cuenta.</p><p>El cambio no se aplicará hasta que se confirme la nueva dirección. Si no lo solicitaste, inicia sesión y revisa la seguridad de tu cuenta.</p>',
					},
				});
			} catch (error) {
				console.error('Failed to send email change notification to the current address.', error);
			}
		}

		return new Response(
			JSON.stringify({
				message: 'Te hemos enviado un enlace de confirmación.',
				pendingEmail,
				expiresAt: expiresAt.toISOString(),
			}),
			{ status: 200, headers: { 'Content-Type': 'application/json' } },
		);
	} catch (error) {
		console.error('Failed to request email change.', error);
		return jsonError('No se pudo solicitar el cambio de correo.', 500);
	}
};
