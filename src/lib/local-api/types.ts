import type { EmailMessage, FlexiCmsConfig, HookContext, UploadFileInput } from '../flexi/types';
import type { PopulateType, SelectType, SortKey, Where } from '../db';
import type { PaginationMeta } from '../pagination';

/** Documento plano devuelto por la Local API (id + campos persistidos). */
export type Document = Record<string, unknown>;

/**
 * Opciones comunes de todas las operaciones (spec local-api L5–L11).
 * - `overrideAccess` (default `true`): `false` respeta el access control con `user`.
 * - `context`: contexto compartido de la operación (misma referencia que hooks/access).
 * - `showHiddenFields` (default `false`): `true` incluye los campos ocultos.
 * - `disableErrors` (default `false`): `true` convierte errores en `null`/`[]`.
 * - `disableTransaction` (default `false`): `true` no usa transacción en ops multi-doc.
 * - `req`: `Request` HTTP opcional; se propaga a validación/emails (L4).
 */
export interface CommonOperationOptions {
	overrideAccess?: boolean;
	user?: Record<string, unknown> | null;
	context?: HookContext;
	showHiddenFields?: boolean;
	disableErrors?: boolean;
	disableTransaction?: boolean;
	req?: Request;
}

/** Opciones de lectura comunes (profundidad, select, populate). */
export interface ReadOperationOptions {
	depth?: number;
	select?: SelectType;
	populate?: PopulateType;
}

/**
 * Opciones de un campo `join` en la resolución de joins (fields/join, parity
 * Payload). `limit: 0` devuelve todos. `sort` es un string (`campo`/`-campo` o
 * lista separada por comas). `count: true` incluye `totalDocs` en la respuesta.
 */
export interface JoinQueryOptions {
	limit?: number;
	where?: Where;
	sort?: string;
	count?: boolean;
}

/** Query options de todos los joins: `false` desactiva la resolución (parity Payload). */
export type JoinsOptions = false | Record<string, JoinQueryOptions>;

export interface FindOptions extends CommonOperationOptions, ReadOperationOptions {
	collection: string;
	where?: Where;
	sort?: SortKey[];
	limit?: number;
	page?: number;
	offset?: number;
	pagination?: boolean;
	/** Búsqueda global sobre los campos `searchableFieldsFor` (admin/search spec). */
	search?: string;
	/**
	 * Query options por campo `join` (fields/join R5, parity Payload). `false`
	 * desactiva todos los joins de la operación.
	 */
	joins?: JoinsOptions;
	/**
	 * Interno (fields/join): `true` no resuelve los campos `join` en el resultado.
	 * Lo usa el resolver de joins para evitar recursión entre colecciones.
	 */
	skipJoins?: boolean;
}

export interface FindResult extends PaginationMeta {
	docs: Document[];
}

/** `find` con `pagination: false` devuelve solo `{ docs }` (spec queries/pagination). */
export type FindResponse = FindResult | { docs: Document[] };

export interface FindByIDOptions extends CommonOperationOptions, ReadOperationOptions {
	collection: string;
	id: string | number;
	/** Query options por campo `join` (fields/join R5, parity Payload). */
	joins?: JoinsOptions;
}

export interface CountOptions extends CommonOperationOptions {
	collection: string;
	where?: Where;
}

export interface CountResult {
	totalDocs: number;
}

export interface CreateOptions extends CommonOperationOptions {
	collection: string;
	data: Record<string, unknown>;
	file?: UploadFileInput;
	filePath?: string;
	depth?: number;
	/** `true` omite el envío del email de verificación en colecciones `auth.verify` (L14). */
	disableVerificationEmail?: boolean;
}

export interface UpdateOptions extends CommonOperationOptions {
	collection: string;
	id?: string | number;
	where?: Where;
	data: Record<string, unknown>;
	file?: UploadFileInput;
	filePath?: string;
	depth?: number;
}

export interface DeleteOptions extends CommonOperationOptions {
	collection: string;
	id?: string | number;
	where?: Where;
}

export interface RemoveUploadFileOptions extends CommonOperationOptions {
	collection: string;
	id: string | number;
}

/** Resultado multi-doc (update/delete por `where`): un error por fila incluye su id (L20/L22). */
export interface ManyResult {
	docs: Document[];
	errors: string[];
}

export type UpdateResult = Document | ManyResult;
export type DeleteResult = Document | ManyResult;

export interface FindGlobalOptions extends CommonOperationOptions, ReadOperationOptions {
	slug: string;
	/** Query options por campo `join` (fields/join R5, parity Payload). */
	joins?: JoinsOptions;
}

export interface UpdateGlobalOptions extends CommonOperationOptions {
	slug: string;
	data: Record<string, unknown>;
	depth?: number;
}

export interface LoginOptions extends CommonOperationOptions {
	collection: string;
	email?: string;
	username?: string;
	password: string;
}

export interface LoginResult {
	token: string;
	user: Document;
	exp: number;
}

export interface ForgotPasswordOptions extends CommonOperationOptions {
	collection: string;
	email: string;
}

export interface ForgotPasswordResult {
	message: string;
	/** Token de reset generado; la capa HTTP no lo expone (L25). */
	token?: string;
}

export interface ResetPasswordOptions extends CommonOperationOptions {
	collection: string;
	token: string;
	password: string;
}

export interface ResetPasswordResult {
	token: string;
	user: Document;
	exp: number;
}

export interface UnlockOptions extends CommonOperationOptions {
	collection: string;
	email?: string;
	username?: string;
}

export interface VerifyEmailOptions extends CommonOperationOptions {
	collection: string;
	token: string;
}

export interface AuthOptions {
	collection: string;
	headers: Headers;
	req?: Request;
}

export interface AuthResult {
	user: Document | null;
	strategy?: string | null;
	sid?: string | null;
	/** Cabeceras de respuesta que aportan las estrategias custom (L23). */
	responseHeaders?: Headers;
	token?: string;
	exp?: number;
}

export interface SendEmailOptions {
	message: EmailMessage;
	/** Override del `defaultFromName` del adapter. */
	fromName?: string;
	/** Override del `defaultFromAddress` del adapter. */
	fromAddress?: string;
}

/** Define el resto de operaciones desde las opciones tipadas (DRY). */
export type OperationArgs = {
	find: FindOptions;
	findByID: FindByIDOptions;
	count: CountOptions;
	create: CreateOptions;
	update: UpdateOptions;
	delete: DeleteOptions;
	removeUploadFile: RemoveUploadFileOptions;
	findGlobal: FindGlobalOptions;
	updateGlobal: UpdateGlobalOptions;
	auth: AuthOptions;
	login: LoginOptions;
	forgotPassword: ForgotPasswordOptions;
	resetPassword: ResetPasswordOptions;
	unlock: UnlockOptions;
	verifyEmail: VerifyEmailOptions;
};

/**
 * Instancia de la Local API (AGENTS.md: el nombre canónico es `flexicms`, nunca
 * `payload`). `FlexiCmsRef` (`req.flexicms` en hooks/access) apunta a esta
 * interfaz (spec local-api L1–L3).
 */
export interface FlexiCms {
	config: FlexiCmsConfig;
	find(args: FindOptions): Promise<FindResponse>;
	findByID(args: FindByIDOptions): Promise<Document | null>;
	count(args: CountOptions): Promise<CountResult>;
	create(args: CreateOptions): Promise<Document>;
	update(args: UpdateOptions): Promise<UpdateResult>;
	delete(args: DeleteOptions): Promise<DeleteResult>;
	removeUploadFile(args: RemoveUploadFileOptions): Promise<Document>;
	findGlobal(args: FindGlobalOptions): Promise<Document>;
	updateGlobal(args: UpdateGlobalOptions): Promise<Document>;
	auth(args: AuthOptions): Promise<AuthResult>;
	login(args: LoginOptions): Promise<LoginResult>;
	forgotPassword(args: ForgotPasswordOptions): Promise<ForgotPasswordResult>;
	resetPassword(args: ResetPasswordOptions): Promise<ResetPasswordResult>;
	unlock(args: UnlockOptions): Promise<boolean>;
	verifyEmail(args: VerifyEmailOptions): Promise<boolean>;
	sendEmail(args: SendEmailOptions): Promise<void>;
}