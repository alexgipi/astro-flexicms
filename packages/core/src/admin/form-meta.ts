import type { AccessRequest } from '../flexi/types';
import type { Collection, CollectionField, ConfiguredLabel, FieldType, FlexiCmsConfig, SlugFieldType, UIFieldLink } from '../flexi/types';
import { toClientField, serializeFieldFunction, type SerializedFieldFunction } from '../flexi/client-field';
import { AUTH_HIDDEN_FIELDS, AUTH_WRITE_PROTECTED_FIELDS, normalizeAuth, resolveAuthFields } from '../auth/fields';
import { buildAccessRequest, resolveAccess } from '../access';
import { createHookContext } from '../hooks/context';
import { generateFieldName } from '../slug';
import { resolveBlocks } from '../flexi/blocks';
import { formatFieldLabel, getDefaultCollectionLabels } from '../flexi/labels';
import { flattenContainerFields } from '../layout';
import type { BlockConfig } from '../flexi/types';
import type { RichTextEditorConfig } from '@flexicms/richtext/server';
import type { SortKey, Where } from '@flexicms/db';
import {
	FIELD_AI_DESCRIPTOR_SYMBOL,
	type FieldAiActionDescriptorMap,
} from './field-ai-meta';

/**
 * Meta de cada campo que el formulario del Admin necesita para renderizar y
 * respetar el field access (spec `specs/admin-panel/collection-form`, F2/F3). Incluye
 * las props serializadas de R3 (R2 admin opts, condition, validate, defaultValue).
 */
export interface FormFieldMeta {
	/** En contenedores solo-presentación (`row`/`collapsible`/`tabs`/`group` sin name) es `''`; en `collapsible`, `label` es el header. */
	name: string;
	type: FieldType;
	label: ConfiguredLabel;
	/** Label dinámico serializado de `collapsible`: recibe `{ data, path }` en el Admin. */
	labelFunction?: SerializedFieldFunction | null;
	required: boolean;
	unique?: boolean;
	hasMany?: boolean;
	relationTo?: string | string[];
	maxDepth?: number;
	displayPreview?: boolean;
	writeProtected?: boolean;
	/** Campo sintético `password` en colecciones con auth (F2.3). */
	kind?: 'password';
	/** Campo slug: autogeneración desde `useAsSlug` (checkbox autogenerar). */
	useAsSlug?: string;
	autogenName?: string;
	/** `slugify` custom serializada: la regeneración en el Admin usa la misma que el servidor. */
	slugify?: SerializedFieldFunction | null;
	allowedCreate: boolean;
	allowedUpdate: boolean;
	allowedRead: boolean;
	/** R2 text/textarea. */
	placeholder?: ConfiguredLabel;
	/** R2 text. */
	autoComplete?: string;
	/** R2 textarea. */
	rows?: number;
	/** `admin.readOnly` (R2), además de `writeProtected` y access. */
	readOnly?: boolean;
	/** `admin.description` (R2). */
	description?: ConfiguredLabel;
	/** Link HTTPS dinámico definido por el UI field. */
	link?: UIFieldLink;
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
	/** R5 (text/textarea). */
	minLength?: number;
	maxLength?: number;
	/** R5 (number). */
	min?: number;
	max?: number;
	/** `options` (radio/select). */
	options?: { label: string; value: string }[];
	/** `admin.language` (code). */
	language?: string;
	/** `admin.layout` (radio). */
	layout?: 'horizontal' | 'vertical';
	/** `admin.step` (number). */
	step?: number;
	/** `admin.isClearable` (select). */
	isClearable?: boolean;
	/** `admin.condition` serializada (R3.3/R4). */
	condition?: SerializedFieldFunction | null;
	/** `validate` custom serializada (R3.3/R5). */
	validate?: SerializedFieldFunction | null;
	/** `defaultValue` estático o función serializada (R3.3/R6). */
	defaultValue?: unknown;
	/** Labels singular/plural (array/spec R2). */
	labels?: { singular?: ConfiguredLabel; plural?: ConfiguredLabel };
	/** Mínimo de filas (array/spec R2). */
	minRows?: number;
	/** Máximo de filas (array/spec R2). */
	maxRows?: number;
	/** `admin.initCollapsed` (array/spec R2). */
	initCollapsed?: boolean;
	/** `admin.insertCollapsed` (array/blocks: estado inicial de items nuevos). */
	insertCollapsed?: boolean;
	/** `admin.initBlocksCollapsed` (richText: estado inicial de bloques existentes). */
	initBlocksCollapsed?: boolean;
	/** `admin.insertBlocksCollapsed` (richText: estado inicial de bloques nuevos). */
	insertBlocksCollapsed?: boolean;
	/** `admin.width` (row/spec R1.3): ancho porcentual dentro de la fila. */
	width?: number;
	/** `admin.position`: columna del formulario de colección; omitido equivale a `main`. */
	position?: 'main' | 'sidebar';
	style?: Record<string, string>;
	className?: string;
	/** `admin.isSortable` (array/spec R2, default `true`). */
	isSortable?: boolean;
	/** `admin.addRowLabel` (array/spec R2). */
	addRowLabel?: string;
	/** `admin.rowLabel` (array/spec R2, extensión FlexiCMS): nombre de campo o función serializada. */
	rowLabel?: string | SerializedFieldFunction | null;
	/** Campos anidados de `array` (recursivo; access de fila out of scope). */
	fields?: FormFieldMeta[];
	/** Pestañas de `tabs` (solo presentación; recursivo, tabs/spec R3). */
	tabs?: FormTabsMeta[];
	/** Bloques de `blocks` (recursivo). */
	blocks?: FormBlocksMeta[];
	/** Slugs de bloques referenciados a nivel config (`blocks` debe estar vacío). */
	blockReferences?: string[];
	/** `filterOptions` serializada (blocks/spec R2/R4.4). */
	filterOptions?: Where | SerializedFieldFunction | null;
	/** `sortOptions` estática o callback serializado de relationship. */
	sortOptions?: SortKey[] | SerializedFieldFunction | null;
	/** `admin.useAsTitle` por colección destino para mostrar referencias ya populadas. */
	relationTitleFields?: Record<string, string>;
	/** `relationTo` de `join` (colección objetivo, via client-field/list R2.2). */
	joinTypeLabel?: ConfiguredLabel;
	/** Columnas efectivas de la tabla de `join` (join/admin R5). */
	joinColumns?: { name: string; label: ConfiguredLabel; useAsTitle?: string }[];
	/** Todas las columnas de la colección destino disponibles en el selector de columnas del `join`. */
	joinAvailableColumns?: { name: string; label: ConfiguredLabel; useAsTitle?: string }[];
	/** Ocultar la columna Type de la tabla de `join` (join/admin R5). */
	disableRowTypes?: boolean;
	/** Control "crear relacionado" de `join` (join/admin R5, default `true`). */
	allowCreate?: boolean;
	/** Drag-and-drop activado para este Join orderable. */
	orderable?: boolean;
	/** False si `defaultSort` reemplaza el rank manual. */
	manualOrderActive?: boolean;
	/** `localized: true` (localization/spec R5): el campo se edita por locale en el Admin. */
	localized?: boolean;
	/** Config JSON-serializable del editor richText (R5.7–R5.10). */
	editor?: RichTextEditorConfig;
	/** Descriptor saneado de acciones IA del campo (field-ai R7.1). */
	ai?: FieldAiActionDescriptorMap;
}

/** Meta de un bloque para el Admin (blocks/spec R3). */
export interface FormBlocksMeta {
	slug: string;
	/** `labels.singular` o fallback a `slug`. */
	label: ConfiguredLabel;
	labels?: { singular?: ConfiguredLabel; plural?: ConfiguredLabel };
	/** `admin.disableBlockName`. */
	disableBlockName?: boolean;
	/** `admin.group`. */
	group?: string;
	/** Override del estado inicial del bloque al cargar (solo init). */
	initCollapsed?: boolean;
	fields: FormFieldMeta[];
}

/** Meta de una pestaña de `tabs` (tabs/spec R3; solo presentación). */
export interface FormTabsMeta {
	label: ConfiguredLabel;
	/** Contenedor de valor: con `name` los campos se guardan bajo esta clave (como `group`). */
	name?: string;
	description?: ConfiguredLabel;
	/** `admin.condition` de la pestaña serializada. */
	condition?: SerializedFieldFunction | null;
	fields: FormFieldMeta[];
}

export function requiredCreateFields(fields: readonly FormFieldMeta[]): FormFieldMeta[] {
	const collect = (fieldList: readonly FormFieldMeta[], parentPath = ''): FormFieldMeta[] =>
		fieldList.flatMap((field) => {
			if (!field.allowedCreate || field.writeProtected) return [];
			const fieldPath = [parentPath, field.name].filter(Boolean).join('.');

			if (field.type === 'row' || field.type === 'collapsible') {
				return collect(field.fields ?? [], parentPath);
			}

			if (field.type === 'tabs') {
				return (field.tabs ?? []).flatMap((tab) =>
					collect(tab.fields, tab.name ? [parentPath, tab.name].filter(Boolean).join('.') : parentPath),
				);
			}

			if (field.type === 'group' && (field as { name?: string }).name) {
				const children = collect(field.fields ?? [], fieldPath);
				if (children.length > 0) return children;
			}
			if (field.type === 'group' && !(field as { name?: string }).name) {
				// presentacional: aplanar
				const children = collect(field.fields ?? [], parentPath);
				if (children.length > 0) return children;
			}

			if (!field.required || field.defaultValue !== undefined) return [];
			return [{ ...field, name: fieldPath }];
		});

	return collect(fields);
}

export interface FormUploadMeta {
	mimeTypes?: string[];
	adminThumbnail?: string;
	adminThumbnailFunction?: boolean;
	displayPreview: boolean;
	filesRequiredOnCreate: boolean;
	hideFileInputOnCreate: boolean;
	hideRemoveFile: boolean;
	bulkUpload: boolean;
	crop: boolean;
	pasteURL: boolean;
}

export interface FormMeta {
	fields: FormFieldMeta[];
	isAuth: boolean;
	verifyEnabled: boolean;
	upload?: FormUploadMeta;
}

export interface BuildFormMetaArgs {
	collection: Collection;
	user: Record<string, unknown> | null;
	config: FlexiCmsConfig;
	mode: 'create' | 'edit';
	/**
	 * Documento en edición (`edit`). Permite que el access de campos anidados en
	 * `group`/tabs con `name` se evalúe contra el `siblingData` real; en `create`
	 * no existe documento y el access se evalúa sin `siblingData`.
	 */
	doc?: Record<string, unknown>;
}

/** `true` si el campo es un interno de auth y no debe pintarse en el form. */
function isAuthInternal(name: string): boolean {
	return (AUTH_HIDDEN_FIELDS as readonly string[]).includes(name) || (AUTH_WRITE_PROTECTED_FIELDS as readonly string[]).includes(name);
}

/**
 * Contexto de evaluación de field access para la meta del Admin. `siblingData`
 * es el contenedor directo del nivel (`doc` en root, el valor del `group`, la
 * fila del `array`…), y `doc` el documento completo cuando se está editando.
 *
 * En filas de `array` y en items de `blocks` el valor varía por fila, así que la
 * meta se calcula **sin** `siblingData`: el flags resultante es el caso estático
 * (access incondicional). El access real por fila lo aplica el servidor en cada
 * petición, que sí evalúa con el `siblingData` de esa fila.
 */
export interface FieldAccessContext {
	req: AccessRequest;
	siblingData?: Record<string, unknown>;
	doc?: Record<string, unknown>;
	id?: string | number;
}

const isRecordValue = (value: unknown): value is Record<string, unknown> =>
	Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const visible = (field: CollectionField): boolean => (field as { hidden?: boolean }).hidden !== true;

/** Contexto de un hijo de datos: baja al valor del contenedor con ese nombre. */
function descend(access: FieldAccessContext, name: string): FieldAccessContext {
	const value = access.siblingData?.[name];
	return {
		req: access.req,
		siblingData: isRecordValue(value) ? value : undefined,
		doc: access.doc,
		id: access.id,
	};
}

/**
 * Meta de un campo anidado. Con `access` se evalúan recursivamente los flags de
 * field access en todos los niveles; sin él, todo se marca como permitido (uso
 * estructural desde los checks y desde `g/[global]` legacy).
 */
export async function toNestedFieldMeta(
	field: CollectionField,
	config?: FlexiCmsConfig,
	access?: FieldAccessContext,
): Promise<FormFieldMeta> {
	const client = toClientField(field);
	const fieldName = (field as { name?: string }).name ?? '';
	const withScalars: FormFieldMeta = {
		name: fieldName,
		type: field.type,
		label: client.label,
		labelFunction: client.labelFunction,
		required: client.required,
		unique: client.unique && true,
		hasMany: client.hasMany,
		relationTo: client.relationTo,
		writeProtected: client.writeProtected,
		allowedCreate: true,
		allowedUpdate: true,
		allowedRead: true,
		placeholder: client.admin?.placeholder,
		autoComplete: client.admin?.autoComplete,
		rows: client.admin?.rows,
		readOnly: client.admin?.readOnly,
		width: client.admin?.width,
		position: client.admin?.position,
		description: client.admin?.description,
		link: client.admin?.link,
		components: client.admin?.components,
		style: client.admin?.style,
		className: client.admin?.className,
		minLength: client.minLength,
		maxLength: client.maxLength,
		min: client.min,
		max: client.max,
		options: client.options,
		language: client.admin?.language,
		layout: client.admin?.layout,
		step: client.admin?.step,
		isClearable: client.admin?.isClearable,
		condition: client.admin?.condition,
		validate: client.validate,
		defaultValue: client.defaultValue,
		editor: client.editor,
		ai: (field as unknown as Record<symbol, FieldAiActionDescriptorMap | undefined>)[
			FIELD_AI_DESCRIPTOR_SYMBOL
		],
		localized: (field as { localized?: boolean }).localized === true ? true : undefined,
		...(field.type === 'slug'
			? {
					useAsSlug: field.useAsSlug ?? 'title',
					autogenName: (field as SlugFieldType).lockName ?? (field as SlugFieldType).checkboxName ?? generateFieldName(field.name),
					slugify: client.slugify ?? null,
			  }
			: {}),
	};
	if (access) {
		const [createRes, updateRes, readRes] = await Promise.all([
			resolveAccess({ owner: field, operation: 'create', req: access.req, siblingData: access.siblingData, doc: access.doc, id: access.id }),
			resolveAccess({ owner: field, operation: 'update', req: access.req, siblingData: access.siblingData, doc: access.doc, id: access.id }),
			resolveAccess({ owner: field, operation: 'read', req: access.req, siblingData: access.siblingData, doc: access.doc, id: access.id }),
		]);
		withScalars.allowedCreate = createRes === true;
		withScalars.allowedUpdate = updateRes === true;
		withScalars.allowedRead = readRes === true;
	}
	if (field.type === 'array') {
		const arrayField = field as { fields?: CollectionField[]; labels?: { singular?: string; plural?: string }; minRows?: number; maxRows?: number };
		// Sin `siblingData`: el access de fila lo resuelve el servidor por fila.
		const rowAccess = access ? { req: access.req, doc: access.doc, id: access.id } : undefined;
		withScalars.fields = await mapChildren(arrayField.fields, rowAccess, config);
		withScalars.labels = arrayField.labels;
		withScalars.minRows = arrayField.minRows;
		withScalars.maxRows = arrayField.maxRows;
		withScalars.initCollapsed = client.admin?.initCollapsed;
		withScalars.insertCollapsed = client.admin?.insertCollapsed;
		withScalars.isSortable = client.admin?.isSortable;
		withScalars.addRowLabel = client.admin?.addRowLabel;
		withScalars.rowLabel = client.admin?.rowLabel;
	}
	if (field.type === 'group' && (field as { name?: string }).name) {
		const groupField = field as CollectionField & { fields?: CollectionField[] };
		withScalars.fields = await mapChildren(groupField.fields, access, config, fieldName);
	}
	if (field.type === 'group' && !(field as { name?: string }).name) {
		const groupField = field as CollectionField & { fields?: CollectionField[] };
		withScalars.fields = await mapChildren(groupField.fields, access, config);
	}
	if (field.type === 'row' || field.type === 'collapsible') {
		const containerField = field as CollectionField & { fields?: CollectionField[] };
		// Transparente: sus hijos comparten el mismo `siblingData` y `path`.
		withScalars.fields = await mapChildren(containerField.fields, access, config);
		if (field.type === 'collapsible') {
			withScalars.initCollapsed = client.admin?.initCollapsed;
		}
	}
	if (field.type === 'tabs') {
		const tabsField = field as CollectionField & {
			tabs?: { label?: ConfiguredLabel; name?: string; description?: ConfiguredLabel; admin?: { condition?: unknown }; fields?: CollectionField[] }[];
		};
		withScalars.tabs = await Promise.all(
			(tabsField.tabs ?? []).map(async (tab) => {
				const tabName = typeof tab.name === 'string' && tab.name.trim() !== '' ? tab.name : undefined;
				const meta: FormTabsMeta = {
					label: tab.label ?? tabLabelFromName(tabName ?? ''),
					// Tab con `name`: se comporta como un `group`; sin `name`, es transparente.
					fields: await mapChildren(tab.fields, access, config, tabName),
				};
				if (tabName !== undefined) meta.name = tabName;
				if (tab.description !== undefined) meta.description = tab.description;
				if (typeof tab.admin?.condition === 'function') {
					meta.condition = serializeFieldFunction(tab.admin.condition);
				}
				return meta;
			}),
		);
	}
	if (field.type === 'upload') {
		withScalars.minRows = client.minRows;
		withScalars.maxRows = client.maxRows;
		withScalars.maxDepth = client.maxDepth;
		withScalars.displayPreview = client.displayPreview;
		withScalars.filterOptions = client.filterOptions as Where | SerializedFieldFunction | null | undefined;
		withScalars.isSortable = client.admin?.isSortable;
	}
	if (field.type === 'relationship') {
		const relationship = field as CollectionField & { filterOptions?: unknown; sortOptions?: unknown };
		withScalars.isSortable = client.admin?.isSortable;
		if (config) {
			const targets = Array.isArray(field.relationTo) ? field.relationTo : [field.relationTo];
			const titleFields = Object.fromEntries(targets.flatMap((slug) => {
				const titleField = config.collections.find((collection) => collection.slug === slug)?.admin?.useAsTitle;
				return typeof titleField === 'string' ? [[slug, titleField]] : [];
			}));
			if (Object.keys(titleFields).length > 0) withScalars.relationTitleFields = titleFields;
		}
		if (typeof relationship.filterOptions === 'function') {
			withScalars.filterOptions = serializeFieldFunction(relationship.filterOptions);
		} else if (relationship.filterOptions && typeof relationship.filterOptions === 'object') {
			withScalars.filterOptions = relationship.filterOptions as Where;
		}
		if (typeof relationship.sortOptions === 'function') {
			withScalars.sortOptions = serializeFieldFunction(relationship.sortOptions);
		} else if (Array.isArray(relationship.sortOptions)) {
			withScalars.sortOptions = relationship.sortOptions as SortKey[];
		}
	}
	// Sin `siblingData`: el access de item lo resuelve el servidor por item.
	const itemAccess = access ? { req: access.req, doc: access.doc, id: access.id } : undefined;
	if (field.type === 'blocks') {
		const blocksField = field as {
			labels?: { singular?: string; plural?: string };
			minRows?: number;
			maxRows?: number;
		};
		withScalars.blocks = await Promise.all(resolveBlocks(field).map((b) => blockMeta(b, config, itemAccess)));
		withScalars.labels = blocksField.labels;
		withScalars.minRows = blocksField.minRows;
		withScalars.maxRows = blocksField.maxRows;
		withScalars.initCollapsed = client.admin?.initCollapsed;
		withScalars.insertCollapsed = client.admin?.insertCollapsed;
		withScalars.isSortable = client.admin?.isSortable;
		const refs = (field as { blockReferences?: string[] }).blockReferences;
		if (Array.isArray(refs) && refs.length > 0) withScalars.blockReferences = refs;
		if (typeof (field as { filterOptions?: unknown }).filterOptions === 'function') {
			withScalars.filterOptions = serializeFieldFunction(
				(field as { filterOptions: (args: { siblingData: Record<string, unknown> }) => string[] | true })
					.filterOptions,
			);
		}
	}
	if (field.type === 'richText') {
		// R6: los bloques embebibles del documento viajan con la misma meta que
		// usa el campo `blocks` (mismo blockMeta, misma resolución de refs).
		// Sin bloques declarados no se envía nada: el editor no registra el nodo.
		const resolved = resolveBlocks(field);
		if (resolved.length > 0) {
			withScalars.blocks = await Promise.all(resolved.map((b) => blockMeta(b, config, itemAccess)));
			const refs = (field as { blockReferences?: string[] }).blockReferences;
			if (Array.isArray(refs) && refs.length > 0) withScalars.blockReferences = refs;
		}
		withScalars.initBlocksCollapsed = client.admin?.initBlocksCollapsed;
		withScalars.insertBlocksCollapsed = client.admin?.insertBlocksCollapsed;
	}
	if (field.type === 'join' && config) {
		Object.assign(withScalars, resolveJoinMeta(field, config));
	}
	return withScalars;
}

/**
 * Meta de los hijos visibles de un contenedor. `descendInto` es el nombre del
 * campo de datos que contiene a los hijos (`group`/tab con `name`); si se omite,
 * el nivel es transparente y comparte `siblingData`.
 */
async function mapChildren(
	fields: readonly CollectionField[] | undefined,
	access: FieldAccessContext | undefined,
	config: FlexiCmsConfig | undefined,
	descendInto?: string,
): Promise<FormFieldMeta[]> {
	const childAccess =
		access && descendInto ? descend(access, descendInto) : access;
	return Promise.all(
		(fields ?? [])
			.filter(visible)
			.map((f) => toNestedFieldMeta(f, config, childAccess)),
	);
}

/** Label por defecto de una pestaña sin `label`: `name` convertido a palabras (tabs/spec R1.3). */
function tabLabelFromName(name: string): string {
	if (name.trim() === '') return 'Tab';
	return name
		.replace(/[-_]+/g, ' ')
		.replace(/\b\w/g, (c) => c.toUpperCase())
		.trim();
}

/** Meta de un bloque (labels/disableBlockName/group + fields recursivos). */
async function blockMeta(
	block: BlockConfig,
	config?: FlexiCmsConfig,
	access?: FieldAccessContext,
): Promise<FormBlocksMeta> {
	const meta: FormBlocksMeta = {
		slug: block.slug,
		label: block.labels?.singular ?? block.slug,
		...(block.labels ? { labels: block.labels } : {}),
		fields: await mapChildren(block.fields, access, config),
	};
	if (block.labels && (block.labels.singular || block.labels.plural)) meta.labels = block.labels;
	if (block.admin?.disableBlockName === true) meta.disableBlockName = true;
	if (block.admin?.group !== undefined) meta.group = block.admin.group;
	if (block.admin?.initCollapsed !== undefined) meta.initCollapsed = block.admin.initCollapsed;
	return meta;
}

/**
 * Meta de la tabla de un `join` (fields/join admin R5): label singular de la
 * colección objetivo, columnas efectivas y opciones de fila. La resolución de
 * columnas es espejo del listado (`[collection].astro`): `join.admin.defaultColumns`
 * → `target.admin.defaultColumns` → fallback (auth: id/email/username + 2; resto: id + 3),
 * excluyendo campos join/ui/hidden.
 */
function resolveJoinMeta(
	field: CollectionField,
	config: FlexiCmsConfig,
): { joinTypeLabel?: ConfiguredLabel; joinColumns: { name: string; label: ConfiguredLabel; useAsTitle?: string }[]; joinAvailableColumns: { name: string; label: ConfiguredLabel; useAsTitle?: string }[]; disableRowTypes?: boolean; allowCreate?: boolean; orderable?: boolean; manualOrderActive?: boolean } {
	const joinField = field as { collection?: string; orderable?: boolean; defaultSort?: string; admin?: { defaultColumns?: string[]; allowCreate?: boolean; disableRowTypes?: boolean } };
	const target = joinField.collection ? config.collections.find((c) => c.slug === joinField.collection) : undefined;
	const columnName = (name: string) => {
		const f = flattenContainerFields(target?.fields ?? []).find((x) => x.name === name);
		const rawLabel = f?.label;
		const staticLabel = typeof rawLabel === 'function' ? undefined : rawLabel;
		const m: { name: string; label: ConfiguredLabel; useAsTitle?: string } = {
			name,
			label: staticLabel ?? (name === 'id' ? 'ID' : formatFieldLabel(name)),
		};
		if (f && (f.type === 'relationship' || f.type === 'upload') && typeof f.relationTo === 'string') {
			const related = config.collections.find((c) => c.slug === f.relationTo);
			if (related?.admin?.useAsTitle) m.useAsTitle = related.admin.useAsTitle;
		}
		return m;
	};

	const availableNames = flattenContainerFields(target?.fields ?? [])
		.filter((f) => !['join', 'ui'].includes(f.type) && f.hidden !== true && !isAuthInternal(f.name))
		.map((f) => f.name);
	const fallbackOrder = target?.auth
		? ['id', 'email', 'username', ...availableNames.filter((n) => !['id', 'email', 'username'].includes(n))]
		: ['id', ...availableNames.filter((n) => n !== 'id')];
	const declared =
		joinField.admin?.defaultColumns ??
		target?.admin?.defaultColumns ??
		(target?.auth ? fallbackOrder.slice(0, 5) : fallbackOrder.slice(0, 4));
	const allColumnNames = [...new Set([...declared, ...fallbackOrder, 'createdAt', 'updatedAt'])];

	return {
		...(target ? { joinTypeLabel: target.labels?.singular ?? getDefaultCollectionLabels(target.slug).singular } : {}),
		joinColumns: declared.map(columnName),
		joinAvailableColumns: allColumnNames.map(columnName),
		...(joinField.admin?.disableRowTypes === true ? { disableRowTypes: true } : {}),
		...(joinField.admin?.allowCreate === false ? { allowCreate: false } : {}),
		...(joinField.orderable === true ? { orderable: true, manualOrderActive: !joinField.defaultSort } : {}),
	};
}

/**
 * Meta de un campo a nivel de raíz (F2): delega en `toNestedFieldMeta` pasando el
 * contexto de access del documento, de modo que los flags se evalúan también en
 * los niveles anidados (row/collapsible/tabs, group, filas de array y campos de
 * blocks) en lugar de quedar todos como permitidos.
 */
async function rootFieldMeta(
	field: CollectionField,
	access: FieldAccessContext,
	config: FlexiCmsConfig,
): Promise<FormFieldMeta> {
	return toNestedFieldMeta(field, config, access);
}

/**
 * Meta de formulario por campo (F2):
 * - base: `resolveAuthFields(collection)` (campos declarados + inyectados por auth);
 * - se excluyen campos `hidden`, internos de auth y `username` auto-generado (no declarado);
 * - se inyecta `password` sintético en colecciones con auth;
 * - flags de access evaluados con el user del admin (`resolveAccess`, campo default `true`).
 */
export async function buildFormMeta(args: BuildFormMetaArgs): Promise<FormMeta> {
	const { collection, user, config, mode } = args;
	const isAuth = Boolean(collection.auth);
	const auth = isAuth ? normalizeAuth(collection.auth) : undefined;
	const declared = new Set(flattenContainerFields(collection.fields).map((f) => f.name));
	const req: AccessRequest = buildAccessRequest(collection, user, config, createHookContext());
	const access: FieldAccessContext = {
		req,
		siblingData: args.doc,
		doc: args.doc,
		id: args.doc?.id as string | number | undefined,
	};

	const fields: FormFieldMeta[] = [];

	for (const field of resolveAuthFields(collection)) {
		const fieldName = (field as { name?: string }).name ?? '';
		if (field.hidden === true) continue;
		if (isAuthInternal(fieldName)) continue;
		if (fieldName === 'username' && !declared.has('username')) continue;
		if (collection.upload && mode === 'create' && fieldName === 'filename') continue;
		fields.push(await rootFieldMeta(field, access, config));
	}

	if (isAuth) {
		fields.push({
			name: 'password',
			type: 'text',
			label: 'Password',
			required: mode === 'create',
			writeProtected: true,
			kind: 'password',
			allowedCreate: true,
			allowedUpdate: mode === 'edit',
			allowedRead: false,
		});
	}

	const upload = collection.upload;
	return {
		fields,
		isAuth,
		verifyEnabled: Boolean(auth?.verify),
		...(upload
			? {
				upload: {
					mimeTypes: upload === true ? undefined : upload.mimeTypes,
					adminThumbnail: upload !== true && typeof upload.adminThumbnail === 'string' ? upload.adminThumbnail : undefined,
					adminThumbnailFunction: upload !== true && typeof upload.adminThumbnail === 'function',
					displayPreview: upload === true ? true : upload.displayPreview !== false,
					filesRequiredOnCreate: upload === true ? true : upload.filesRequiredOnCreate !== false,
					hideFileInputOnCreate: upload === true ? false : upload.hideFileInputOnCreate === true,
					hideRemoveFile: upload === true ? false : upload.hideRemoveFile === true,
					bulkUpload: upload === true ? true : upload.bulkUpload !== false,
					crop: upload === true ? true : upload.crop !== false,
					pasteURL: upload === true ? true : upload.pasteURL !== false,
				},
			}
			: {}),
	};
}
