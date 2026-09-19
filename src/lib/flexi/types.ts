import type { DatabaseAdapter, ListOptions, Operator, PopulateType, SelectType, Where } from '../db';

/** Resultado de una función de access: permitir/denegar o restringir con un `Where` (A1). */
export type AccessReturn = boolean | Where;

/** Contexto que reciben las funciones de access (A4). */
export interface AccessRequest {
	user: Record<string, unknown> | null;
	collection: Collection | Global;
	config: FlexiCmsConfig;
}

/** Argumentos por operación de access (A3). */
export interface AccessArgs {
	req: AccessRequest;
	id?: string | number;
	data?: Record<string, unknown>;
	doc?: Record<string, unknown>;
	siblingData?: Record<string, unknown>;
}

export type AccessFunction = (args: AccessArgs) => AccessReturn | Promise<AccessReturn>;

export interface CollectionAccess {
	create?: AccessFunction;
	read?: AccessFunction;
	update?: AccessFunction;
	delete?: AccessFunction;
	admin?: AccessFunction;
	unlock?: AccessFunction;
}

export interface GlobalAccess {
	read?: AccessFunction;
	update?: AccessFunction;
}

export interface FieldAccess {
	create?: AccessFunction;
	read?: AccessFunction;
	update?: AccessFunction;
}

export type FieldType =
	| 'text'
	| 'textarea'
	| 'slug'
	| 'upload'
	| 'checkbox'
	| 'number'
	| 'date'
	| 'relationship'
	| 'email'
	| 'code'
	| 'json'
	| 'radio'
	| 'select'
	| 'point'
	| 'richText'
	| 'array'
	| 'blocks'
	| 'group'
	| 'tabs'
	| 'row'
	| 'collapsible'
	| 'ui'
	| 'join';

/** Opciones específicas del Admin (R2 common). */
export interface AdminField {
	/** Descripción que se muestra bajo el label (R2). */
	description?: string;
	/** Visibilidad reactiva del campo: se muestra/oculta según `data`/`siblingData` (R4). */
	condition?: (
		data: Record<string, unknown>,
		siblingData: Record<string, unknown>,
		ctx: { operation: string; path: string; user: Record<string, unknown> | null },
	) => boolean;
	/** Solo lectura en el Admin (R2). */
	readOnly?: boolean;
	/** Oculta el campo en el Admin (R2: `admin.hidden`). */
	hidden?: boolean;
	/** Deshabilitado en el Admin (R2). */
	disabled?: boolean;
	/** Ancho del campo en la fila (R2). */
	width?: number;
	/** Posición del campo en la fila (R2). */
	position?: 'left' | 'center' | 'right' | 'fill';
	/** Estilos extra aplicados al campo (R2). */
	style?: Record<string, string>;
	/** Clases CSS extra (R2). */
	className?: string;
}

/** Contexto de `validate` (R5.2). */
export interface ValidateContext {
	data: Record<string, unknown>;
	siblingData: Record<string, unknown>;
	operation?: 'create' | 'update' | 'read' | 'delete';
	path?: string;
	id?: string | number;
	req?: Request;
	event?: 'onChange' | 'submit';
}

/** Args de hooks per-field (R7.1). Ejecución pendiente de la capa de operaciones. */
export interface FieldHookArgs {
	data?: Record<string, unknown>;
	siblingData?: Record<string, unknown>;
	value?: unknown;
	operation?: 'create' | 'update' | 'read' | 'delete';
	id?: string | number;
	req?: Record<string, unknown>;
}

/** Hooks per-field (R7.1; firmas documentadas, ejecución pendiente). */
export interface FieldHooks {
	beforeValidate?: (args: FieldHookArgs) => unknown;
	beforeChange?: (args: FieldHookArgs) => unknown;
	afterChange?: (args: FieldHookArgs) => unknown;
	beforeRead?: (args: FieldHookArgs) => unknown;
	afterRead?: (args: FieldHookArgs) => unknown;
}

/**
 * Opciones comunes a todos los data fields (R2). `name` es obligatorio en todos
 * los tipos de la unión. Las props condicionales (`relationTo`, `hasMany`,
 * `maxDepth`, `useAsSlug`, `slugify`) viven aquí como opcionales para que el
 * código genérico (adaptadores, casting) pueda accederlas; la validez por tipo
 * se verifica en `validateConfig` (runtime).
 */
export interface FieldBase {
	name: string;
	label?: string;
	required?: boolean;
	index?: boolean;
	unique?: boolean;
	saveToJWT?: boolean | string;
	/** Oculta el campo de las respuestas de la API y del Admin (R2, B7). */
	hidden?: boolean;
	/** No se puede setear libremente vía CRUD general (B7). */
	writeProtected?: boolean;
	/** Access Control a nivel de campo (E1–E4). */
	access?: FieldAccess;
	/** Opciones específicas del Admin (R2). */
	admin?: AdminField;
	/** Valor por defecto estático (R6.1; la forma función llega en la Fase 6). */
	defaultValue?: unknown;
	/** Validación custom (R5.1). */
	validate?: (value: unknown, ctx: ValidateContext) => true | string;
	/** Hooks per-field (R7.1; ejecución pendiente). */
	hooks?: FieldHooks;
	/** Solo `relationship`/`upload`: colección destino (R1.4). */
	relationTo?: string;
	/** Multi-valor (R1.4): `relationship`, `select`, `number`. */
	hasMany?: boolean;
	/** Solo `relationship`: profundidad máxima de populate (R1.4). */
	maxDepth?: number;
	/** Solo `type: 'slug'`: campo del que se genera el slug. Default `title`. */
	useAsSlug?: string;
	/** Solo `type: 'slug'`: override del slugify por defecto. */
	slugify?: (args: { valueToSlugify: string; data: Record<string, unknown> }) => string;
}

export interface TextAdminOptions {
	/** Placeholder del input (R2 text). */
	placeholder?: string;
	/** Autocompletado del navegador (R2 text). */
	autoComplete?: string;
}

/** `type: 'text'` — cadena de una línea (R10, `../text/`). */
export interface TextFieldType extends FieldBase {
	type: 'text';
	minLength?: number;
	maxLength?: number;
	admin?: AdminField & TextAdminOptions;
}

export interface TextareaAdminOptions {
	/** Placeholder del textarea (R2 textarea). */
	placeholder?: string;
	/** Filas visibles del textarea (R2, default 2). */
	rows?: number;
}

/** `type: 'textarea'` — variante multilínea de `text` (R1.2). */
export interface TextareaFieldType extends FieldBase {
	type: 'textarea';
	minLength?: number;
	maxLength?: number;
	admin?: AdminField & TextareaAdminOptions;
}

/** `type: 'slug'` — campo slug autogenerable (R1.3, `../slug/`). */
export interface SlugFieldType extends FieldBase {
	type: 'slug';
}

/** `type: 'upload'` — referencia a una colección upload (R1.3/R1.4, `../upload/`). */
export interface UploadFieldType extends FieldBase {
	type: 'upload';
}

/** `type: 'checkbox'` — booleano con UI de toggle (R1.5, `../checkbox/`). */
export interface CheckboxFieldType extends FieldBase {
	type: 'checkbox';
}

export interface NumberAdminOptions {
	/** Placeholder del input (number/spec R2). */
	placeholder?: string;
	/** Incremento para `<input type="number">` (number/spec R2). */
	step?: number;
	/** Autocompletado del navegador (number/spec R2). */
	autoComplete?: string;
}

/** `type: 'number'` (R10, `../number/`). */
export interface NumberFieldType extends FieldBase {
	type: 'number';
	min?: number;
	max?: number;
	admin?: AdminField & NumberAdminOptions;
}

/** `type: 'date'` — timestamp (R1.5, `../date/`). */
export interface DateFieldType extends FieldBase {
	type: 'date';
}

/** `type: 'relationship'` (R1.4, `../relationship/`). */
export interface RelationshipFieldType extends FieldBase {
	type: 'relationship';
}

/** `type: 'email'` — variante validada de `text` (R1.5, `../email/`). */
export interface EmailFieldType extends FieldBase {
	type: 'email';
	minLength?: number;
	maxLength?: number;
	admin?: AdminField & TextAdminOptions;
}

export interface CodeAdminOptions {
	/** Lenguaje para el resaltado de sintaxis (code/spec R2, `admin.language`). */
	language?: string;
}

/** `type: 'code'` — variante de `textarea` con monospace (R1.5, `../code/`). */
export interface CodeFieldType extends FieldBase {
	type: 'code';
	maxLength?: number;
	admin?: AdminField & CodeAdminOptions;
}

/** `type: 'json'` (R1.5, `../json/`). */
export interface JsonFieldType extends FieldBase {
	type: 'json';
}

export interface RadioOption {
	label: string;
	value: string;
}

export interface RadioAdminOptions {
	/** Disposición de los radios: `horizontal` (default) | `vertical` (radio/spec R2). */
	layout?: 'horizontal' | 'vertical';
}

/** `type: 'radio'` (R10, `../radio/`). */
export interface RadioFieldType extends FieldBase {
	type: 'radio';
	options: RadioOption[];
	admin?: AdminField & RadioAdminOptions;
}

export interface SelectOption {
	label: string;
	value: string;
}

export interface SelectAdminOptions {
	/** Permite limpiar la selección (select/spec R2). */
	isClearable?: boolean;
	/** Dropdown con búsqueda (select/spec R2; pendiente hasta el select react). */
	isSearchable?: boolean;
	/** Placeholder del dropdown (select/spec R2). */
	placeholder?: string;
}

/** `type: 'select'` (R10, `../select/`). */
export interface SelectFieldType extends FieldBase {
	type: 'select';
	options: SelectOption[];
	admin?: AdminField & SelectAdminOptions;
}

/** `type: 'point'` (R10, `../point/`). Queries geo pendientes (R8). */
export interface PointFieldType extends FieldBase {
	type: 'point';
}

/** `type: 'richText'` (R10, `../rich-text/`). Editor pendiente; integra bloques. */
export interface RichTextFieldType extends FieldBase {
	type: 'richText';
}

/** Opciones admin de un bloque (blocks/spec R3). `images`/custom components fuera de scope. */
export interface BlockAdminOptions {
	/** Oculta el input de `blockName` (R3). */
	disableBlockName?: boolean;
	/** Agrupa bloques en el drawer de añadir (R3). */
	group?: string;
}

/** Config de un bloque dentro de `blocks`/`richText` (R10, `../blocks/`). */
export interface BlockConfig {
	slug: string;
	labels?: { singular?: string; plural?: string };
	fields: Field[];
	/** R3: opciones admin del bloque. */
	admin?: BlockAdminOptions;
	/** Solo adapters SQL (no aplica a JSONB; blocks/spec R3). */
	dbName?: string;
}

/** Alias del contrato público (blocks/spec R1). */
export type Block = BlockConfig;

/** Función de `filterOptions` (blocks/spec R2): slugs disponibles según `siblingData`, o `true` = todos. */
export type FilterOptionsFunction = (args: {
	siblingData: Record<string, unknown>;
}) => string[] | true;

export interface ArrayLabels {
	singular?: string;
	plural?: string;
}

export interface ArrayAdminOptions {
	/** Estado inicial de las filas (array/spec R2). */
	initCollapsed?: boolean;
	/** Permitir reordenar filas (array/spec R2, default `true`). */
	isSortable?: boolean;
	/** Texto del botón "añadir fila" (array/spec R2). */
	addRowLabel?: string;
}

/** `type: 'array'` (R10, `../array/`). */
export interface ArrayFieldType extends FieldBase {
	type: 'array';
	/** Esquema de cada fila; requerido (array/spec R1.2). */
	fields: Field[];
	/** Mínimo de filas al validar (array/spec R2). */
	minRows?: number;
	/** Máximo de filas al validar (array/spec R2). */
	maxRows?: number;
	/** Labels singular/plural para la UI (array/spec R2). */
	labels?: ArrayLabels;
	admin?: AdminField & ArrayAdminOptions;
}

export interface BlocksAdminOptions {
	/** Estado inicial de los bloques colapsados (blocks/spec R2, default `false`). */
	initCollapsed?: boolean;
	/** Permitir reordenar bloques (blocks/spec R2, default `true`). */
	isSortable?: boolean;
}

/** `type: 'blocks'` (R10, `../blocks/`). ⭐ priorizado. */
export interface BlocksFieldType extends FieldBase {
	type: 'blocks';
	/** Bloques disponibles localmente; vacío/omitido si se usan `blockReferences` (R1.3/R2). */
	blocks?: BlockConfig[];
	/** Mínimo de ítems al validar (R2). */
	minRows?: number;
	/** Máximo de ítems al validar (R2). */
	maxRows?: number;
	/** Labels singular/plural para la UI (R2). */
	labels?: { singular?: string; plural?: string };
	/** Slugs de bloques definidos a nivel config (`FlexiCmsConfig.blocks`); exige `blocks: []` (R2/paridad). */
	blockReferences?: string[];
	/** Slugs disponibles según contexto (`siblingData`); `true` = todos (R2/R4.4). */
	filterOptions?: FilterOptionsFunction;
	admin?: AdminField & BlocksAdminOptions;
}

/** `type: 'group'` (R10, `../group/`). */
export interface GroupFieldType extends FieldBase {
	type: 'group';
	/** Campos del grupo; requerido (group/spec R1.2). */
	fields: Field[];
	admin?: AdminField;
}

export interface TabConfig {
	label: string;
	description?: string;
	fields: Field[];
}

/** `type: 'tabs'` (R10, `../tabs/`). */
export interface TabsFieldType extends FieldBase {
	type: 'tabs';
	tabs: TabConfig[];
}

/** `type: 'row'` (R10, `../row/`). */
export interface RowFieldType extends FieldBase {
	type: 'row';
	fields: Field[];
	collapsed?: boolean;
}

/** `type: 'collapsible'` (R10, `../collapsible/`). */
export interface CollapsibleFieldType extends FieldBase {
	type: 'collapsible';
	fields: Field[];
	collapsed?: boolean;
}

/** `type: 'ui'` — solo presentación, sin datos (R10, `../ui/`). */
export interface UIFieldType extends FieldBase {
	type: 'ui';
}

/** `type: 'join'` — virtual; bloqueado hasta la Local API (R10, `../join/`, R8). */
export interface JoinFieldType extends FieldBase {
	type: 'join';
	collection: string;
	on: string;
	where?: Where;
}

/** Unión discriminada de campos (R1, R10). */
export type Field =
	| TextFieldType
	| TextareaFieldType
	| SlugFieldType
	| UploadFieldType
	| CheckboxFieldType
	| NumberFieldType
	| DateFieldType
	| RelationshipFieldType
	| EmailFieldType
	| CodeFieldType
	| JsonFieldType
	| RadioFieldType
	| SelectFieldType
	| PointFieldType
	| RichTextFieldType
	| ArrayFieldType
	| BlocksFieldType
	| GroupFieldType
	| TabsFieldType
	| RowFieldType
	| CollapsibleFieldType
	| UIFieldType
	| JoinFieldType;

/** Alias obsoleto del modelo plano (R1.1). Usar `Field`. */
export type CollectionField = Field;

export interface CollectionAdmin {
	useAsTitle?: string;
	defaultColumns?: string[];
	searchFields?: string[];
}

export interface CookieAuthConfig {
	secure?: boolean;
	sameSite?: 'lax' | 'strict' | 'none';
	domain?: string;
}

export interface VerifyAuthConfig {
	generateEmailHTML?: (args: { req: Request; token: string; user: Record<string, unknown> }) => string;
	generateEmailSubject?: (args: { req: Request; user: Record<string, unknown> }) => string;
}

export interface ForgotPasswordAuthConfig {
	expiration?: number;
	generateEmailHTML?: (args: { req: Request; token: string; user: Record<string, unknown> }) => string;
	generateEmailSubject?: (args: { req: Request; user: Record<string, unknown> }) => string;
}

export interface LoginWithUsernameConfig {
	allowEmailLogin?: boolean;
	requireEmail?: boolean;
}

export interface AuthStrategyContext {
	canSetHeaders: boolean;
	headers: Headers;
	/** Contexto propio de FlexiCMS hasta que exista la Local API (desviación del contrato). */
	flexicms: {
		config: FlexiCmsConfig;
		collection: string;
	};
	isGraphQL: boolean;
}

export interface AuthStrategyResult {
	user: Record<string, unknown> | null;
	responseHeaders?: Headers;
}

export interface AuthStrategy {
	name: string;
	authenticate: (args: AuthStrategyContext) => Promise<AuthStrategyResult>;
}

export interface CollectionAuthConfig {
	tokenExpiration?: number;
	verify?: boolean | VerifyAuthConfig;
	maxLoginAttempts?: number;
	lockTime?: number;
	cookies?: CookieAuthConfig;
	depth?: number;
	disableLocalStrategy?: boolean;
	loginWithUsername?: boolean | LoginWithUsernameConfig;
	removeTokenFromResponses?: boolean;
	strategies?: AuthStrategy[];
	useAPIKey?: boolean;
	useSessions?: boolean;
	forgotPassword?: ForgotPasswordAuthConfig;
}

export interface Collection {
	slug: string;
	label: string;
	fields: Field[];
	defaultPopulate?: SelectType;
	admin?: CollectionAdmin;
	auth?: boolean | CollectionAuthConfig;
	/** Access Control de la colección (A1–A2). */
	access?: CollectionAccess;
}

export interface Global {
	slug: string;
	label: string;
	fields: Field[];
	defaultPopulate?: SelectType;
	/** Access Control del global (A1–A2). */
	access?: GlobalAccess;
}

export interface EmailAttachment {
	filename?: string;
	/** Nodemailer: Buffer/stream; Resend: base64 string (Buffer se convierte en el adapter). */
	content?: Buffer | string;
	/** Nodemailer: ruta local; Resend: URL remota. */
	path?: string;
	contentType?: string;
	/** Content-ID para imágenes inline (cid). */
	cid?: string;
}

export interface EmailMessage {
	to: string;
	subject: string;
	html?: string;
	text?: string;
	/** Override del default compuesto por el adapter (`defaultFromName <defaultFromAddress>`). */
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

export interface AdminConfig {
	/** Slug de la colección con `auth` que autentica el Admin Panel. */
	user?: string;
}

export interface FlexiCmsConfig {
	name: string;
	admin?: AdminConfig;
	db: DatabaseAdapter;
	collections: Collection[];
	globals?: Global[];
	/** Registro global de bloques para `blockReferences` paridad Payload (blocks/spec R2). */
	blocks?: BlockConfig[];
	defaultDepth?: number;
	secret?: string;
	serverURL?: string;
	csrf?: string[];
	cors?: string[];
	email?: EmailAdapter;
}

export type { DatabaseAdapter, ListOptions, Operator, PopulateType, SelectType, Where };
