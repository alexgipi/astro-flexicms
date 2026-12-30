import type { DatabaseAdapter, ListOptions, Operator, PopulateType, SelectType, SortKey, Where } from '@flexicms/db';
import type { AutoRunConfig } from '../jobs/types';
import type { FlexiCms, OperationRequest } from '../local-api/types';
import type { RichTextEditorConfig } from '@flexicms/richtext/server';
import type {
	BaseOperationArgs,
	FlexiCmsRef,
	HookContext,
	HookFunction,
	HookOperationName,
	HookRequest,
} from './context';

export type { BaseOperationArgs, FlexiCmsRef, HookContext, HookFunction, HookOperationName, HookRequest } from './context';

/** Resultado de una función de access: permitir/denegar o restringir con un `Where` (A1). */
export type AccessReturn = boolean | Where;

/** Contexto que reciben las funciones de access (A4). */
export interface AccessRequest {
	user: Record<string, unknown> | null;
	collection: Collection | Global;
	config: FlexiCmsConfig;
	/** Contexto de la operación actual, si existe (R3 hooks/context). */
	context?: HookContext;
	/** Referencia a la instancia global (AGENTS.md; nombre canónico `flexicms`). */
	flexicms?: FlexiCmsRef;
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
	readVersions?: AccessFunction;
	update?: AccessFunction;
	delete?: AccessFunction;
	admin?: AccessFunction;
	unlock?: AccessFunction;
}

export interface GlobalAccess {
	read?: AccessFunction;
	readVersions?: AccessFunction;
	update?: AccessFunction;
}

export interface VersionsAutosaveOptions {
	/** Debounced save interval in milliseconds (default 800). */
	interval?: number;
	/** Keep “Save as draft” visible when autosave is enabled (default false). */
	showSaveDraftButton?: boolean;
}

export interface VersionsDraftsOptions {
	/** Validate draft documents before saving (default false). */
	validate?: boolean;
	/** Future publishing jobs. Configuration alone does not execute scheduled events. */
	schedulePublish?: boolean | Record<string, unknown>;
	autosave?: boolean | VersionsAutosaveOptions;
}

export interface CollectionVersionsOptions {
	/** Maximum versions retained per document. Default 100; 0 keeps all. */
	maxPerDoc?: number;
	drafts?: boolean | VersionsDraftsOptions;
}

export interface GlobalVersionsOptions {
	/** Maximum versions retained for this global. No default is imposed. */
	max?: number;
	drafts?: boolean | VersionsDraftsOptions;
}

export type CollectionVersions = true | CollectionVersionsOptions;
export type GlobalVersions = true | GlobalVersionsOptions;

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

/** Label de configuración: literal o traducciones indexadas por idioma. */
export type ConfiguredLabel = string | Record<string, string>;

/**
 * Label dinámico de un campo (solo `collapsible` en V1): recibe el contenido del
 * collapsible (sus campos, no el documento completo) y el path del contenedor;
 * devuelve un string o un mapa localizado. Debe ser una función autocontenida
 * porque se serializa con `fn.toString()` hacia el Admin.
 */
export type FieldLabelFunction = (args: {
	data: Record<string, any>;
	path: string;
}) => ConfiguredLabel;

/** Labels identificativos de una colección, singular y plural. */
export interface CollectionLabels {
	singular?: ConfiguredLabel;
	plural?: ConfiguredLabel;
}

/** Link externo de un `ui` basado en un valor del documento (R2 UI link). */
export interface UIFieldLink {
	/** Dot path resuelto sobre el documento draft; solo se recorren own-properties. */
	valuePath: string;
	/** Prefijo absoluto HTTPS terminado en `/`; el valor se añade como segmento codificado. */
	hrefPrefix: string;
	/** Texto plano del enlace; por defecto se muestra el valor referenciado. */
	label?: string;
}

/** Opciones específicas del Admin (R2 common). */
export interface AdminField {
	/** Descripción que se muestra bajo el label (R2). */
	description?: ConfiguredLabel;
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
	/** Componentes custom del Admin referenciados por path (`"flexi/fields#Name"`). */
	components?: {
		/** `false` desactiva el render del campo en el formulario (paridad Payload). */
		Field?: string | false;
		beforeInput?: string | string[];
		afterInput?: string | string[];
		/** Celda custom del List View (field-components R8). */
		Cell?: string;
		/** Reemplazo del label en el form (field-components R9, solo rama estándar). */
		Label?: string;
		/** Reemplazo del error de validación (field-components R10, solo rama estándar). */
		Error?: string;
		/** Reemplazo de `admin.description` (field-components R11, solo rama estándar). */
		Description?: string;
	};
	/** Deshabilitado en el Admin (R2). */
	disabled?: boolean;
	/** Ancho del campo en la fila (R2). */
	width?: number;
	/** Área del formulario del Admin donde se presenta el campo. Omisión = `main`. */
	position?: 'main' | 'sidebar';
	/** Estilos extra aplicados al campo (R2). */
	style?: Record<string, string>;
	/** Clases CSS extra (R2). */
	className?: string;
	/** Columnas de la tabla del Admin para `type: 'join'` (join admin R5 si no, las de la colección objetivo). */
	defaultColumns?: string[];
	/** Mostrar el control de crear relacionados en `type: 'join'` (join admin R5, default `true`). */
	allowCreate?: boolean;
	/** Ocultar la columna Type de la tabla de `type: 'join'` (join admin R5, default `false`). */
	disableRowTypes?: boolean;
}

/** Contexto de `validate` (R5.2). */
export interface ValidateContext {
	data: Record<string, unknown>;
	siblingData: Record<string, unknown>;
	operation?: 'create' | 'update' | 'read' | 'delete';
	path?: string;
	id?: string | number;
	/** `req` de la operación (transactions R2.2): HTTP, hook o sintético. */
	req?: OperationRequest;
	event?: 'onChange' | 'submit';
}

/**
 * Args de hooks per-field (R7.1, spec hooks/fields R3). `siblingData` es el
 * contenedor directo del campo: el propio documento en top-level y la fila/objeto
 * del contenedor (group, cada fila de array/blocks) en campos anidados.
 * Ejecutados por `src/lib/hooks/fields.ts`.
 */
export interface FieldHookArgs extends BaseOperationArgs {
	/** Colección propietaria; `null` si el campo pertenece a un global. */
	collection?: Collection | null;
	/** Global propietario; `null` si el campo pertenece a una colección. */
	global?: Global | null;
	/** El campo sobre el que corre el hook. */
	field?: CollectionField;
	/** Ruta del valor en los datos (p.ej. `metadata.seo.title`). */
	path?: string;
	/** Ruta del campo en el esquema (data + contenedores virtuales). */
	schemaPath?: string;
	/** Valor previo del campo, solo en `beforeChange`/`afterChange`. */
	previousValue?: unknown;
	/** Verdadero en `afterRead` cuando se leen varios documentos (list). */
	findMany?: boolean;
	/** Verdadero si la operación anula el access control. */
	overrideAccess?: boolean;
	/** Sibling data del documento antes de los cambios (`beforeChange`/`afterChange`). */
	previousSiblingDoc?: Record<string, unknown>;
	/** Sibling data del documento con todos los locales (reservado; sin localization). */
	siblingDocWithLocales?: Record<string, unknown>;
	/** Campos vecinos del contenedor directo del campo. */
	siblingFields?: readonly CollectionField[];
	data?: Record<string, unknown>;
	siblingData?: Record<string, unknown>;
	value?: unknown;
	req?: HookRequest;
}

/** Hooks per-field (R7.1, spec hooks/fields R1; sin `beforeRead`). */
export interface FieldHooks {
	beforeValidate?: ((args: FieldHookArgs) => unknown)[];
	beforeChange?: ((args: FieldHookArgs) => unknown)[];
	afterChange?: ((args: FieldHookArgs) => unknown)[];
	afterRead?: ((args: FieldHookArgs) => unknown)[];
	beforeDuplicate?: ((args: FieldHookArgs) => unknown)[];
}

/** Args del hook `afterError` (root y de colección; docs/hooks/overview.md y collections.md). */
export interface AfterErrorHookArgs {
	error: Error;
	context: HookContext;
	graphqlResult?: unknown;
	req: HookRequest;
	collection?: Collection;
	result?: unknown;
}

export type AfterErrorHook = (args: AfterErrorHookArgs) => unknown;

/** Root hooks de la config (parity Payload, docs/hooks/overview.md § Root Hooks). */
export interface RootHooks {
	afterError?: AfterErrorHook[];
}

/** Args comunes de un hook de colección no-auth (docs/hooks/collections.md). */
export interface CollectionHookArgs extends BaseOperationArgs {
	collection: Collection;
	/** Filtros/opciones de read para `beforeRead`/`afterRead`. */
	query?: unknown;
	/** Args de la operación para `beforeOperation`/`afterOperation`. */
	args?: Record<string, unknown>;
	/** Resultado de la operación para `afterOperation`. */
	result?: unknown;
}

/** Args de un hook de auth de colección (docs/hooks/collections.md § Auth-enabled Hooks). */
export interface CollectionAuthHookArgs extends BaseOperationArgs {
	collection: Collection;
	user?: Record<string, unknown>;
	token?: string;
	exp?: number;
	/** Respuesta construida por la operación (`afterLogin`/`afterMe`). */
	response?: Response;
	/** Args de la operación para hooks que pueden reemplazar el flujo (`refresh`/`me`). */
	args?: Record<string, unknown>;
}

/**
 * Hooks de colección (docs/hooks/collections.md; contrato común R1 hooks/overview).
 * `refresh` y `me` permiten reemplazar el flujo por defecto; su ejecución queda en
 * la capa de operaciones de auth (spec hooks/collections, Fase 5).
 */
export interface CollectionHooks {
	beforeOperation?: HookFunction<CollectionHookArgs>[];
	beforeValidate?: HookFunction<CollectionHookArgs>[];
	beforeChange?: HookFunction<CollectionHookArgs>[];
	beforeRead?: HookFunction<CollectionHookArgs>[];
	afterRead?: HookFunction<CollectionHookArgs>[];
	afterChange?: HookFunction<CollectionHookArgs>[];
	beforeDelete?: HookFunction<CollectionHookArgs>[];
	afterDelete?: HookFunction<CollectionHookArgs>[];
	afterOperation?: HookFunction<CollectionHookArgs>[];
	/** afterError de colección (docs/hooks/collections.md § afterError). */
	afterError?: AfterErrorHook[];
	/** Solo colecciones con `auth`. */
	beforeLogin?: HookFunction<CollectionAuthHookArgs>[];
	afterLogin?: HookFunction<CollectionAuthHookArgs>[];
	afterLogout?: HookFunction<CollectionAuthHookArgs>[];
	afterRefresh?: HookFunction<CollectionAuthHookArgs>[];
	afterMe?: HookFunction<CollectionAuthHookArgs>[];
	afterForgotPassword?: HookFunction<CollectionAuthHookArgs>[];
	/** Reemplazo del flujo por defecto de `refresh-token` (pendiente de ejecución). */
	refresh?: HookFunction<CollectionAuthHookArgs>[];
	/** Reemplazo del flujo por defecto de `me` (pendiente de ejecución). */
	me?: HookFunction<CollectionAuthHookArgs>[];
}

/** Args comunes de un hook de global (docs/hooks/globals.md). */
export interface GlobalHookArgs extends BaseOperationArgs {
	global: Global;
	/** Filtros/opciones de read para `beforeRead`/`afterRead`. */
	query?: unknown;
	/** `true` cuando el hook corre sobre una búsqueda múltiple (findMany). */
	findMany?: boolean;
	/** Args de la operación para `beforeOperation`. */
	args?: Record<string, unknown>;
}

/** Hooks de global (docs/hooks/globals.md; contrato común R1 hooks/overview). */
export interface GlobalHooks {
	beforeOperation?: HookFunction<GlobalHookArgs>[];
	beforeValidate?: HookFunction<GlobalHookArgs>[];
	beforeChange?: HookFunction<GlobalHookArgs>[];
	beforeRead?: HookFunction<GlobalHookArgs>[];
	afterRead?: HookFunction<GlobalHookArgs>[];
	afterChange?: HookFunction<GlobalHookArgs>[];
}

/**
 * Opciones comunes a todos los data fields (R2). `name` es obligatorio en todos
 * los tipos de la unión. Las props condicionales (`hasMany`, `maxDepth`,
 * `useAsSlug`, `slugify`) viven aquí como opcionales para que el código genérico
 * (adaptadores, casting) pueda accederlas; la validez por tipo se verifica en
 * `validateConfig` (runtime). `relationTo` vive solo en `relationship`/`upload`.
 */
export interface FieldBase {
	name: string;
	label?: ConfiguredLabel;
	required?: boolean;
	/**
	 * Índice single-field (indexes/spec R1): el adapter materializa un índice
	 * idempotente sobre la columna/campo. `id`/`createdAt`/`updatedAt` se
	 * indexan por defecto (R3) aunque no se declare aquí.
	 */
	index?: boolean;
	/**
	 * Índice único single-field (indexes/spec R2): ningún documento de la
	 * colección comparte valor en ese path. Para campos string el adapter lo
	 * materializa como índice único parcial que excluye el string vacío (R2.2)
	 * para que un draft incompleto no reserve `''`.
	 */
	unique?: boolean;
	/**
	 * Localización de contenido (localization/spec R5): el valor se persiste
	 * como objeto claveado por locale y las APIs lo leen/escriben por `locale`.
	 * Requiere `localization` en la config raíz; los tipos solo presentación
	 * (`tabs`/`row`/`collapsible`/`ui`/`join`) no lo soportan.
	 */
	localized?: boolean;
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
	/** Multi-valor (R1.4): `relationship`, `upload`, `select`, `number`. */
	hasMany?: boolean;
	/** Profundidad máxima de populate para `relationship`/`upload` (R1.4). */
	maxDepth?: number;
	/** Solo `type: 'slug'`: campo del que se genera el slug. Default `title`. */
	useAsSlug?: string;
	/** Solo `type: 'slug'`: override del slugify por defecto. `req` llega cuando la
	 *  capa de operaciones exponga el request (slug/spec R2). */
	slugify?: (args: { valueToSlugify: string; data: Record<string, unknown>; req?: Request }) => string;
}

export interface TextAdminOptions {
	/** Placeholder del input (R2 text). */
	placeholder?: ConfiguredLabel;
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
	placeholder?: ConfiguredLabel;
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

/** `type: 'slug'` — campo slug con generación explícita (R1.3, `../slug/`). */
export interface SlugFieldType extends FieldBase {
	type: 'slug';
	/** Nombre del flag boolean que controla el bloqueo (default: '{name}_locked'). true = bloqueado (solo lectura). */
	lockName?: string;
	/** @deprecated Usar `lockName`. Se mantiene por compatibilidad. */
	checkboxName?: string;
	/** Desactiva el índice unique de BD para permitir compuestos o no únicos (default: false). */
	disableUnique?: boolean;
	minLength?: number;
	maxLength?: number;
	admin?: AdminField & TextAdminOptions;
}

/** `type: 'upload'` — referencia a una colección upload (R1.3/R1.4, `../upload/`). */
export interface UploadFieldType extends FieldBase {
	type: 'upload';
	relationTo: CollectionSlug | CollectionSlug[];
	minRows?: number;
	maxRows?: number;
	filterOptions?: Where | UploadFilterOptionsFunction;
	displayPreview?: boolean;
	admin?: AdminField & { isSortable?: boolean };
}

/** Filtro server-side de candidatos para un campo `upload`. */
export type UploadFilterOptionsFunction = (args: {
	relationTo: string;
	id?: string | number;
	data: Record<string, unknown>;
	siblingData: Record<string, unknown>;
	operation: 'create' | 'update';
	req?: FlexiCmsRequest;
	path: string;
}) => Where | boolean;

/** `type: 'checkbox'` — booleano con UI de toggle (R1.5, `../checkbox/`). */
export interface CheckboxFieldType extends FieldBase {
	type: 'checkbox';
}

export interface NumberAdminOptions {
	/** Placeholder del input (number/spec R2). */
	placeholder?: ConfiguredLabel;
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
	relationTo: CollectionSlug | CollectionSlug[];
	filterOptions?: Where | RelationshipFilterOptionsFunction;
	sortOptions?: SortKey[] | RelationshipSortOptionsFunction;
	admin?: AdminField & { isSortable?: boolean };
}

export type RelationshipFilterOptionsFunction = (args: RelationshipOptionArgs) => Where | boolean | Promise<Where | boolean>;
export type RelationshipSortOptionsFunction = (args: RelationshipOptionArgs) => SortKey[] | Promise<SortKey[]>;
export interface RelationshipOptionArgs {
	relationTo: string;
	id?: string | number;
	data: Record<string, unknown>;
	siblingData: Record<string, unknown>;
	operation: 'create' | 'update';
	req?: FlexiCmsRequest;
	path: string;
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
	placeholder?: ConfiguredLabel;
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

/** Opciones admin específicas de `type: 'richText'` (rich-text/spec R6). */
export interface RichTextAdminOptions {
	/** Estado inicial de los `flexiBlock` existentes al cargar (default `false`). */
	initBlocksCollapsed?: boolean;
	/** Estado inicial de un `flexiBlock` recién insertado (default `false`). */
	insertBlocksCollapsed?: boolean;
}

/** `type: 'richText'` (R10, `../rich-text/`). Integra bloques embebidos (R6). */
export interface RichTextFieldType extends FieldBase {
	type: 'richText';
	/** Bloques embebibles como nodo `flexiBlock` del documento (R6); vacío si se usan `blockReferences`. */
	blocks?: BlockConfig[];
	/** Slugs de bloques globales (`FlexiCmsConfig.blocks`) embebibles (R6); exige `blocks: []`. */
	blockReferences?: string[];
	/** Schema del editor y UI configurable (R5.7–R5.10): features, toolbar, bubbleMenu, iconos e insertMenu. */
	editor?: RichTextEditorConfig;
	admin?: AdminField & RichTextAdminOptions;
}

/** Opciones admin de un bloque (blocks/spec R3). `images`/custom components fuera de scope. */
export interface BlockAdminOptions {
	/** Oculta el input de `blockName` (R3). */
	disableBlockName?: boolean;
	/** Agrupa bloques en el drawer de añadir (R3). */
	group?: string;
	/** Override del estado inicial del bloque al cargar (solo init, nunca insert). */
	initCollapsed?: boolean;
}

/** Config de un bloque dentro de `blocks`/`richText` (R10, `../blocks/`). */
export interface BlockConfig {
	slug: string;
	labels?: CollectionLabels;
	fields: Field[];
	/** R3: opciones admin del bloque. */
	admin?: BlockAdminOptions;
	/** Solo adapters SQL (no aplica a JSONB; blocks/spec R3). */
	dbName?: string;
	/** Nombre de interfaz top-level al generar tipos (typescript/generating-types R5). */
	interfaceName?: string;
}

/** Alias del contrato público (blocks/spec R1). */
export type Block = BlockConfig;

/** Función de `filterOptions` (blocks/spec R2): slugs disponibles según `siblingData`, o `true` = todos. */
export type FilterOptionsFunction = (args: {
	siblingData: Record<string, unknown>;
}) => string[] | true;

export interface ArrayLabels {
	singular?: ConfiguredLabel;
	plural?: ConfiguredLabel;
}

/** Label de una fila de `array`: función `(row, index) => string` (admin.rowLabel). */
export type RowLabelFunction = (row: Record<string, unknown>, index: number) => string;

export interface ArrayAdminOptions {
	/** Estado inicial de las filas existentes al cargar (array/spec R2). */
	initCollapsed?: boolean;
	/** Estado inicial de las filas nuevas al insertar (array/spec R2, default `false`). */
	insertCollapsed?: boolean;
	/** Permitir reordenar filas (array/spec R2, default `true`). */
	isSortable?: boolean;
	/** Texto del botón "añadir fila" (array/spec R2). */
	addRowLabel?: string;
	/** Label de cada fila en la UI: nombre de un campo de la fila o función `(row, index) => string`.
	 *  Vacío/indefinido → fallback `labels.singular` + índice (array/spec R2, extensión FlexiCMS). */
	rowLabel?: string | RowLabelFunction;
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
	/** Nombre de interfaz top-level al generar tipos (typescript/generating-types R5). */
	interfaceName?: string;
}

export interface BlocksAdminOptions {
	/** Estado inicial de los bloques existentes al cargar (blocks/spec R2, default `false`). */
	initCollapsed?: boolean;
	/** Estado inicial de los bloques nuevos al insertar (blocks/spec R2, default `false`). */
	insertCollapsed?: boolean;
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
	labels?: CollectionLabels;
	/** Slugs de bloques definidos a nivel config (`FlexiCmsConfig.blocks`); exige `blocks: []` (R2/paridad). */
	blockReferences?: string[];
	/** Slugs disponibles según contexto (`siblingData`); `true` = todos (R2/R4.4). */
	filterOptions?: FilterOptionsFunction;
	admin?: AdminField & BlocksAdminOptions;
	/** Nombre de interfaz top-level al generar tipos (typescript/generating-types R5). */
	interfaceName?: string;
}

/** `type: 'group'` (R10, `../group/`). */
export interface GroupFieldType extends Omit<FieldBase, 'name'> {
	type: 'group';
	/** Nombre del grupo. Si se omite, el grupo es solo presentacional: sus campos se aplanan en el padre. */
	name?: string;
	/** Campos del grupo; requerido (group/spec R1.2). */
	fields: Field[];
	admin?: AdminField;
	/** Nombre de interfaz top-level al generar tipos (typescript/generating-types R5). */
	interfaceName?: string;
}

/**
 * Config de una pestaña de `type: 'tabs'` (tabs/spec R1). `label` solo es
 * requerido si no hay `name` (default: name convertido a palabras); con `name`,
 * los campos de la pestaña se agrupan bajo esa clave como un `group` (tabs/spec R1.3).
 */
export interface TabConfig {
	label?: ConfiguredLabel;
	name?: string;
	description?: ConfiguredLabel;
	fields: Field[];
	admin?: { description?: ConfiguredLabel; condition?: AdminField['condition'] };
	/** Nombre de interfaz top-level para un tab con `name` (typescript/generating-types R5). */
	interfaceName?: string;
}

/** Opciones admin específicas de `type: 'collapsible'` (collapsible/spec R2). */
export interface CollapsibleAdminOptions {
	/** Estado inicial plegado (collapsible/spec R2, default `false`). */
	initCollapsed?: boolean;
}

/** `type: 'tabs'` (R10, `../tabs/`). Solo presentación: no guarda valor propio (tabs/spec R1.2). Sin `name` (R1.4). */
export interface TabsFieldType extends Omit<FieldBase, 'name' | 'localized'> {
	type: 'tabs';
	tabs: TabConfig[];
}

/** `type: 'row'` (R10, `../row/`). Solo presentación: transparente a datos (row/spec R1.2), sin `name`. */
export interface RowFieldType extends Omit<FieldBase, 'name' | 'localized'> {
	type: 'row';
	fields: Field[];
}

/** `type: 'collapsible'` (R10, `../collapsible/`). Solo presentación: transparente a datos (collapsible/spec R1.2), sin `name`. Sin `localized` (R5). */
export interface CollapsibleFieldType extends Omit<FieldBase, 'name' | 'localized' | 'label'> {
	type: 'collapsible';
	label: ConfiguredLabel | FieldLabelFunction;
	fields: Field[];
	admin?: AdminField & CollapsibleAdminOptions;
}

/**
 * `type: 'ui'` — solo presentación, sin datos (R10, `../ui/`).
 * `name` es opcional (identifica el nodo en el árbol del Admin). Las opciones de
 * dato (`required`, `unique`, `index`, `defaultValue`, `validate`) se mantienen
 * en el tipo por compatibilidad con el resto de la unión, pero `validateConfig`
 * las rechaza si se declaran: el nodo no participa del documento.
 */
export interface UIFieldType extends Omit<FieldBase, 'name' | 'localized'> {
	type: 'ui';
	name?: string;
	label?: ConfiguredLabel;
	admin?: AdminField & { link?: UIFieldLink };
}

/** `type: 'join'` — virtual; se resuelve en read vía la Local API (R10, `../join/`, R8). Sin `localized` (R5: no persiste datos propios). */
export interface JoinFieldType extends Omit<FieldBase, 'localized'> {
	type: 'join';
	collection: string;
	on: string;
	/** Permite reordenar los documentos destino dentro del scope singular de `on`. */
	orderable?: boolean;
	where?: Where;
	/** Límite por defecto de resultados (join R2; `0` = todos). */
	defaultLimit?: number;
	/** Profundidad de populate de cada resultado (join R2). */
	maxDepth?: number;
	/** Orden por defecto de los documentos unidos (string `campo`/`-campo`, join R2). */
	defaultSort?: string;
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

/**
 * Alias obsoleto del modelo plano (R1.1). Usar `Field`.
 * Mantiene `relationTo` opcional para el código genérico interno que inspecciona
 * cualquier field sin estrechar antes; la config de `Collection`/`Global` usa
 * `Field[]`, donde `relationTo` solo existe (y está tipado con `CollectionSlug`)
 * en `relationship`/`upload`.
 */
export type CollectionField = Field & { relationTo?: string | string[] };

export interface CollectionAdmin extends AdminNavigationOptions {
	useAsTitle?: string;
	defaultColumns?: string[];
	searchFields?: string[];
	pagination?: CollectionAdminPagination;
	/** Listado jerárquico: guiones por nivel en la columna resuelta. */
	tree?: CollectionTreeOptions;
}

/** Opciones de `admin.tree` (spec `admin-panel/collection-tree/`). */
export interface CollectionTreeOptions {
	/** Relationship/upload singular hacia la propia colección (p. ej. `parent`). */
	parentField: string;
	/** Columna donde se pintan los guiones. Default: `useAsTitle` → primera visible. */
	field?: string;
	/** Campo de orden jerárquico: debe coincidir con el de `collection.defaultSort`. */
	sortField: string;
}

export interface CollectionAdminPagination {
	defaultLimit?: number;
	limits?: number[];
}

/**
 * Opciones de `admin.preview` (spec `admin/preview/` R1.2–R1.4). `req` es la
 * petición en servidor con la Local API en `req.flexicms`; `token` es el JWT de
 * la sesión (`flexicms-token`), `null` si no hay sesión.
 */
export interface PreviewOptions {
	locale?: string;
	req: FlexiCmsRequest;
	token: string | null;
}

/**
 * Resuelve la URL del enlace "Preview" de la vista de edición. Se evalúa en
 * servidor (nunca se serializa al cliente); `null`/`undefined` oculta el botón
 * y puede devolver una promesa (spec `admin/preview/` R1–R2).
 */
export type PreviewFunction = (
	doc: Record<string, unknown>,
	options: PreviewOptions,
) => string | null | undefined | Promise<string | null | undefined>;

/**
 * Breakpoint de la toolbar del panel de Live Preview (spec `live-preview/`
 * R1.5). La opción "Responsive" (100%×100%) siempre está disponible y es el
 * default inicial, sin configuración.
 */
export interface LivePreviewBreakpoint {
	label: string;
	name: string;
	width: number;
	height: number;
}

/**
 * Resuelve la URL del iframe de Live Preview. Se evalúa en servidor vía el
 * endpoint interno `POST /api/admin/live-preview/url` (nunca se serializa al
 * cliente); `null` oculta el botón/panel (spec `live-preview/` R1.4).
 */
export interface LivePreviewUrlOptions extends Omit<PreviewOptions, 'req'> {
	data: Record<string, unknown>;
	req: FlexiCmsRequest;
	collectionConfig?: Collection;
	globalConfig?: Global;
}

export type LivePreviewUrlFunction = (
	options: LivePreviewUrlOptions,
) => string | null | Promise<string | null>;

/**
 * Override de Live Preview por colección/global (spec `live-preview/` R1.3):
 * mismo shape que la config raíz sin `collections`/`globals`, fusionado
 * root→entity con prevalencia del entity. `boolean` es el atajo de Payload.
 */
export interface LivePreviewEntityConfig {
	url?: string | LivePreviewUrlFunction;
	breakpoints?: LivePreviewBreakpoint[];
}

/** Config raíz de Live Preview (spec `live-preview/` R1.1–R1.2). */
export interface LivePreviewConfig extends LivePreviewEntityConfig {
	/** URL (o resolvedor) del frontend; la raíz siempre la declara (R1.2). */
	url: string | LivePreviewUrlFunction;
	/** Slugs de colecciones que muestran el botón (R1.6). */
	collections?: string[];
	/** Slugs de globals que muestran el botón (R1.6). */
	globals?: string[];
}

/** Shared navigation options accepted by Collection and Global Admin config. */
export interface AdminNavigationOptions {
	group?: string | Record<string, string> | false;
	hidden?: boolean | ((user: Record<string, unknown> | null) => boolean);
	description?: ConfiguredLabel;
	/** Enlace directo de vista previa al frontend (spec `admin/preview/`). */
	preview?: PreviewFunction;
	/**
	 * Panel de vista previa en vivo dentro del Admin (spec `live-preview/`
	 * R1.3): override por entidad fusionado con el raíz `admin.livePreview`.
	 */
	livePreview?: boolean | LivePreviewEntityConfig;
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

/** Opciones de `auth.refreshTokens` (RT1). `expiration` en segundos; default 30 días. */
export interface RefreshTokensAuthConfig {
	expiration?: number;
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

export type PasswordHashingAlgorithm = 'bcrypt' | 'argon2id' | 'scrypt';

export interface BcryptPasswordHashingOptions {
	/** Coste (rounds) de bcrypt. Default 12; rango 4–31. */
	cost?: number;
}

export interface Argon2idPasswordHashingOptions {
	/** Memoria en KiB por hash. Default 19456 (19 MiB), mínimo OWASP. */
	memoryCost?: number;
	/** Pasadas (iteraciones). Default 2. */
	timeCost?: number;
	/** Hilos/paralelismo. Default 1. */
	parallelism?: number;
}

export interface ScryptPasswordHashingOptions {
	/** Coste N (potencia de 2). Default 32768 (2^15). */
	cost?: number;
	/** Tamaño de bloque r. Default 8. */
	blockSize?: number;
	/** Paralelismo p. Default 1. */
	parallelism?: number;
	/** Límite de memoria de Node (bytes). Por defecto se calcula a partir de N y r. */
	maxmem?: number;
}

/**
 * Política de hashing de contraseñas. `algorithm` elige la KDF; las opciones de
 * cada algoritmo se anidan por nombre para permitir configuración global +
 * override parcial por colección (`auth.passwordHashing`).
 */
export interface PasswordHashingConfig {
	/** Default `'bcrypt'`. */
	algorithm?: PasswordHashingAlgorithm;
	bcrypt?: BcryptPasswordHashingOptions;
	argon2id?: Argon2idPasswordHashingOptions;
	scrypt?: ScryptPasswordHashingOptions;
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
	/** Refresh tokens opacos con rotación (RT1–RT4). Requiere `useSessions !== false`. */
	refreshTokens?: boolean | RefreshTokensAuthConfig;
	forgotPassword?: ForgotPasswordAuthConfig;
	/** Override de la política global `passwordHashing` para esta colección. */
	passwordHashing?: PasswordHashingConfig;
}

/** Verbos HTTP soportados por un custom endpoint (R31). */
export type CustomEndpointMethod = 'get' | 'head' | 'post' | 'put' | 'delete' | 'connect' | 'options';

/**
 * `req` de un custom endpoint (R30–R33): Web Request + contexto. `flexicms` es la
 * instancia con las operaciones de la Local API (`req.flexicms.find`, …), `user` el
 * usuario autenticado por el middleware (nulo si no lo hay; los endpoints NO se
 * autentican por defecto), `routeParams` los segmentos dinámicos `:name` del path y
 * `config` la config en uso. `data`/`file`/`locale` se rellenan solo con los helpers.
 */
export interface FlexiCmsRequest extends Request {
	flexicms: FlexiCms;
	user?: Record<string, unknown> | null;
	routeParams: Record<string, string>;
	config: FlexiCmsConfig;
	data?: Record<string, unknown>;
	file?: { name: string; size: number; mimeType: string; data: Buffer };
	locale?: string;
	fallbackLocale?: string;
	/** ID de transacción activa compartida por la ventana transaccional (transactions R2.2). */
	transactionID?: string;
}

/** Custom endpoint (R30–R33): ruta tras el mount (`routes.api` / slug), verbo y handler. */
export interface Endpoint {
	/** Ruta tras `routes.api` (config) o tras el slug de la colección/global. `:name` captura segmentos en `req.routeParams`. */
	path: string;
	method: CustomEndpointMethod;
	handler: (req: FlexiCmsRequest) => Response | Promise<Response>;
	/** Datos extra (p. ej. para plugins). */
	custom?: unknown;
}

export interface UploadFileInput {
	name: string;
	size: number;
	mimeType: string;
	data: Uint8Array;
}

export interface UploadReadResult {
	stream: ReadableStream<Uint8Array>;
	contentType?: string;
	contentLength?: number;
	etag?: string;
	lastModified?: Date;
}

export interface UploadStorageAdapter {
	name: string;
	put(args: { collection: string; key: string; file: UploadFileInput }): Promise<void>;
	get(args: { collection: string; key: string }): Promise<UploadReadResult | null>;
	delete(args: { collection: string; key: string }): Promise<void>;
	generateURL?(args: { collection: string; id: string | number; key: string }): string | Promise<string>;
	/**
	 * URL temporal firmada para descarga directa. El core solo la usa tras
	 * comprobar el access `read` del documento; devolver `null`/`undefined`
	 * mantiene el serving en streaming por el proxy.
	 */
	generateSignedURL?(args: {
		collection: string;
		id: string | number;
		key: string;
		filename: string;
		req?: Request;
	}): string | null | undefined | Promise<string | null | undefined>;
}

export type ImageSizeFit = 'cover' | 'contain' | 'fill' | 'inside' | 'outside';

/** Regla de allowlist para `upload.pasteURL` (parity Payload). */
export interface PasteURLAllowItem {
	hostname: string;
	pathname?: string;
	port?: string;
	protocol?: 'http' | 'https';
	search?: string;
}

export interface PasteURLConfig {
	allowList?: PasteURLAllowItem[];
}

export interface UploadConfig {
	adapter?: UploadStorageAdapter;
	staticDir?: string;
	prefix?: string;
	useCompositePrefixes?: boolean;
	filesRequiredOnCreate?: boolean;
	mimeTypes?: string[];
	imageSizes?: Record<string, { width: number; height: number; fit?: ImageSizeFit }>;
	adminThumbnail?: string | ((args: { doc: Record<string, unknown>; collection: Collection }) => string | Promise<string>);
	displayPreview?: boolean;
	bulkUpload?: boolean;
	hideFileInputOnCreate?: boolean;
	hideRemoveFile?: boolean;
	disableAccessControl?: boolean;
	/** Habilita el recorte de imágenes en el Admin (default `true`). */
	crop?: boolean;
	/** Habilita subir desde una URL remota en el Admin (default `true`); `false` lo desactiva. */
	pasteURL?: boolean | PasteURLConfig;
}

export interface UploadGlobalLimits {
	requestSizeLimit?: number;
	limits?: {
		fileSize?: number;
		files?: number;
		fields?: number;
		fieldSize?: number;
	};
}

/** Índice compuesto declarado a nivel de colección/global (indexes/spec R4). */
export interface CollectionIndex {
	/** Campos que forman el índice (ordenados, tal como se declaran). */
	fields: string[];
	/** `true` crea un índice único sobre la combinación completa de `fields`. */
	unique?: boolean;
}

/** Config de bloqueo de documentos durante la edición (admin/locked-documents/spec R1). */
export interface LockDocumentsConfig {
	/** Duración del lock en segundos sin actividad; default 300 (5 min). */
	duration?: number;
}

export interface Collection {
	slug: string;
	labels?: CollectionLabels;
	fields: Field[];
	/** Índices compuestos a nivel de colección (indexes/spec R4). */
	indexes?: CollectionIndex[];
	/** Opt-in version history and optional drafts/autosave. */
	versions?: CollectionVersions;
	/** Orden manual por fractional indexing; omitido/false conserva el sort histórico. */
	orderable?: boolean;
	/** Sort de colección configurado como fallback cuando no hay `sort` explícito. */
	defaultSort?: string;
	upload?: true | UploadConfig;
	defaultPopulate?: SelectType;
	/** Campos siempre incluidos en la proyección de read aunque `select` los excluya (queries/select R15). */
	forceSelect?: string[];
	admin?: CollectionAdmin;
	auth?: boolean | CollectionAuthConfig;
	/** Access Control de la colección (A1–A2). */
	access?: CollectionAccess;
	/** Hooks de colección (docs/hooks/collections.md). */
	hooks?: CollectionHooks;
	/** Custom endpoints REST bajo `/api/{slug}` (R31). */
	endpoints?: Endpoint[];
	/** Soft delete: documentos marcados con deletedAt en lugar de eliminarse. */
	trash?: boolean;
	/** Bloqueo de edición: `false` lo deshabilita; objeto para ajustar `duration`. Default habilitado. */
	lockDocuments?: boolean | LockDocumentsConfig;
	/** Deshabilita la acción de duplicar (botón admin y duplicateFromID). */
	disableDuplicate?: boolean;
}

export interface Global {
	slug: string;
	label: string;
	fields: Field[];
	/** Índices compuestos a nivel de global (indexes/spec R4). */
	indexes?: CollectionIndex[];
	admin?: AdminNavigationOptions;
	/** Bloqueo de edición: `false` lo deshabilita; objeto para ajustar `duration`. Default habilitado. */
	lockDocuments?: boolean | LockDocumentsConfig;
	/** Opt-in version history and optional drafts/autosave. */
	versions?: GlobalVersions;
	defaultPopulate?: SelectType;
	/** Access Control del global (A1–A2). */
	access?: GlobalAccess;
	/** Hooks de global (docs/hooks/globals.md). */
	hooks?: GlobalHooks;
	/** Custom endpoints REST bajo `/api/globals/{slug}` (R32). */
	endpoints?: Endpoint[];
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

/** Structural translation node kept framework/package independent in Core. */
export interface AdminTranslationDictionary {
	readonly [key: string]: string | AdminTranslationDictionary;
}

export interface AdminI18nConfig {
	/** Idioma de fallback de la interfaz Admin. Por defecto es `en`. */
	fallbackLanguage?: string;
	/** Idiomas habilitados en el selector, con sus recursos importados por la aplicación. */
	supportedLanguages?: Record<string, AdminTranslationDictionary>;
	/** Overrides parciales por idioma; pueden incluir namespaces adicionales. */
	translations?: Record<string, AdminTranslationDictionary>;
}

export interface AdminRootComponents {
	/** Componentes inyectados en el área de acciones de la cabecera del Admin. */
	actions?: string | string[];
	/** Componentes inyectados en el Dashboard, después del contenido predeterminado. */
	afterDashboard?: string | string[];
	/** Componentes inyectados en el Login, después del formulario. */
	afterLogin?: string | string[];
	/** Componentes inyectados en la Nav, después de los enlaces. */
	afterNavLinks?: string | string[];
	/** Componentes inyectados en el Dashboard, antes del contenido predeterminado. */
	beforeDashboard?: string | string[];
	/** Componentes inyectados en el Login, antes del formulario. */
	beforeLogin?: string | string[];
	/** Componentes inyectados en la Nav, antes de los enlaces. */
	beforeNavLinks?: string | string[];
	/** Gráficos de marca. Objetos anidados; no claves planas con nombres punteados. */
	graphics?: {
		/** Icono compacto usado por la Nav. */
		Icon?: string;
		/** Logo completo usado por la vista de Login. */
		Logo?: string;
	};
	/** Componentes inyectados por encima de la cabecera estándar del Admin. */
	header?: string | string[];
	/** Componentes de logout. Objeto anidado. */
	logout?: {
		/** Botón de logout. */
		Button?: string;
	};
	/** Reemplaza la navegación completa del Admin. */
	Nav?: string;
	/** Providers Svelte compuestos por isla (ver specs/custom-components/custom-providers). */
	providers?: string | string[];
	/** Componentes inyectados en el menú de configuración (icono de engranaje). */
	settingsMenu?: string | string[];
	// `views` se difiere a una spec específica y no se declara aquí.
}

/** Opciones de `admin.autoLogin` (spec authentication I4–I6). */
export interface AdminAutoLoginConfig {
	/** Email del usuario con el que iniciar sesión automáticamente. */
	email?: string;
	/** Username del usuario con el que iniciar sesión automáticamente. */
	username?: string;
	/** Contraseña del usuario. Obligatoria si `prefillOnly` no es `true`. */
	password?: string;
	/** Si es `true`, solo rellena el formulario de login sin iniciar sesión automáticamente. */
	prefillOnly?: boolean;
}

export interface AdminConfig {
	/** Slug de la colección con `auth` que autentica el Admin Panel. */
	user?: string;
	/**
	 * Renueva el token de sesión en segundo plano antes de que expire (spec
	 * authentication I1–I3). No recarga la página. Default `false`.
	 */
	autoRefresh?: boolean;
	/**
	 * Inicio de sesión automático para desarrollo/demos (spec authentication
	 * I4–I6). `false` o ausente lo desactiva. Recomendado condicionarlo a
	 * `process.env.NODE_ENV === 'development'`.
	 */
	autoLogin?: false | AdminAutoLoginConfig;
	/** Internacionalización de la interfaz Admin. */
	i18n?: AdminI18nConfig;
	/** Componentes custom a nivel raíz del Admin Panel. */
	components?: AdminRootComponents;
	/** Live Preview raíz (spec `live-preview/` R1.1): `url` + listas por slug. */
	livePreview?: LivePreviewConfig;
}

/**
 * Locale declarado en `localization.locales` (localization/spec R3.1): código
 * string (equivalente a `{ code }`) u objeto completo.
 */
export interface LocaleConfig {
	/** Requerido. Código único que identifica el idioma en las APIs (`locale`/`fallbackLocale`). */
	code: string;
	/** Label del selector del Admin, u objeto claveado por idiomas de i18n. Default: el propio `code` (R3.3). */
	label?: ConfiguredLabel;
	/** `true` aplica alineación RTL en los inputs del Admin durante la edición de ese locale (R3.4). */
	rtl?: boolean;
	/** Código(s) al que recurre este idioma cuando faltan valores. Un locale o un array de locales (R3.2). */
	fallbackLocale?: string | string[];
}

/** Entrada de `localization.locales`: string de código u objeto `LocaleConfig` (R3.1). */
export type LocaleInput = string | LocaleConfig;

/**
 * Localización de contenido (localization/spec R1–R4): traduce los **datos** de
 * documentos/globals; independiente del i18n de la interfaz Admin (`admin.i18n`).
 * Sin esta clave, ningún campo guarda objetos por locale y `locale`/`fallbackLocale`
 * no son opciones válidas (R1.3).
 */
export interface LocalizationConfig {
	/** Requerido. Códigos de idioma y/u objetos locale. Sin límite de cantidad (R1.4). */
	locales: LocaleInput[];
	/** Requerido. Debe coincidir con uno de los códigos de `locales` (R2.1). */
	defaultLocale: string;
	/** `true` por defecto: rellena valores con el fallback configurado. `false`: solo con fallback explícito en la petición (R2). */
	fallback?: boolean;
	/** Filtra los locales visibles en el selector del Admin; se evalúa en servidor (R4). */
	filterAvailableLocales?: (
		args: { req: FlexiCmsRequest; locales: LocaleConfig[] },
	) => Promise<LocaleConfig[]> | LocaleConfig[];
}

/**
 * Concurrency control config (workflows/spec R7). Compartido por tasks y workflows.
 * Abreviado: funci��n que devuelve la key. Completo: `{ key, exclusive?, supersedes? }`.
 */
export type ConcurrencyConfig = ((args: { input: unknown }) => string) | {
	key: (args: { input: unknown; queue?: string }) => string;
	exclusive?: boolean;
	supersedes?: boolean;
};

/**
 * Configuraci��n de un schedule peri��dico (schedules/spec R1). El parser cron
 * y el lifecycle viven en specs/jobs-queue/schedules; aqu�� solo el contrato.
 */
export type ScheduleConfig = {
	cron: string;
	queue: string;
	hooks?: {
		beforeSchedule?: (args: { queueable: Queueable; req: FlexiCmsRequest }) => Promise<{
			shouldSchedule: boolean;
			input?: Record<string, unknown>;
		}>;
		afterSchedule?: (args: { queueable: Queueable; req: FlexiCmsRequest }) => Promise<void>;
	};
};

/**
 * Concurrency config de un task (tasks/tasks.md F1). Alias del contrato
 * compartido `ConcurrencyConfig` (workflows/spec R7): abreviada (función que
 * devuelve la key) o completa (`{ key, exclusive?, supersedes? }`).
 */
export type TaskConcurrencyConfig = ConcurrencyConfig;

export type Queueable = {
	taskConfig?: TaskConfig;
	workflowConfig?: WorkflowConfig;
	scheduleConfig: ScheduleConfig;
};

/**
 * Invoker de un task registrado (workflows/spec R2 y tasks/spec R7):
 * `tasks.<slug>(taskId, { input })`. El `taskId` es el id de invocación
 * asignado por el autor — estable entre re-ejecuciones, es la clave de
 * cacheo en `job.taskStatus`. El `input`/`output` se tipan desde el
 * `inputSchema`/`outputSchema` del task invocado cuando su registro se pasa
 * al helper (`defineTask`/`defineWorkflow`, segundo argumento).
 */
export type TaskInvoker<TInput = Record<string, unknown>, TOutput = unknown> = (
	taskId: string,
	args: { input: TInput },
) => Promise<{ output: TOutput }>;

/**
 * Invokers `tasks.<slug>` derivados del registro de tasks (workflows/spec F1):
 * las claves son los slugs y cada invoker tipa `input`/`output` desde la
 * especialización de `TaskConfig` que devuelve `defineTask`. Sin registro
 * (default) degrada a firma permissiva (cualquier slug, `any`), igual que el
 * resto del tipado sin schemas.
 */
export type TaskInvokers<Tasks extends readonly TaskConfig<any, any, any>[]> = {
	[T in Tasks[number] as T['slug']]: T extends TaskConfig<infer TInput, any, any>
		? T extends TaskConfig<any, infer TOutput, any>
			? TaskInvoker<TInput, TOutput>
			: never
		: never;
};

/**
 * Invoker `inlineTask(taskId, { task })` (workflows/spec R4, tasks/spec R7):
 * lógica inline sin registro previo; su output se persiste **sin tipar** en
 * `job.taskStatus.inline[taskId]` (paridad con Payload).
 */
export type InlineTaskInvoker = (
	taskId: string,
	args: {
		task: (args: { req: FlexiCmsRequest }) => Promise<{ output: unknown }> | { output: unknown };
	},
) => Promise<{ output: unknown }>;

/**
 * Registro de tasks para el tipado de invokers: la forma que aceptan
 * `defineTask`/`defineWorkflow` como segundo argumento.
 */
export type TaskInvokerRegistry = readonly TaskConfig<any, any, any>[];

/**
 * Args del handler de un task (tasks/spec R2). `input` se tipa desde
 * `inputSchema` vía `defineTask` (R9, F2); `job` es el documento de
 * `flexicms_jobs` (ver `../jobs/types.ts` `JobDoc`); `req` lleva `req.flexicms`
 * (patrón `buildHookRequest`). `tasks`/`inlineTask` (sub-tasks, R7, F5):
 * invokers por slug + inline, tipados cuando el registro se pasa al helper.
 */
export interface TaskHandlerArgs<
	TInput = Record<string, unknown>,
	TOtherTasks extends TaskInvokerRegistry = TaskInvokerRegistry,
> {
	input: TInput;
	job: unknown;
	req: FlexiCmsRequest;
	/** Sub-tasks registrados por slug (tasks/spec R7). */
	tasks: TaskInvokers<TOtherTasks>;
	/** Sub-task inline sin registro (tasks/spec R7). */
	inlineTask: InlineTaskInvoker;
}

export type TaskHandler<
	TInput = Record<string, unknown>,
	TOutput = unknown,
	TOtherTasks extends TaskInvokerRegistry = TaskInvokerRegistry,
> = (args: TaskHandlerArgs<TInput, TOtherTasks>) => Promise<{ output: TOutput }> | { output: TOutput };

/**
 * Config de un task (tasks/spec R1). Los parámetros tipan `input`/`output` y
 * los invokers de sub-tasks del handler desde los schemas y el registro
 * cuando se define con `defineTask` (R9/F5); el slot de `JobsConfig.tasks`
 * usa `TaskConfig<any, any>` para aceptar cualquier especialización sin
 * romper la varianza del handler.
 */
export type TaskConfig<
	TInput = Record<string, unknown>,
	TOutput = unknown,
	TOtherTasks extends TaskInvokerRegistry = TaskInvokerRegistry,
> = {
	slug: string;
	handler: TaskHandler<TInput, TOutput, TOtherTasks>;
	inputSchema?: Field[];
	outputSchema?: Field[];
	label?: string;
	interfaceName?: string;
	onFail?: (args: { input: unknown; job: unknown; req: FlexiCmsRequest; error: unknown }) => Promise<void> | void;
	onSuccess?: (args: { input: unknown; job: unknown; req: FlexiCmsRequest; output: unknown }) => Promise<void> | void;
	retries?: number | { shouldRestore?: boolean | ((args: { input: unknown }) => boolean) };
	concurrency?: TaskConcurrencyConfig;
	schedule?: ScheduleConfig[];
};

/**
 * Args del handler de un workflow (workflows/spec). `input` se tipa desde
 * `inputSchema` vía `defineWorkflow` (paridad con `defineTask`); los invokers
 * `tasks.<slug>` se tipan desde el registro de tasks cuando se pasa como
 * segundo argumento del helper (F1); `inlineTask` es sin tipar por diseño.
 */
export interface WorkflowHandlerArgs<
	TInput = Record<string, unknown>,
	TTasks extends TaskInvokerRegistry = TaskInvokerRegistry,
> {
	input: TInput;
	job: unknown;
	tasks: TaskInvokers<TTasks>;
	inlineTask: InlineTaskInvoker;
	req: FlexiCmsRequest;
}

export type WorkflowHandler<
	TInput = Record<string, unknown>,
	TTasks extends TaskInvokerRegistry = TaskInvokerRegistry,
> = (args: WorkflowHandlerArgs<TInput, TTasks>) => Promise<void> | void;

/** Config de un workflow (workflows/spec R1). `queue` es el default de sus jobs. */
export type WorkflowConfig<
	TInput = Record<string, unknown>,
	TTasks extends TaskInvokerRegistry = TaskInvokerRegistry,
> = {
	slug: string;
	handler: WorkflowHandler<TInput, TTasks>;
	inputSchema?: Field[];
	interfaceName?: string;
	label?: string;
	queue?: string;
	retries?: number | { shouldRestore?: boolean | ((args: { input: unknown }) => boolean) };
	concurrency?: ConcurrencyConfig;
	schedule?: ScheduleConfig[];
};

export type JobsAccessConfig = {
	queue?: (args: { req: FlexiCmsRequest }) => boolean | Promise<boolean>;
	run?: (args: { req: FlexiCmsRequest }) => boolean | Promise<boolean>;
	cancel?: (args: { req: FlexiCmsRequest }) => boolean | Promise<boolean>;
};

/**
 * Shape interno de la colección de jobs que recibe `jobsCollectionOverrides`
 * (jobs/spec R5, F5): la tabla sigue siendo interna (la crea/sincroniza
 * `ensureJobsTable`); el override decide si se registra para inspección
 * read-only en el Admin/REST con access custom. Defaults: `read` autenticado,
 * create/update/delete denegados.
 */
export interface DefaultJobsCollection {
	/** Siempre `'flexicms_jobs'`; el override debe conservarlo. */
	slug: 'flexicms_jobs';
	labels: CollectionLabels;
	fields: CollectionField[];
	access: Required<Pick<CollectionAccess, 'read' | 'create' | 'update' | 'delete'>>;
	admin: { hidden: true };
}

export type JobsConfig = {
	tasks?: TaskConfig<any, any>[];
	workflows?: WorkflowConfig<any>[];
	access?: JobsAccessConfig;
	/** Exposición read-only de `flexicms_jobs` en el Admin (jobs/spec R5). */
	jobsCollectionOverrides?: (args: { defaultJobsCollection: DefaultJobsCollection }) => Collection;
	deleteJobOnComplete?: boolean | ((args: { job: unknown }) => boolean);
	enableConcurrencyControl?: boolean;
	addParentToTaskLog?: boolean;
	processingOrder?: string | { default?: string; queues?: Record<string, string> } | ((args: { queue: string }) => string);
	/** Workers periódicos en proceso persistente (queues/spec R2/R3). */
	autoRun?: AutoRunConfig[] | ((flexicms: FlexiCms) => AutoRunConfig[] | Promise<AutoRunConfig[]>);
	/** Evaluado antes de cada tick; `false` salta el tick (default `true`). */
	shouldAutoRun?: (flexicms: FlexiCms) => boolean | Promise<boolean>;
};

export class JobCancelledError extends Error {
	constructor(message?: string) {
		super(message);
		this.name = 'JobCancelledError';
	}
}

/**
 * JSON schema intermedio de la generación de tipos (typescript/generating-types
 * R2/R6/R9). Los mutadores de `typescript.schema` lo reciben y lo devuelven;
 * es el contrato público entre el builder y los plugins.
 */
export interface TypeScriptJsonSchema {
	$schema?: string;
	$ref?: string;
	title?: string;
	description?: string;
	type?: string | string[];
	properties?: Record<string, TypeScriptJsonSchema>;
	required?: string[];
	definitions?: Record<string, TypeScriptJsonSchema>;
	items?: TypeScriptJsonSchema | TypeScriptJsonSchema[];
	additionalProperties?: boolean | TypeScriptJsonSchema;
	[key: string]: unknown;
}

/** Mutador del JSON schema generado (typescript/generating-types R2/R6/R9). */
export type TypeScriptSchemaMutator = (args: { jsonSchema: TypeScriptJsonSchema }) => TypeScriptJsonSchema;

/** Bloque `typescript` de `defineConfig` (typescript/generating-types R2). */
export interface TypeScriptConfig {
	/** Emitir el `declare module` que conecta `GeneratedTypes` con la Local API (default `true`). */
	declare?: boolean;
	/** Fichero de salida (default `<cwd>/flexicms-types.ts`). */
	outputFile?: string;
	/** Mutadores aplicados al JSON schema antes de renderizar, en orden. */
	schema?: TypeScriptSchemaMutator[];
}

/**
 * Superficie aumentable por el fichero generado (typescript/generating-types
 * R7/D1). El usuario no la declara: `flexicms-types.ts` hace
 * `declare module '@flexicms/core' { interface GeneratedTypes extends Config { … } }`
 * y la Local API consume los mismos símbolos.
 */
export interface GeneratedTypesConfig {
	collections?: Record<string, object>;
	globals?: Record<string, object>;
	tasks?: Record<string, { input?: object; output?: object }>;
	workflows?: Record<string, { input?: object }>;
}

/** Interfaz aumentable por los tipos generados; vacía hasta generarlos. */
export interface GeneratedTypes {}

/**
 * Tipos derivados del fichero generado (`typescript/generating-types` R7/D1).
 * Sin `flexicms-types.ts`, `GeneratedTypes` está vacía: los slugs no están
 * registrados y degradan a `string` (sin validación estática).
 */
export type GeneratedCollections = GeneratedTypes extends { collections: infer C }
	? C
	: Record<string, Record<string, unknown>>;
export type GeneratedGlobals = GeneratedTypes extends { globals: infer G }
	? G
	: Record<string, Record<string, unknown>>;
export type CollectionSlug = Extract<keyof GeneratedCollections, string>;
export type GlobalSlug = Extract<keyof GeneratedGlobals, string>;

export interface FlexiCmsConfig {
	name: string;
	admin?: AdminConfig;
	db: DatabaseAdapter;
	collections: Collection[];
	globals?: Global[];
	/** Registro global de bloques para `blockReferences` paridad Payload (blocks/spec R2). */
	blocks?: BlockConfig[];
	/** Localización de contenido (localization/spec R1.2). Omitida: comportamiento no localizado actual (R1.3). */
	localization?: LocalizationConfig;
	/** Configuraci��n del sistema de jobs (tasks, workflows, schedules, queues). */
	jobs?: JobsConfig;
	/** Generación de tipos TypeScript desde la config efectiva (typescript/generating-types). */
	typescript?: TypeScriptConfig;
	defaultDepth?: number;
	upload?: UploadGlobalLimits;
	/** Política global de hashing de contraseñas (default bcrypt). */
	passwordHashing?: PasswordHashingConfig;
	secret?: string;
	serverURL?: string;
	csrf?: string[];
	cors?: string[];
	email?: EmailAdapter;
/** Root hooks (docs/hooks/overview.md § Root Hooks). */
	hooks?: RootHooks;
	/** Custom endpoints REST bajo `/api` (R30). */
	endpoints?: Endpoint[];
}

/** Configuración efectiva que reciben y devuelven los plugins síncronos. */
export type FlexiCmsPluginConfig = FlexiCmsConfig;

/** Transformación completa de configuración; no es un patch ni admite plugins anidados. */
export type FlexiCmsPlugin = (config: FlexiCmsPluginConfig) => FlexiCmsPluginConfig;

/** Entrada de `defineConfig`: `plugins` se consume y no forma parte de la config efectiva. */
export type FlexiCmsConfigInput = FlexiCmsConfig & { plugins?: FlexiCmsPlugin[] };

export type { DatabaseAdapter, ListOptions, Operator, PopulateType, SelectType, Where };
