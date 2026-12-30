import type {
	AuthStrategy,
	Collection,
	CollectionAuthConfig,
	CollectionField,
	CookieAuthConfig,
	FlexiCmsConfig,
	ForgotPasswordAuthConfig,
	Global,
	PasswordHashingConfig,
	RefreshTokensAuthConfig,
} from '../flexi/types';
import { hashPassword, resolveCollectionPasswordHashing } from './password';
import { isLayoutField, flattenContainerFields } from '../layout';

/** Campos internos que nunca se devuelven en ninguna respuesta de la API (B7). */
export const AUTH_HIDDEN_FIELDS = [
	'password',
	'apiKey',
	'apiKeyIndex',
	'_verificationToken',
	'loginAttempts',
	'lockUntil',
] as const;

/** Campos internos que no se pueden setear libremente vía CRUD general (B7). */
export const AUTH_WRITE_PROTECTED_FIELDS = [
	'password',
	'loginAttempts',
	'lockUntil',
	'_verified',
	'_verificationToken',
	'enableAPIKey',
	'apiKey',
	'apiKeyIndex',
] as const;

export type NormalizedLoginWithUsername = {
	enabled: boolean;
	allowEmailLogin: boolean;
	requireEmail: boolean;
};

export type NormalizedVerify = boolean | {
	generateEmailHTML?: (args: { req: Request; token: string; user: Record<string, unknown> }) => string;
	generateEmailSubject?: (args: { req: Request; user: Record<string, unknown> }) => string;
};

export interface NormalizedAuth {
	tokenExpiration: number;
	verify: NormalizedVerify;
	maxLoginAttempts: number;
	lockTime: number;
	cookies: CookieAuthConfig;
	depth: number;
	disableLocalStrategy: boolean;
	loginWithUsername: NormalizedLoginWithUsername;
	removeTokenFromResponses: boolean;
	strategies: AuthStrategy[];
	useAPIKey: boolean;
	useSessions: boolean;
	/** Normalizado: `false` o `{ expiration }` en segundos (RT3). */
	refreshTokens: false | { expiration: number };
	passwordHashing: PasswordHashingConfig | undefined;
	forgotPassword: {
		expiration: number;
		generateEmailHTML?: ForgotPasswordAuthConfig['generateEmailHTML'];
		generateEmailSubject?: ForgotPasswordAuthConfig['generateEmailSubject'];
	};
}

export const DEFAULT_TOKEN_EXPIRATION = 7200;
export const DEFAULT_MAX_LOGIN_ATTEMPTS = 5;
export const DEFAULT_LOCK_TIME = 600_000;
export const DEFAULT_AUTH_DEPTH = 0;
export const DEFAULT_FORGOT_PASSWORD_EXPIRATION = 10 * 60 * 1000;
/** 30 días en segundos (RT1). */
export const DEFAULT_REFRESH_TOKEN_EXPIRATION = 2_592_000;

/** Normaliza `auth.refreshTokens` (RT3): `false` o `{ expiration }`. */
export function normalizeRefreshTokens(
	value: boolean | RefreshTokensAuthConfig | undefined,
): false | { expiration: number } {
	if (value === true) return { expiration: DEFAULT_REFRESH_TOKEN_EXPIRATION };
	if (value && typeof value === 'object' && !Array.isArray(value)) {
		const expiration = (value as RefreshTokensAuthConfig).expiration;
		return {
			expiration:
				typeof expiration === 'number' ? expiration : DEFAULT_REFRESH_TOKEN_EXPIRATION,
		};
	}
	return false;
}

/** Expiración configurada de refresh tokens o default 30 días (RT1/RT8/RT28). */
export function getRefreshTokenExpiration(
	auth:
		| Pick<NormalizedAuth, 'refreshTokens'>
		| Collection['auth']
		| undefined,
): number {
	if (!auth || typeof auth !== 'object') return DEFAULT_REFRESH_TOKEN_EXPIRATION;
	const value = (auth as { refreshTokens?: unknown }).refreshTokens;
	if (value && typeof value === 'object' && !Array.isArray(value)) {
		const expiration = (value as { expiration?: unknown }).expiration;
		if (typeof expiration === 'number') return expiration;
	}
	return DEFAULT_REFRESH_TOKEN_EXPIRATION;
}

export function hasAuth(collection: Collection | undefined): boolean {
	return Boolean(collection?.auth);
}

export function normalizeAuth(auth: Collection['auth']): NormalizedAuth {
	const raw =
		auth && typeof auth === 'object' ? auth : ({} as CollectionAuthConfig);
	const loginWithUsername =
		typeof auth === 'object' && typeof raw.loginWithUsername === 'object'
			? raw.loginWithUsername
			: {};
	return {
		tokenExpiration:
			raw.tokenExpiration !== undefined ? raw.tokenExpiration : DEFAULT_TOKEN_EXPIRATION,
		verify:
			typeof auth === 'object'
				? typeof raw.verify === 'object'
					? raw.verify
					: raw.verify === true
				: false,
		maxLoginAttempts:
			raw.maxLoginAttempts !== undefined ? raw.maxLoginAttempts : DEFAULT_MAX_LOGIN_ATTEMPTS,
		lockTime: raw.lockTime !== undefined ? raw.lockTime : DEFAULT_LOCK_TIME,
		cookies: typeof raw.cookies === 'object' && raw.cookies !== null ? raw.cookies : {},
		depth: raw.depth !== undefined ? raw.depth : DEFAULT_AUTH_DEPTH,
		disableLocalStrategy: raw.disableLocalStrategy === true,
		loginWithUsername: {
			enabled: typeof auth === 'object' && raw.loginWithUsername !== undefined,
			allowEmailLogin: loginWithUsername.allowEmailLogin === true,
			requireEmail: loginWithUsername.requireEmail === true,
		},
		removeTokenFromResponses: raw.removeTokenFromResponses === true,
		strategies: Array.isArray(raw.strategies) ? raw.strategies : [],
		useAPIKey: raw.useAPIKey === true,
		useSessions: raw.useSessions !== false,
		refreshTokens: normalizeRefreshTokens(raw.refreshTokens),
		passwordHashing: raw.passwordHashing,
		forgotPassword: {
			expiration:
				typeof raw.forgotPassword === 'object' && raw.forgotPassword.expiration !== undefined
					? raw.forgotPassword.expiration
					: DEFAULT_FORGOT_PASSWORD_EXPIRATION,
			...((typeof raw.forgotPassword === 'object' && raw.forgotPassword) || {}),
		},
	};
}

/**
 * Devuelve los campos efectivos de la colección: los declarados más los campos
 * inyectados por auth (email, username, password, _verified, _verificationToken,
 * loginAttempts, lockUntil, enableAPIKey, apiKey, apiKeyIndex). La config
 * declarada en `collection.fields` queda intacta (A5).
 */
export function resolveAuthFields(collection: Collection): CollectionField[] {
	if (!collection.auth) return collection.fields;
	const auth = normalizeAuth(collection.auth);
	const declared = flattenContainerFields(collection.fields);
	const declaredNames = new Set(declared.map((f) => f.name));
	const out = [...collection.fields];

	const push = (field: CollectionField) => {
		// Los campos inyectados por auth siempre llevan `name`.
		if (!declaredNames.has((field as { name: string }).name)) out.push(field);
	};

	if (!declaredNames.has('email')) {
		push({
			name: 'email',
			type: 'text',
			label: 'Email',
			required: !auth.loginWithUsername.requireEmail,
			unique: true,
			index: true,
		});
	}
	if (!declaredNames.has('username')) {
		push({
			name: 'username',
			type: 'text',
			label: 'Username',
			required: true,
			unique: true,
			index: true,
		});
	}
	if (!declaredNames.has('password')) {
		push({
			name: 'password',
			type: 'text',
			label: 'Password',
			hidden: true,
			writeProtected: true,
		});
	}
	if (auth.verify) {
		if (!declaredNames.has('_verified')) {
			push({ name: '_verified', type: 'checkbox', label: 'Verified', writeProtected: true });
		}
		if (!declaredNames.has('_verificationToken')) {
			push({
				name: '_verificationToken',
				type: 'text',
				label: 'Verification Token',
				hidden: true,
				writeProtected: true,
			});
		}
	}
	if (!declaredNames.has('loginAttempts')) {
		push({
			name: 'loginAttempts',
			type: 'number',
			label: 'Login Attempts',
			hidden: true,
			writeProtected: true,
		});
	}
	if (!declaredNames.has('lockUntil')) {
		push({
			name: 'lockUntil',
			type: 'date',
			label: 'Lock Until',
			hidden: true,
			writeProtected: true,
		});
	}
	if (auth.useAPIKey) {
		if (!declaredNames.has('enableAPIKey')) {
			push({
				name: 'enableAPIKey',
				type: 'checkbox',
				label: 'Enable API Key',
				writeProtected: true,
			});
		}
		if (!declaredNames.has('apiKey')) {
			push({
				name: 'apiKey',
				type: 'text',
				label: 'API Key',
				hidden: true,
				writeProtected: true,
			});
		}
		if (!declaredNames.has('apiKeyIndex')) {
			push({
				name: 'apiKeyIndex',
				type: 'text',
				label: 'API Key Index',
				hidden: true,
				writeProtected: true,
			});
		}
	}

	return out;
}

export function fieldByName(collection: Collection, name: string): CollectionField | undefined {
	return flattenContainerFields(collection.fields).find((f) => f.name === name);
}

/** Nombres de campos inyectados/ocultos presentes en la colección. */
export function hiddenFieldNames(collection: Collection | Global): string[] {
	const names = new Set<string>(AUTH_HIDDEN_FIELDS);
	for (const field of collection.fields) {
		if (field.hidden !== true) continue;
		if (isLayoutField(field)) {
			for (const child of flattenContainerFields([field])) names.add(child.name);
			continue;
		}
		names.add((field as { name: string }).name);
	}
	for (const field of flattenContainerFields(collection.fields)) {
		if (field.hidden === true || (AUTH_HIDDEN_FIELDS as readonly string[]).includes(field.name)) {
			names.add(field.name);
		}
	}
	return [...names];
}

/** Nombres de campos protegidos de escritura presentes en la colección. */
export function writeProtectedFieldNames(collection: Collection): string[] {
	return flattenContainerFields(collection.fields)
		.filter((f) => f.writeProtected === true)
		.map((f) => f.name);
}

/** Elimina los campos ocultos de los documentos (B7). No muta los originales. */
export function stripHiddenFields(docs: Record<string, unknown>[], collection: Collection | Global): Record<string, unknown>[] {
	const hidden = hiddenFieldNames(collection);
	if (hidden.length === 0) return docs;
	const hide = new Set(hidden);
	return docs.map((doc) => {
		const out: Record<string, unknown> = {};
		for (const [key, value] of Object.entries(doc)) {
			if (!hide.has(key)) out[key] = value;
		}
		return out;
	});
}

export interface PrepareWriteOptions {
	create?: boolean;
	/**
	 * `true` cuando se quiere generar un nuevo token de verificación en create
	 * (envío de email posterior). Con colecciones `verify: true`.
	 */
	emailVerificationEnabled?: boolean;
	/** Config activa para resolver `passwordHashing` (global + override de colección). */
	config?: FlexiCmsConfig;
}

/**
 * Prepara los datos de un create/update para persistir en colecciones con auth
 * (B2, B5, B7):
 * - normaliza `email` a minúsculas;
 * - elimina los campos write-protected;
 * - hashea `password` si viene definido;
 * - en create con `verify`, inicializa `_verified: false` + `_verificationToken`.
 */
export async function prepareAuthWriteData(
	collection: Collection,
	data: Record<string, unknown>,
	options: PrepareWriteOptions = {},
): Promise<Record<string, unknown>> {
	if (!hasAuth(collection)) return data;
	const auth = normalizeAuth(collection.auth);
	const out: Record<string, unknown> = { ...data };

	if (typeof out.email === 'string') out.email = out.email.toLowerCase();
	if (typeof out.username === 'string') out.username = out.username.trim();

	for (const name of AUTH_WRITE_PROTECTED_FIELDS) {
		if (name === 'password') continue;
		delete out[name];
	}

	delete out.password;
	const passwordHashing = resolveCollectionPasswordHashing(collection, options.config);
	if (options.create) {
		delete out.username;
		if (typeof data.password === 'string' && data.password !== '') {
			out.password = await hashPassword(data.password, passwordHashing);
		}
		out.loginAttempts = 0;
		if (auth.verify) {
			out._verified = false;
			if (options.emailVerificationEnabled) {
				out._verificationToken = crypto.randomUUID();
			}
		} else {
			delete out._verified;
			delete out._verificationToken;
		}
		delete out.lockUntil;
		delete out.enableAPIKey;
		delete out.apiKey;
		delete out.apiKeyIndex;
	} else {
		if (typeof data.password === 'string' && data.password !== '') {
			out.password = await hashPassword(data.password, passwordHashing);
		}
	}

	return out;
}