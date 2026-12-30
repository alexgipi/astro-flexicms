import type {
	CollectionSlug,
	EmailMessage,
	FlexiCmsConfig,
	GeneratedCollections,
	GeneratedGlobals,
	GlobalSlug,
	HookContext,
	HookRequest,
	UploadFileInput,
} from '../flexi/types';
import type { UploadEdits } from '../uploads/edits';
import type {
	CancelByIDJobOptions,
	CancelJobOptions,
	HandleSchedulesOptions,
	HandleSchedulesResult,
	JobDoc,
	JobRunResult,
	QueueJobOptions,
	RunByIDJobOptions,
	RunJobsOptions,
	RunJobsResult,
	SchedulePublishOptions,
} from '../jobs/types';
import type { DatabaseAdapter, PopulateType, SelectType, SortKey, Where } from '@flexicms/db';
import type { PaginationMeta } from '../pagination';
import type { Permissions } from '../access/permissions';

export type { Permissions, OperationPermission, CollectionPermissions, GlobalPermissions } from '../access/permissions';

/** Documento plano devuelto por la Local API (id + campos persistidos). */
export type Document = Record<string, unknown>;

/**
 * Tipos derivados del fichero generado (`typescript/generating-types` R7/D1).
 * Sin `flexicms-types.ts`, `GeneratedTypes` está vacía: los slugs no están
 * registrados y las operaciones caen al `Document` abierto de siempre.
 */
export type { CollectionSlug, GeneratedCollections, GeneratedGlobals, GlobalSlug } from '../flexi/types';
export type CollectionDocument<C extends string> = C extends keyof GeneratedCollections ? GeneratedCollections[C] : Document;
export type GlobalDocument<S extends string> = S extends keyof GeneratedGlobals ? GeneratedGlobals[S] : Document;
/** Datos aceptados por `create`/`update`: claves conocidas tipadas, abierto a metadata extra. */
export type DocumentData<T> = Partial<T> & Document;

/**
 * Opciones comunes de todas las operaciones (spec local-api L5–L11).
 * - `overrideAccess` (default `true`): `false` respeta el access control con `user`.
 * - `context`: contexto compartido de la operación (misma referencia que hooks/access).
 * - `showHiddenFields` (default `false`): `true` incluye los campos ocultos.
 * - `disableErrors` (default `false`): `true` convierte errores en `null`/`[]`.
 * - `disableTransaction` (default `false`): `true` no usa transacción en ops multi-doc.
 * - `req`: `Request` HTTP, `req` de hook o petición sintética `{ transactionID }`
 *   (`OperationRequest`); se propaga a validación/emails y comparte la
 *   transacción activa en operaciones anidadas (transactions R2.2).
 */
/**
 * `req` de una operación de la Local API (transactions R2.2/R3.3). Puede ser el
 * `Request` HTTP real, el `req` que reciben los hooks (`HookRequest`, con
 * `flexicms`/`user`/`context`) o una petición **sintética** `{ transactionID }`
 * para acceso directo fuera del ciclo HTTP. La ventana transaccional de las
 * ops de cambio estampa `transactionID` en el `req` presente y las
 * operaciones anidadas que lo reciben reutilizan esa transacción en lugar de
 * abrir una nueva.
 */
export type OperationRequest = Request | HookRequest | { transactionID: string };

/** Lee el ID compartido de un `req` de operación (transactions R2.2). */
export function operationTransactionID(req: OperationRequest | undefined): string | undefined {
	const id = (req as { transactionID?: unknown } | undefined)?.transactionID;
	return typeof id === 'string' ? id : undefined;
}

/** Estampa (o limpia) el ID de transacción en un `req` de operación. */
export function setOperationTransactionID(req: OperationRequest, id: string | undefined): void {
	if (id === undefined) delete (req as { transactionID?: string }).transactionID;
	else (req as { transactionID?: string }).transactionID = id;
}

export interface CommonOperationOptions {
	overrideAccess?: boolean;
	user?: Record<string, unknown> | null;
	context?: HookContext;
	showHiddenFields?: boolean;
	disableErrors?: boolean;
	/** `true` no usa transacción en esa operación (transactions R4.2). */
	disableTransaction?: boolean;
	req?: OperationRequest;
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

/**
 * Opciones de localización de contenido (localization/spec R7.1, cierra L12).
 * `locale` acepta cualquier locale configurado o `'all'`/`'*'` (lectura de
 * objetos por locale completos, R7.3); `fallbackLocale` acepta un locale, un
 * array, `false` o los tokens `'null'`/`'false'`/`'none'` para deshabilitarlo.
 * Sin `localization` en la config, pasarlas es un error (R7.4).
 */
export interface LocalizationOperationOptions {
	locale?: string;
	fallbackLocale?: string | string[] | false;
}

export interface FindOptions extends CommonOperationOptions, ReadOperationOptions, LocalizationOperationOptions {
	collection: string;
	trash?: boolean;
	draft?: boolean;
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

export interface FindResult<T extends object = Document> extends PaginationMeta {
	docs: T[];
}

/** `find` con `pagination: false` devuelve solo `{ docs }` (spec queries/pagination). */
export type FindResponse<T extends object = Document> = FindResult<T> | { docs: T[] };

export interface VersionDocument extends Document {
	id: string;
	version: Document;
	autosave: boolean;
	/** Non-autosave version that started this autosave cycle; absent on older history records. */
	autosaveBaseVersionId?: string | null;
	parent?: string;
	createdAt: Date | string;
	updatedAt: Date | string;
	createdBy?: { type: 'user'; id: string; collection?: string } | { type: 'system' };
}

export interface FindVersionsOptions extends CommonOperationOptions, ReadOperationOptions, LocalizationOperationOptions {
	collection: string;
	/** `true` incluye las versiones de documentos que están en papelera. */
	trash?: boolean;
	where?: Where;
	sort?: SortKey[];
	limit?: number;
	page?: number;
	offset?: number;
}

export interface FindVersionsResult extends PaginationMeta {
	docs: VersionDocument[];
}

export interface FindVersionByIDOptions extends CommonOperationOptions, ReadOperationOptions, LocalizationOperationOptions {
	collection: string;
	id: string;
	/** `true` permite leer una versión cuyo documento está en papelera. */
	trash?: boolean;
}

export interface RestoreVersionOptions extends CommonOperationOptions, ReadOperationOptions, LocalizationOperationOptions {
	collection: string;
	id: string;
}

export interface FindGlobalVersionsOptions extends CommonOperationOptions, ReadOperationOptions, LocalizationOperationOptions {
	slug: string;
	where?: Where;
	sort?: SortKey[];
	limit?: number;
	page?: number;
	offset?: number;
}

export interface FindGlobalVersionByIDOptions extends CommonOperationOptions, ReadOperationOptions, LocalizationOperationOptions {
	slug: string;
	id: string;
}

export interface RestoreGlobalVersionOptions extends CommonOperationOptions, ReadOperationOptions, LocalizationOperationOptions {
	slug: string;
	id: string;
}

export interface FindByIDOptions extends CommonOperationOptions, ReadOperationOptions, LocalizationOperationOptions {
	collection: string;
	id: string | number;
	/** `true` devuelve un documento que está en papelera (parity Payload). */
	trash?: boolean;
	draft?: boolean;
	/** Query options por campo `join` (fields/join R5, parity Payload). */
	joins?: JoinsOptions;
}

export interface CountOptions extends CommonOperationOptions, LocalizationOperationOptions {
	collection: string;
	where?: Where;
	/** `true` incluye los documentos en papelera (parity Payload); por defecto se excluyen. */
	trash?: boolean;
}

export interface CountResult {
	totalDocs: number;
}

/**
 * L18 — `findDistinct`: valores distintos de `field` entre los docs que cumplen
 * `where` (con el access control aplicado). `sort` acepta el shape de
 * `FindOptions` o un string con el nombre del campo (parity Payload).
 */
export interface FindDistinctOptions extends CommonOperationOptions, LocalizationOperationOptions {
	collection: string;
	field: string;
	where?: Where;
	/** `true` incluye los documentos en papelera (parity Payload); por defecto se excluyen. */
	trash?: boolean;
	sort?: SortKey[] | string;
	limit?: number;
	page?: number;
	offset?: number;
}

/**
 * `findDistinct` devuelve `{ values, field, totalDocs, perPage }` + metadatos de
 * paginación. `perPage` es el alias de `limit` que usa Payload en esta operación
 * (el resto de la Local API devuelve `limit`).
 */
export interface FindDistinctResult extends PaginationMeta {
	values: unknown[];
	field: string;
	perPage: number;
}

export interface CreateOptions extends CommonOperationOptions, LocalizationOperationOptions {
	collection: string;
	data: Record<string, unknown>;
	draft?: boolean;
	file?: UploadFileInput;
	filePath?: string;
	/** Ediciones de imagen no persistentes (recorte) aplicadas al archivo antes de almacenarlo. */
	uploadEdits?: UploadEdits;
	depth?: number;
	publishAllLocales?: boolean;
	unpublishAllLocales?: boolean;
	/** `true` omite el envío del email de verificación en colecciones `auth.verify` (L14). */
	disableVerificationEmail?: boolean;
	/**
	 * L14 — `duplicateFromID`: parte del documento con ese id y aplica encima
	 * `data`, en lugar de crear desde cero. No copia `id`, `createdAt` ni
	 * `updatedAt`; en colecciones upload requiere `file`/`filePath` porque los
	 * metadatos los deriva el storage.
	 */
	duplicateFromID?: string | number;
}

export interface UpdateOptions extends CommonOperationOptions, LocalizationOperationOptions {
	collection: string;
	/** `true` permite actualizar un documento que está en papelera (parity Payload). */
	trash?: boolean;
	draft?: boolean;
	autosave?: boolean;
	/** Internal monotonic revision for REST/Admin autosaves; older requests cannot overwrite newer snapshots. */
	autosaveRevision?: number;
	id?: string | number;
	where?: Where;
	data: Record<string, unknown>;
	file?: UploadFileInput;
	filePath?: string;
	/** Ediciones de imagen no persistentes (recorte) aplicadas al archivo (nuevo o existente). */
	uploadEdits?: UploadEdits;
	depth?: number;
	publishAllLocales?: boolean;
	unpublishAllLocales?: boolean;
	/**
	 * admin/locked-documents R4.1: default `true` ignora los locks; con
	 * `false` la operación falla (423) si otro usuario tiene un lock vivo.
	 */
	overrideLock?: boolean;
}

export interface DeleteOptions extends CommonOperationOptions, LocalizationOperationOptions {
	collection: string;
	id?: string | number;
	where?: Where;
	/**
	 * Default (ausente): soft delete cuando la colección tiene `trash: true`.
	 * `false`: borrado definitivo. `true`: fuerza el soft delete.
	 */
	trash?: boolean;
	/** admin/locked-documents R4.1: con `false` respeta el lock del documento. */
	overrideLock?: boolean;
}

/**
 * `restore` — saca un documento de la papelera limpiando `deletedAt`. Corre el
 * pipeline completo de update (hooks, validación, versión) con el access
 * `delete` ya resuelto, igual que el resto de las acciones de trash.
 */
export interface RestoreOptions extends CommonOperationOptions, ReadOperationOptions, LocalizationOperationOptions {
	collection: string;
	id: string | number;
	/** `true` deja el documento publicado al restaurarlo. */
	restoreAsPublished?: boolean;
}

/**
 * L14 — `duplicate`: copia el documento de `id` en uno nuevo, añadiendo el sufijo
 * ` (Duplicated)` únicamente a los campos con unicidad efectiva (`unique`,
 * respetando `disableUnique` en slugs). `admin.useAsTitle` solo se sufija si el
 * campo correspondiente ya es único. Reintentos ` (Duplicated N)` hasta 10
 * antes de fallar con 409). El acceso es
 * `read` sobre el documento origen y `create` sobre el resultante; los hooks
 * corren con `operation: 'duplicate'`, incluido `beforeDuplicate` por campo.
 */
export interface DuplicateOptions extends CommonOperationOptions, LocalizationOperationOptions {
	collection: string;
	id: string | number;
	disableVerificationEmail?: boolean;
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

export interface FindGlobalOptions extends CommonOperationOptions, ReadOperationOptions, LocalizationOperationOptions {
	slug: string;
	draft?: boolean;
	/** Query options por campo `join` (fields/join R5, parity Payload). */
	joins?: JoinsOptions;
}

export interface UpdateGlobalOptions extends CommonOperationOptions, LocalizationOperationOptions {
	slug: string;
	data: Record<string, unknown>;
	draft?: boolean;
	autosave?: boolean;
	/** Internal monotonic revision for REST/Admin global autosaves. */
	autosaveRevision?: number;
	publishAllLocales?: boolean;
	unpublishAllLocales?: boolean;
	depth?: number;
	/** admin/locked-documents R4.1: con `false` respeta el lock del global. */
	overrideLock?: boolean;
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
	/** Presente cuando `auth.refreshTokens` está activo (RT11). */
	refreshToken?: string;
}

/** Opciones de `flexicms.redeemRefreshToken` (RT26). */
export interface RedeemRefreshTokenOptions extends CommonOperationOptions {
	collection: string;
	refreshToken: string;
}

export interface RedeemRefreshTokenResult {
	collection: string;
	user: Document;
	token: string;
	exp: number;
	refreshToken: string;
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
	/** L23: reflexión de permisos del usuario resuelto; `null` sin sesión. */
	permissions: Permissions | null;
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
	findDistinct: FindDistinctOptions;
	create: CreateOptions;
	update: UpdateOptions;
	delete: DeleteOptions;
	restore: RestoreOptions;
	duplicate: DuplicateOptions;
	removeUploadFile: RemoveUploadFileOptions;
	findGlobal: FindGlobalOptions;
	updateGlobal: UpdateGlobalOptions;
	findVersions: FindVersionsOptions;
	findVersionByID: FindVersionByIDOptions;
	restoreVersion: RestoreVersionOptions;
	findGlobalVersions: FindGlobalVersionsOptions;
	findGlobalVersionByID: FindGlobalVersionByIDOptions;
	restoreGlobalVersion: RestoreGlobalVersionOptions;
	auth: AuthOptions;
	login: LoginOptions;
	redeemRefreshToken: RedeemRefreshTokenOptions;
	forgotPassword: ForgotPasswordOptions;
	resetPassword: ResetPasswordOptions;
	unlock: UnlockOptions;
	verifyEmail: VerifyEmailOptions;
};

/**
 * Operaciones del sistema de jobs (spec `specs/jobs-queue/jobs/` R2/R6/R8 +
 * `../queues/` R4/R6). F2 monta `queue`; F4 añade `cancel`/`cancelByID`;
 * el runner (`run`/`runByID`) llega con `../queues/` F1 y `handleSchedules`
 * con `../schedules/`.
 */
export interface FlexiCmsJobs {
	/** Encola un task/workflow validando su input; devuelve el JobDoc persistido. */
	queue(args: QueueJobOptions): Promise<JobDoc>;
	/** Cancela un job encolado o en curso por ID (jobs/spec R6). */
	cancelByID(args: CancelByIDJobOptions): Promise<JobDoc>;
	/** Cancela en lote los jobs elegibles que casan la query (jobs/spec R6). */
	cancel(args: CancelJobOptions): Promise<JobDoc[]>;
	/** Runner: ejecuta un lote de jobs de una cola (queues/spec R4). */
	run(args: RunJobsOptions): Promise<RunJobsResult>;
	/** Runner: ejecuta un job concreto independiente de su cola (queues/spec R6). */
	runByID(args: RunByIDJobOptions): Promise<JobRunResult>;
	/** Scheduler: evalúa los schedules vencidos y encola sus jobs (schedules/spec R4). */
	handleSchedules(args: HandleSchedulesOptions): Promise<HandleSchedulesResult>;
	/** Programa publish/unpublish con `waitUntil` (versions/spec V1.7/V4.11). */
	schedulePublish(args: SchedulePublishOptions): Promise<JobDoc>;
}

/**
 * Instancia de la Local API (AGENTS.md: el nombre canónico es `flexicms`, nunca
 * `payload`). `FlexiCmsRef` (`req.flexicms` en hooks/access) apunta a esta
 * interfaz (spec local-api L1–L3).
 */
export interface FlexiCms {
	config: FlexiCmsConfig;
	/**
	 * Adapter de base de datos registrado en `defineConfig()` (mongodb-adapter
	 * R2.1, parity con `payload.db`): acceso directo a los handles nativos del
	 * motor para trabajar fuera de la Local API (`db.collections[slug]`,
	 * `db.globals`, `db.versions[slug]` cuando el adapter los expone). Sin
	 * casting/validación ni access control — responsabilidad del consumidor.
	 * Estrechado por el adapter concreto p.ej. `as MongoAdapter`
	 * (`@flexicms/db/mongo`).
	 */
	db: DatabaseAdapter;
	/** Slugs conocidos (fichero generado) devuelven el documento tipado. */
	find<C extends string>(args: Omit<FindOptions, 'collection'> & { collection: C }): Promise<FindResponse<CollectionDocument<C>>>;
	findByID<C extends string>(args: Omit<FindByIDOptions, 'collection'> & { collection: C }): Promise<CollectionDocument<C> | null>;
	count(args: CountOptions): Promise<CountResult>;
	findDistinct(args: FindDistinctOptions): Promise<FindDistinctResult>;
	create<C extends string>(args: Omit<CreateOptions, 'collection' | 'data'> & { collection: C; data: DocumentData<CollectionDocument<C>> }): Promise<CollectionDocument<C>>;
	update<C extends string>(args: Omit<UpdateOptions, 'collection' | 'data'> & { collection: C; data: DocumentData<CollectionDocument<C>> }): Promise<CollectionDocument<C> | ManyResult>;
	delete(args: DeleteOptions): Promise<DeleteResult>;
	restore<C extends string>(args: Omit<RestoreOptions, 'collection'> & { collection: C }): Promise<CollectionDocument<C>>;
	duplicate<C extends string>(args: Omit<DuplicateOptions, 'collection'> & { collection: C }): Promise<CollectionDocument<C>>;
	removeUploadFile(args: RemoveUploadFileOptions): Promise<Document>;
	findGlobal<S extends string>(args: Omit<FindGlobalOptions, 'slug'> & { slug: S }): Promise<GlobalDocument<S>>;
	updateGlobal<S extends string>(args: Omit<UpdateGlobalOptions, 'slug' | 'data'> & { slug: S; data: DocumentData<GlobalDocument<S>> }): Promise<GlobalDocument<S>>;
	findVersions(args: FindVersionsOptions): Promise<FindVersionsResult>;
	findVersionByID(args: FindVersionByIDOptions): Promise<VersionDocument | null>;
	restoreVersion(args: RestoreVersionOptions): Promise<Document>;
	findGlobalVersions(args: FindGlobalVersionsOptions): Promise<FindVersionsResult>;
	findGlobalVersionByID(args: FindGlobalVersionByIDOptions): Promise<VersionDocument | null>;
	restoreGlobalVersion(args: RestoreGlobalVersionOptions): Promise<Document>;
	auth(args: AuthOptions): Promise<AuthResult>;
	login(args: LoginOptions): Promise<LoginResult>;
	redeemRefreshToken(args: RedeemRefreshTokenOptions): Promise<RedeemRefreshTokenResult | null>;
	forgotPassword(args: ForgotPasswordOptions): Promise<ForgotPasswordResult>;
	resetPassword(args: ResetPasswordOptions): Promise<ResetPasswordResult>;
	unlock(args: UnlockOptions): Promise<boolean>;
	verifyEmail(args: VerifyEmailOptions): Promise<boolean>;
	sendEmail(args: SendEmailOptions): Promise<void>;
	/** Sistema de jobs (spec `specs/jobs-queue/jobs/` R8). */
	jobs: FlexiCmsJobs;
}
