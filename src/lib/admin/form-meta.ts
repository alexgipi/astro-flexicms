import type { AccessRequest } from '../flexi/types';
import type { Collection, CollectionField, FieldType, FlexiCmsConfig } from '../flexi/types';
import { toClientField, serializeFieldFunction, type SerializedFieldFunction } from '../flexi/client-field';
import { AUTH_HIDDEN_FIELDS, AUTH_WRITE_PROTECTED_FIELDS, normalizeAuth, resolveAuthFields } from '../auth/fields';
import { buildAccessRequest, resolveAccess } from '../access';
import { createHookContext } from '../hooks/context';
import { generateFieldName } from '../slug';
import { resolveBlocks } from '../flexi/blocks';
import { flattenContainerFields } from '../layout';
import type { BlockConfig } from '../flexi/types';
import type { SortKey, Where } from '../db';

/**
 * Meta de cada campo que el formulario del Admin necesita para renderizar y
 * respetar el field access (spec `specs/admin/collection-form`, F2/F3). Incluye
 * las props serializadas de R3 (R2 admin opts, condition, validate, defaultValue).
 */
export interface FormFieldMeta {
	/** En contenedores solo-presentación (`row`/`collapsible`/`tabs`) es `''`; en `collapsible`, `label` es el header. */
	name: string;
	type: FieldType;
	label: string;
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
	allowedCreate: boolean;
	allowedUpdate: boolean;
	allowedRead: boolean;
	/** R2 text/textarea. */
	placeholder?: string;
	/** R2 text. */
	autoComplete?: string;
	/** R2 textarea. */
	rows?: number;
	/** `admin.readOnly` (R2), además de `writeProtected` y access. */
	readOnly?: boolean;
	/** `admin.description` (R2). */
	description?: string;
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
	labels?: { singular?: string; plural?: string };
	/** Mínimo de filas (array/spec R2). */
	minRows?: number;
	/** Máximo de filas (array/spec R2). */
	maxRows?: number;
	/** `admin.initCollapsed` (array/spec R2). */
	initCollapsed?: boolean;
	/** `admin.width` (row/spec R1.3): ancho porcentual dentro de la fila. */
	width?: number;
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
	joinTypeLabel?: string;
	/** Columnas efectivas de la tabla de `join` (join/admin R5). */
	joinColumns?: { name: string; label: string; useAsTitle?: string }[];
	/** Ocultar la columna Type de la tabla de `join` (join/admin R5). */
	disableRowTypes?: boolean;
	/** Control "crear relacionado" de `join` (join/admin R5, default `true`). */
	allowCreate?: boolean;
}

/** Meta de un bloque para el Admin (blocks/spec R3). */
export interface FormBlocksMeta {
	slug: string;
	/** `labels.singular` o fallback a `slug`. */
	label: string;
	labels?: { singular?: string; plural?: string };
	/** `admin.disableBlockName`. */
	disableBlockName?: boolean;
	/** `admin.group`. */
	group?: string;
	fields: FormFieldMeta[];
}

/** Meta de una pestaña de `tabs` (tabs/spec R3; solo presentación). */
export interface FormTabsMeta {
	label: string;
	/** Contenedor de valor: con `name` los campos se guardan bajo esta clave (como `group`). */
	name?: string;
	description?: string;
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

			if (field.type === 'group') {
				const children = collect(field.fields ?? [], fieldPath);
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
}

/** `true` si el campo es un interno de auth y no debe pintarse en el form. */
function isAuthInternal(name: string): boolean {
	return (AUTH_HIDDEN_FIELDS as readonly string[]).includes(name) || (AUTH_WRITE_PROTECTED_FIELDS as readonly string[]).includes(name);
}

/** Meta de un campo anidado (array): access de fila out of scope → allowed por defecto. */
export function toNestedFieldMeta(field: CollectionField, config?: FlexiCmsConfig): FormFieldMeta {
	const client = toClientField(field);
	const fieldName = (field as { name?: string }).name ?? '';
	const withScalars: FormFieldMeta = {
		name: fieldName,
		type: field.type,
		label: client.label,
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
		description: client.admin?.description,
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
		...(field.type === 'slug'
			? { useAsSlug: field.useAsSlug ?? 'title', autogenName: generateFieldName(field.name) }
			: {}),
	};
	if (field.type === 'array') {
		const arrayField = field as { fields?: CollectionField[]; labels?: { singular?: string; plural?: string }; minRows?: number; maxRows?: number };
		withScalars.fields = (arrayField.fields ?? []).map((f) => toNestedFieldMeta(f, config));
		withScalars.labels = arrayField.labels;
		withScalars.minRows = arrayField.minRows;
		withScalars.maxRows = arrayField.maxRows;
		withScalars.initCollapsed = client.admin?.initCollapsed;
		withScalars.isSortable = client.admin?.isSortable;
		withScalars.addRowLabel = client.admin?.addRowLabel;
		withScalars.rowLabel = client.admin?.rowLabel;
	}
	if (field.type === 'group') {
		const groupField = field as CollectionField & { fields?: CollectionField[] };
		withScalars.fields = (groupField.fields ?? []).map((f) => toNestedFieldMeta(f, config));
	}
	if (field.type === 'row' || field.type === 'collapsible') {
		const containerField = field as CollectionField & { fields?: CollectionField[] };
		withScalars.fields = (containerField.fields ?? []).map((f) => toNestedFieldMeta(f, config));
		if (field.type === 'collapsible') {
			withScalars.initCollapsed = client.admin?.initCollapsed;
		}
	}
	if (field.type === 'tabs') {
		const tabsField = field as CollectionField & {
			tabs?: { label?: string; name?: string; description?: string; admin?: { condition?: unknown }; fields?: CollectionField[] }[];
		};
		withScalars.tabs = (tabsField.tabs ?? []).map((tab) => {
			const tabName = typeof tab.name === 'string' && tab.name.trim() !== '' ? tab.name : undefined;
			const meta: FormTabsMeta = {
				label: tab.label ?? tabLabelFromName(tabName ?? ''),
				fields: (tab.fields ?? []).map((f) => toNestedFieldMeta(f, config)),
			};
			if (tabName !== undefined) meta.name = tabName;
			if (tab.description !== undefined) meta.description = tab.description;
			if (typeof tab.admin?.condition === 'function') {
				meta.condition = serializeFieldFunction(tab.admin.condition);
			}
			return meta;
		});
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
	if (field.type === 'blocks') {
		const blocksField = field as {
			labels?: { singular?: string; plural?: string };
			minRows?: number;
			maxRows?: number;
		};
		withScalars.blocks = resolveBlocks(field).map((b) => blockMeta(b, config));
		withScalars.labels = blocksField.labels;
		withScalars.minRows = blocksField.minRows;
		withScalars.maxRows = blocksField.maxRows;
		withScalars.initCollapsed = client.admin?.initCollapsed;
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
	if (field.type === 'join' && config) {
		Object.assign(withScalars, resolveJoinMeta(field, config));
	}
	return withScalars;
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
function blockMeta(block: BlockConfig, config?: FlexiCmsConfig): FormBlocksMeta {
	const meta: FormBlocksMeta = {
		slug: block.slug,
		label: block.labels?.singular ?? block.slug,
		...(block.labels ? { labels: block.labels } : {}),
		fields: (block.fields ?? []).map((f) => toNestedFieldMeta(f, config)),
	};
	if (block.labels && (block.labels.singular || block.labels.plural)) meta.labels = block.labels;
	if (block.admin?.disableBlockName === true) meta.disableBlockName = true;
	if (block.admin?.group !== undefined) meta.group = block.admin.group;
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
): { joinTypeLabel?: string; joinColumns: { name: string; label: string; useAsTitle?: string }[]; disableRowTypes?: boolean; allowCreate?: boolean } {
	const joinField = field as { collection?: string; admin?: { defaultColumns?: string[]; allowCreate?: boolean; disableRowTypes?: boolean } };
	const target = joinField.collection ? config.collections.find((c) => c.slug === joinField.collection) : undefined;
	const columnName = (name: string) => {
		const f = flattenContainerFields(target?.fields ?? []).find((x) => x.name === name);
		const m: { name: string; label: string; useAsTitle?: string } = {
			name,
			label: f?.label ?? (name === 'id' ? 'ID' : name),
		};
		if (f && (f.type === 'relationship' || f.type === 'upload') && typeof f.relationTo === 'string') {
			const related = config.collections.find((c) => c.slug === f.relationTo);
			if (related?.admin?.useAsTitle) m.useAsTitle = related.admin.useAsTitle;
		}
		return m;
	};

	const declared =
		joinField.admin?.defaultColumns ??
		target?.admin?.defaultColumns ??
		(() => {
			const avail = flattenContainerFields(target?.fields ?? [])
				.filter((f) => !['join', 'ui'].includes(f.type) && f.hidden !== true && !isAuthInternal(f.name))
				.map((f) => f.name);
			return target?.auth
				? ['id', 'email', 'username', ...avail.filter((n) => !['id', 'email', 'username'].includes(n))].slice(0, 5)
				: ['id', ...avail.filter((n) => n !== 'id')].slice(0, 4);
		})();

	return {
		...(target ? { joinTypeLabel: target.label } : {}),
		joinColumns: declared.map(columnName),
		...(joinField.admin?.disableRowTypes === true ? { disableRowTypes: true } : {}),
		...(joinField.admin?.allowCreate === false ? { allowCreate: false } : {}),
	};
}

/** Meta de un campo a nivel de raíz (F2): scalar/estructural de `toNestedFieldMeta` +
 * flags de access evaluados con el user del admin. En contenedores de raíz
 * (`row`/`collapsible`/`tabs`) se evalúa además el access de cada hijo (decision C),
 * salvo los hijos de `tab` con `name`, que se comportan como `group` (sub-objeto valorado). */
async function rootFieldMeta(field: CollectionField, req: AccessRequest, config: FlexiCmsConfig): Promise<FormFieldMeta> {
	const [createRes, updateRes, readRes] = await Promise.all([
		resolveAccess({ owner: field, operation: 'create', req }),
		resolveAccess({ owner: field, operation: 'update', req }),
		resolveAccess({ owner: field, operation: 'read', req }),
	]);

	const meta: FormFieldMeta = {
		...toNestedFieldMeta(field, config),
		allowedCreate: createRes === true,
		allowedUpdate: updateRes === true,
		allowedRead: readRes === true,
	};

	if (field.type === 'row' || field.type === 'collapsible') {
		const childFields = ((field as CollectionField & { fields?: CollectionField[] }).fields ?? []).filter(
			(c) => (c as { hidden?: boolean }).hidden !== true,
		);
		meta.fields = await Promise.all(childFields.map((f) => rootFieldMeta(f, req, config)));
	} else if (field.type === 'tabs') {
		const tabs =
			(field as CollectionField & {
				tabs?: { label?: string; name?: string; description?: string; admin?: { condition?: unknown }; fields?: CollectionField[] }[];
			}).tabs ?? [];
		meta.tabs = await Promise.all(
			tabs.map(async (tab) => {
				const tabName = typeof tab.name === 'string' && tab.name.trim() !== '' ? tab.name : undefined;
				const tabMeta: FormTabsMeta = {
					label: tab.label ?? tabLabelFromName(tab.name ?? ''),
					fields: await Promise.all(
						((tab.fields ?? []).filter((c) => (c as { hidden?: boolean }).hidden !== true)).map((f) =>
							rootFieldMeta(f, req, config),
						),
					),
				};
				if (tabName !== undefined) tabMeta.name = tabName;
				if (tab.description !== undefined) tabMeta.description = tab.description;
				if (typeof tab.admin?.condition === 'function') {
					tabMeta.condition = serializeFieldFunction(tab.admin.condition);
				}
				return tabMeta;
			}),
		);
	}

	return meta;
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

	const fields: FormFieldMeta[] = [];

	for (const field of resolveAuthFields(collection)) {
		const fieldName = (field as { name?: string }).name ?? '';
		if (field.hidden === true) continue;
		if (isAuthInternal(fieldName)) continue;
		if (fieldName === 'username' && !declared.has('username')) continue;
		if (collection.upload && mode === 'create' && fieldName === 'filename') continue;
		fields.push(await rootFieldMeta(field, req, config));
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
				},
			}
			: {}),
	};
}