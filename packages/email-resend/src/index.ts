import { Resend } from 'resend';

/**
 * Contrato estructural de email, espejo de `src/lib/flexi/types.ts` (fuente de verdad:
 * `specs/email/spec.md`).
 */
export interface EmailAttachment {
	filename?: string;
	content?: Buffer | string;
	path?: string;
	contentType?: string;
	cid?: string;
}

export interface EmailMessage {
	to: string;
	subject: string;
	html?: string;
	text?: string;
	from?: string | { name: string; address: string };
	replyTo?: string;
	cc?: string;
	bcc?: string;
	attachments?: EmailAttachment[];
}

export interface EmailAdapter {
	defaultFromAddress: string;
	defaultFromName: string;
	sendEmail: (message: EmailMessage) => Promise<void>;
}

export interface ResendAdapterOptions {
	defaultFromAddress: string;
	defaultFromName: string;
	apiKey: string;
}

/**
 * Crea un `EmailAdapter` de Resend vía su REST API (C1–C2). Preferido en serverless por
 * ser más ligero que el adapter de Nodemailer.
 */
export function resendAdapter(options: ResendAdapterOptions): EmailAdapter {
	const { defaultFromAddress, defaultFromName, apiKey } = options;

	if (!apiKey || apiKey.trim() === '') {
		throw new Error('[flexicms:email-resend] ResendAdapter requiere una "apiKey"');
	}

	const client = new Resend(apiKey);

	function composeFrom(message: EmailMessage): string {
		if (typeof message.from === 'string') return message.from;
		if (message.from) return `${message.from.name} <${message.from.address}>`;
		return `${defaultFromName} <${defaultFromAddress}>`;
	}

	return {
		defaultFromAddress,
		defaultFromName,
		sendEmail: async (message) => {
			const payload = {
				from: composeFrom(message),
				to: message.to,
				subject: message.subject,
				replyTo: message.replyTo,
				cc: message.cc,
				bcc: message.bcc,
				attachments: message.attachments?.map((a) => ({
					filename: a.filename,
					content: a.content instanceof Buffer ? a.content.toString('base64') : a.content,
					path: a.path,
					contentType: a.contentType,
					contentId: a.cid,
				})),
				...(message.html !== undefined ? { html: message.html } : undefined),
				...(message.text !== undefined ? { text: message.text } : undefined),
			} as Parameters<Resend['emails']['send']>[0];

			const { error } = await client.emails.send(payload);
			if (error) {
				throw new Error(`[flexicms:email-resend] ${error.message}`, { cause: error });
			}
		},
	};
}