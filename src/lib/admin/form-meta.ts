import type { AccessRequest } from '../flexi/types';
import type { Collection, CollectionField, FieldType, FlexiCmsConfig } from '../flexi/types';
import { toClientField, serializeFieldFunction, type SerializedFieldFunction } from '../flexi/client-field';
import { AUTH_HIDDEN_FIELDS, AUTH_WRITE_PROTECTED_FIELDS, normalizeAuth, resolveAuthFields } from '../auth/fields';
import { buildAccessRequest, resolveAccess } from '../access';
import { generateFieldName } from '../slug';
import { resolveBlocks } from '../flexi/blocks';
import type { BlockConfig } from '../flexi/types';

/**
 * Meta de cada campo que el formulario del Admin necesita para renderizar y
 * respetar el field access (spec `specs/admin/collection-form`, F2/F3). Incluye
 * las props serializadas de R3 (R2 admin opts, condition, validate, defaultValue).
 */
export interface FormFieldMeta {
	name: string;
	type: FieldType;
	label: string;
	required: boolean;
	unique?: boolean;
	hasMany?: boolean;
	relationTo?: string;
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
	/** `admin.isSortable` (array/spec R2, default `true`). */
	isSortable?: boolean;
	/** `admin.addRowLabel` (array/spec R2). */
	addRowLabel?: string;
	/** Campos anidados de `array` (recursivo; access de fila out of scope). */
	fields?: FormFieldMeta[];
	/** Bloques de `blocks` (recursivo). */
	blocks?: FormBlocksMeta[];
	/** Slugs de bloques referenciados a nivel config (`blocks` debe estar vacío). */
	blockReferences?: string[];
	/** `filterOptions` serializada (blocks/spec R2/R4.4). */
	filterOptions?: SerializedFieldFunction | null;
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

export interface FormMeta {
	fields: FormFieldMeta[];
	isAuth: boolean;
	verifyEnabled: boolean;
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
export function toNestedFieldMeta(field: CollectionField): FormFieldMeta {
	const client = toClientField(field);
	const withScalars: FormFieldMeta = {
		name: field.name,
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
		withScalars.fields = (arrayField.fields ?? []).map(toNestedFieldMeta);
		withScalars.labels = arrayField.labels;
		withScalars.minRows = arrayField.minRows;
		withScalars.maxRows = arrayField.maxRows;
		withScalars.initCollapsed = client.admin?.initCollapsed;
		withScalars.isSortable = client.admin?.isSortable;
		withScalars.addRowLabel = client.admin?.addRowLabel;
	}
	if (field.type === 'group') {
		const groupField = field as CollectionField & { fields?: CollectionField[] };
		withScalars.fields = (groupField.fields ?? []).map(toNestedFieldMeta);
	}
	if (field.type === 'blocks') {
		const blocksField = field as {
			labels?: { singular?: string; plural?: string };
			minRows?: number;
			maxRows?: number;
		};
		withScalars.blocks = resolveBlocks(field).map(blockMeta);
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
	return withScalars;
}

/** Meta de un bloque (labels/disableBlockName/group + fields recursivos). */
function blockMeta(block: BlockConfig): FormBlocksMeta {
	const meta: FormBlocksMeta = {
		slug: block.slug,
		label: block.labels?.singular ?? block.slug,
		fields: (block.fields ?? []).map(toNestedFieldMeta),
	};
	if (block.labels && (block.labels.singular || block.labels.plural)) meta.labels = block.labels;
	if (block.admin?.disableBlockName === true) meta.disableBlockName = true;
	if (block.admin?.group !== undefined) meta.group = block.admin.group;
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
	const declared = new Set(collection.fields.map((f) => f.name));
	const req: AccessRequest = buildAccessRequest(collection, user, config);

	const fields: FormFieldMeta[] = [];

	for (const field of resolveAuthFields(collection)) {
		if (field.hidden === true) continue;
		if (isAuthInternal(field.name)) continue;
		if (field.name === 'username' && !declared.has('username')) continue;

		const [createRes, updateRes, readRes] = await Promise.all([
			resolveAccess({ owner: field, operation: 'create', req }),
			resolveAccess({ owner: field, operation: 'update', req }),
			resolveAccess({ owner: field, operation: 'read', req }),
		]);

		const client = toClientField(field);

		fields.push({
			name: client.name,
			type: client.type,
			label: client.label,
			required: client.required,
			unique: client.unique && true,
			hasMany: client.hasMany,
			relationTo: client.relationTo,
			writeProtected: client.writeProtected,
			placeholder: client.admin?.placeholder,
			autoComplete: client.admin?.autoComplete,
			rows: client.admin?.rows,
			readOnly: client.admin?.readOnly,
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
			...(field.type === 'array'
				? {
						fields: (field.fields ?? []).map(toNestedFieldMeta),
						labels: field.labels,
						minRows: field.minRows,
						maxRows: field.maxRows,
						initCollapsed: client.admin?.initCollapsed,
						isSortable: client.admin?.isSortable,
						addRowLabel: client.admin?.addRowLabel,
					}
				: {}),
			...(field.type === 'group'
				? {
						fields: (field.fields ?? []).map(toNestedFieldMeta),
					}
				: {}),
			...(field.type === 'blocks'
				? {
						blocks: resolveBlocks(field).map(blockMeta),
						labels: field.labels,
						minRows: field.minRows,
						maxRows: field.maxRows,
						initCollapsed: client.admin?.initCollapsed,
						isSortable: client.admin?.isSortable,
						...(Array.isArray(field.blockReferences) && field.blockReferences.length > 0
							? { blockReferences: field.blockReferences }
							: {}),
						...(typeof field.filterOptions === 'function'
							? { filterOptions: serializeFieldFunction(field.filterOptions) }
							: {}),
					}
				: {}),
			allowedCreate: createRes === true,
			allowedUpdate: updateRes === true,
			allowedRead: readRes === true,
			...(field.type === 'slug'
				? { useAsSlug: field.useAsSlug ?? 'title', autogenName: generateFieldName(field.name) }
				: {}),
		});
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

	return {
		fields,
		isAuth,
		verifyEnabled: Boolean(auth?.verify),
	};
}