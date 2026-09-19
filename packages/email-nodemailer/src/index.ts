import nodemailer, {
	type SendMailOptions,
	type SMTPTransportOptions,
	type Transport,
	type Transporter,
} from 'nodemailer';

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

/**
 * Opciones de transporte del adapter de Nodemailer. Puede ser cualquier opción de SMTP,
 * una URL de conexión o un transporte plugin custom (ej. SendGrid).
 */
export type NodemailerTransportConfig = SMTPTransportOptions | Transport<any> | string;

export interface NodemailerAdapterOptions {
	defaultFromAddress: string;
	defaultFromName: string;
	/** Transporter ya creado por el usuario (`nodemailer.createTransport(...)`). */
	transport?: Transporter | Transport<any>;
	/** Objeto que configura el transporter que el adapter crea internamente. */
	transportOptions?: NodemailerTransportConfig;
}

/**
 * Crea un `EmailAdapter` de Nodemailer (B1). Sin `transport` ni `transportOptions` usa
 * el servicio de test de [ethereal.email](https://ethereal.email) (B4).
 */
export function nodemailerAdapter(options: NodemailerAdapterOptions): EmailAdapter {
	const { defaultFromAddress, defaultFromName, transport, transportOptions } = options;

	let transporter: Transporter | undefined;
	let etherealAccount: { user: string; pass: string; smtp: { host: string; port: number; secure: boolean } } | undefined;

	async function getTransporter(): Promise<Transporter> {
		if (transporter) return transporter;
		if (transport) {
			transporter =
				typeof (transport as Transporter).sendMail === 'function'
					? (transport as Transporter)
					: (nodemailer.createTransport(transport as Transport<any>) as Transporter);
			return transporter;
		}
		if (transportOptions) {
			transporter = nodemailer.createTransport(transportOptions) as Transporter;
			return transporter;
		}
		if (!etherealAccount) {
			const account = await nodemailer.createTestAccount();
			etherealAccount = account;
			console.log(
				'[flexicms:email] ethereal test account:',
				JSON.stringify({ user: account.user, pass: account.pass }),
			);
		}
		transporter = nodemailer.createTransport({
			host: etherealAccount.smtp.host,
			port: etherealAccount.smtp.port,
			secure: etherealAccount.smtp.secure,
			auth: { user: etherealAccount.user, pass: etherealAccount.pass },
		}) as Transporter;
		return transporter;
	}

	function composeFrom(message: EmailMessage): SendMailOptions['from'] {
		if (message.from) return message.from;
		return `${defaultFromName} <${defaultFromAddress}>`;
	}

	return {
		defaultFromAddress,
		defaultFromName,
		sendEmail: async (message) => {
			const tr = await getTransporter();
			const info = await tr.sendMail({
				from: composeFrom(message),
				to: message.to,
				cc: message.cc,
				bcc: message.bcc,
				replyTo: message.replyTo,
				subject: message.subject,
				html: message.html,
				text: message.text,
				attachments: message.attachments,
			});
			if (etherealAccount) {
				const preview = nodemailer.getTestMessageUrl(info);
				if (preview) console.log('[flexicms:email] ethereal preview:', preview);
			}
		},
	};
}