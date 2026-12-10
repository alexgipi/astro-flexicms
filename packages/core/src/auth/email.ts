import type { Collection, EmailMessage, FlexiCmsConfig } from '../flexi/types';
import type { OperationRequest } from '../local-api/types';
import { normalizeAuth } from './fields';

export function resolveServerURL(config: FlexiCmsConfig, req: OperationRequest | undefined): string {
	if (config.serverURL) return config.serverURL.replace(/\/+$/, '');
	// El req sintético/de hook no siempre es un Request HTTP completo.
	if (req && typeof (req as Request).url === 'string') {
		const url = new URL((req as Request).url);
		return `${url.origin}`;
	}
	return '';
}

/** Transporte plugable via adapter `config.email`; default de desarrollo: log a consola (D1). */
export async function sendEmail(config: FlexiCmsConfig, args: EmailMessage): Promise<void> {
	if (config.email) {
		await config.email.sendEmail(args);
		return;
	}
	console.log('[flexicms:email]', JSON.stringify({ to: args.to, subject: args.subject, html: args.html, text: args.text }));
}

export interface AuthEmailArgs {
	config: FlexiCmsConfig;
	collection: Collection;
	/** `req` de la operación (transactions R2.2): HTTP, hook o sintético. */
	req?: OperationRequest;
	user: Record<string, unknown>;
	token: string;
}

/** F2 — Email de verificación. */
export async function sendVerificationEmail(args: AuthEmailArgs): Promise<void> {
	const { config, collection, req, user, token } = args;
	const auth = normalizeAuth(collection.auth);
	if (!auth.verify) return;

	const email = String(user.email ?? '');
	if (!email) return;

	const base = resolveServerURL(config, req);
	const generateHTML = typeof auth.verify === 'object' && auth.verify.generateEmailHTML;
	const generateSubject = typeof auth.verify === 'object' && auth.verify.generateEmailSubject;

	const html =
		(generateHTML && generateHTML({ req: req as Request, token, user })) ||
		`Verifique su email haciendo clic en el siguiente enlace: <a href="${base}/admin/verify/${token}">${base}/admin/verify/${token}</a>`;

	const subject = (generateSubject && generateSubject({ req: req as Request, user })) || 'Verify your Email';

	await sendEmail(config, { to: email, subject, html });
}

/** F3 — Email de forgot-password (token de reset). */
export async function sendForgotPasswordEmail(args: AuthEmailArgs): Promise<void> {
	const { config, collection, req, user, token } = args;
	const auth = normalizeAuth(collection.auth);

	const email = String(user.email ?? '');
	if (!email) return;

	const base = resolveServerURL(config, req);
	const generateHTML = auth.forgotPassword.generateEmailHTML;
	const generateSubject = auth.forgotPassword.generateEmailSubject;

	const html =
		(generateHTML && generateHTML({ req: req as Request, token, user })) ||
		`Para restablecer su contraseña, haga clic en el siguiente enlace: <a href="${base}/admin/reset/${token}">${base}/admin/reset/${token}</a>`;

	const subject = (generateSubject && generateSubject({ req: req as Request, user })) || 'Reset Your Password';

	await sendEmail(config, { to: email, subject, html });
}