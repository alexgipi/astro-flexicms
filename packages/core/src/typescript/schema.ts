import type {
	Collection,
	CollectionField,
	Field,
	FlexiCmsConfig,
	Global,
	TaskConfig,
	WorkflowConfig,
	TypeScriptJsonSchema,
} from '../flexi/types';
import { resolveAuthFields } from '../auth/fields';
import { resolveBlocks } from '../flexi/blocks';
import { injectDraftStatusField } from '../versions/status';
import { customIDType } from '../custom-id';

/**
 * Builder JSON schema → interfaces (typescript/generating-types R4/R5/R8/R10).
 * El schema intermedio es también el contrato de los mutadores de
 * `typescript.schema` (R2/R6/R9), por lo que se expore públicamente.
 */

export interface BuildSchemaOptions {
	/** Directorio base para resolver `$ref` externos (default `process.cwd()`). */
	cwd?: string;
	/** Callback de avisos (colisiones de nombre). */
	warn?: (message: string) => void;
}

export interface BuildSchemaResult {
	schema: TypeScriptJsonSchema;
	warnings: string[];
}

interface BuildContext {
	config: FlexiCmsConfig;
	definitions: Record<string, TypeScriptJsonSchema>;
	usedNames: Set<string>;
	warnings: string[];
	warn: (message: string) => void;
	idType: 'string' | 'number';
	collectionIDTypes: Map<string, 'string' | 'number'>;
	localeCodes: string[];
	collectionNames: Map<string, string>;
}

const object = (properties: Record<string, TypeScriptJsonSchema> = {}, required: string[] = []): TypeScriptJsonSchema => ({
	type: 'object',
	properties,
	required,
	additionalProperties: false,
});

const ref = (name: string): TypeScriptJsonSchema => ({ $ref: `#/definitions/${name}` });

const empty = (): TypeScriptJsonSchema => ({});

/** Slug → PascalCase (R11). Los guiones, espacios y guiones bajos separan palabras. */
export function pascalCase(value: string): string {
	const words = String(value)
		.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
		.split(/[^A-Za-z0-9]+/)
		.filter(Boolean);
	const joined = words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join('');
	if (joined === '') return 'Anonymous';
	return /^[A-Za-z_]/.test(joined) ? joined : `T${joined}`;
}

/** `interfaceName` explícito: se sanea pero se respeta la capitalización del usuario. */
export function sanitizeInterfaceName(value: string): string {
	const cleaned = String(value)
		.split(/[^A-Za-z0-9_$]+/)
		.filter(Boolean)
		.join('');
	if (cleaned === '') return 'Anonymous';
	return /^[A-Za-z_$]/.test(cleaned) ? cleaned : `_${cleaned}`;
}

function uniqueName(desired: string, ctx: BuildContext): string {
	const base = sanitizeInterfaceName(desired);
	if (!ctx.usedNames.has(base)) {
		ctx.usedNames.add(base);
		return base;
	}
	for (let index = 2; ; index++) {
		const candidate = `${base}${index}`;
		if (!ctx.usedNames.has(candidate)) {
			const message = `Nombre de interfaz duplicado '${base}' → '${candidate}' (typescript/generating-types R5/R11)`;
			ctx.warnings.push(message);
			ctx.warn(message);
			ctx.usedNames.add(candidate);
			return candidate;
		}
	}
}

function localeCodes(config: FlexiCmsConfig): string[] {
	return (config.localization?.locales ?? []).map((locale) =>
		typeof locale === 'string' ? locale : (locale as { code?: string }).code ?? '')
		.filter((code): code is string => code !== '');
}

/** D2: `localized` persiste como mapa por locale, no como valor plano. */
function localizedSchema(value: TypeScriptJsonSchema, ctx: BuildContext): TypeScriptJsonSchema {
	if (ctx.localeCodes.length === 0) {
		return { type: 'object', additionalProperties: value };
	}
	const properties: Record<string, TypeScriptJsonSchema> = {};
	for (const code of ctx.localeCodes) properties[code] = value;
	return object(properties);
}

function fieldObjectSchema(fields: CollectionField[], ctx: BuildContext, ownerName: string): TypeScriptJsonSchema {
	const properties: Record<string, TypeScriptJsonSchema> = {};
	const required: string[] = [];
	for (const field of effectiveFields(fields)) {
		const name = (field as { name?: string }).name;
		if (!name) continue;
		properties[name] = fieldSchema(field, ctx, ownerName);
		if (field.required === true) required.push(name);
	}
	return object(properties, required);
}

/**
 * Campos que no persisten valor propio (layout.ts: `flattenContainerFields`):
 * `row`/`collapsible` y `ui` se descartan; `group` sin `name` se aplanta; un
 * tab con `name` se convierte en un `group` sintético.
 */
function effectiveFields(fields: CollectionField[]): CollectionField[] {
	const out: CollectionField[] = [];
	for (const field of fields) {
		switch (field.type) {
			case 'ui':
				break;
			case 'row':
			case 'collapsible':
				out.push(...effectiveFields(field.fields as CollectionField[]));
				break;
			case 'tabs':
				for (const tab of field.tabs) {
					if (tab.name) {
						out.push({ name: tab.name, type: 'group', fields: tab.fields, ...(tab.interfaceName ? { interfaceName: tab.interfaceName } : {}) } as CollectionField);
					} else {
						out.push(...effectiveFields(tab.fields as CollectionField[]));
					}
				}
				break;
			case 'group':
				if (field.name) out.push(field);
				else out.push(...effectiveFields(field.fields as CollectionField[]));
				break;
			default:
				out.push(field);
		}
	}
	return out;
}

function refForCollection(slug: string, ctx: BuildContext): TypeScriptJsonSchema {
	const name = ctx.collectionNames.get(slug);
	return name ? ref(name) : { type: ctx.collectionIDTypes.get(slug) ?? ctx.idType };
}

function referenceSchema(field: CollectionField & { relationTo?: string | string[] }, ctx: BuildContext): TypeScriptJsonSchema {
	const relationTo = field.relationTo === undefined
		? []
		: Array.isArray(field.relationTo) ? field.relationTo : [field.relationTo];
	const polymorphic = Array.isArray(field.relationTo);
	const docs = relationTo.map((slug) => refForCollection(slug, ctx));
	const targetIDType = !polymorphic && relationTo.length === 1
		? ctx.collectionIDTypes.get(relationTo[0]!) ?? ctx.idType
		: ctx.idType;
	const idSchema: TypeScriptJsonSchema = { type: targetIDType };
	let base: TypeScriptJsonSchema;
	if (docs.length === 0) {
		base = idSchema;
	} else if (docs.length === 1 && !polymorphic) {
		base = { anyOf: [idSchema, docs[0]!] };
	} else {
		const envelope = object({
			relationTo: polymorphic ? { type: 'string', enum: relationTo } : { type: 'string' },
			value: docs.length === 1 ? docs[0]! : { anyOf: docs },
		}, ['relationTo', 'value']);
		base = { anyOf: [idSchema, envelope] };
	}
	return field.hasMany === true ? { type: 'array', items: base } : base;
}

function withRowId(shape: TypeScriptJsonSchema): TypeScriptJsonSchema {
	const properties: Record<string, TypeScriptJsonSchema> = {
		id: { type: 'string' },
		...(shape.properties ?? {}),
	};
	const required = ['id', ...(shape.required ?? []).filter((name) => name !== 'id')];
	return object(properties, required);
}

function blockSchemas(field: CollectionField & { blocks?: unknown; blockReferences?: string[] }, ctx: BuildContext, ownerName: string): TypeScriptJsonSchema[] {
	const blocks = resolveBlocks(field as CollectionField, ctx.config);
	if (blocks.length === 0) return [];
	return blocks.map((block) => {
		const explicit = (block as { interfaceName?: string }).interfaceName;
		const fieldName = (field as { name?: string }).name ?? 'block';
		const name = uniqueName(explicit ?? pascalCase(`${ownerName}-${fieldName}-${block.slug}`), ctx);
		const shape = withRowId(fieldObjectSchema(block.fields, ctx, name));
		const properties = shape.properties ?? {};
		const required = [...(shape.required ?? [])];
		properties.blockType = { type: 'string', enum: [block.slug] };
		required.push('blockType');
		if (block.admin?.disableBlockName !== true) properties.blockName = { type: 'string' };
		ctx.definitions[name] = object(properties, required);
		return ref(name);
	});
}

function fieldSchema(field: CollectionField, ctx: BuildContext, ownerName: string): TypeScriptJsonSchema {
	let schema: TypeScriptJsonSchema;
	switch (field.type) {
		case 'text':
		case 'textarea':
		case 'slug':
		case 'email':
		case 'code':
			schema = { type: 'string' };
			break;
		case 'checkbox':
			schema = { type: 'boolean' };
			break;
		case 'number':
			schema = field.hasMany === true ? { type: 'array', items: { type: 'number' } } : { type: 'number' };
			break;
		case 'date':
			schema = { type: 'string', format: 'date-time' };
			break;
		case 'json':
		case 'richText':
			schema = empty(); // unknownAny → unknown (spec R4)
			break;
		case 'point':
			schema = { type: 'array', items: [{ type: 'number' }, { type: 'number' }], minItems: 2, maxItems: 2 };
			break;
		case 'select':
		case 'radio': {
			const options = (field as { options?: Array<{ value: string }> }).options ?? [];
			const base: TypeScriptJsonSchema = options.length > 0
				? { type: 'string', enum: options.map((option) => option.value) }
				: { type: 'string' };
			schema = field.hasMany === true ? { type: 'array', items: base } : base;
			break;
		}
		case 'relationship':
		case 'upload':
			schema = referenceSchema(field as CollectionField & { relationTo?: string | string[] }, ctx);
			break;
		case 'join': {
			const target = (field as { collection?: string }).collection ?? '';
			const docs = refForCollection(target, ctx);
			schema = { type: 'array', items: docs };
			break;
		}
		case 'group': {
			const shape = fieldObjectSchema((field as { fields: CollectionField[] }).fields, ctx, ownerName);
			const explicit = (field as { interfaceName?: string }).interfaceName;
			if (explicit) {
				const name = uniqueName(explicit, ctx);
				ctx.definitions[name] = shape;
				schema = ref(name);
			} else {
				schema = shape;
			}
			break;
		}
		case 'array': {
			const itemName = (field as { interfaceName?: string }).interfaceName;
			const itemShape = withRowId(fieldObjectSchema((field as { fields: CollectionField[] }).fields, ctx, ownerName));
			const item = itemName ? (() => {
				const name = uniqueName(itemName, ctx);
				ctx.definitions[name] = itemShape;
				return ref(name);
			})() : itemShape;
			schema = { type: 'array', items: item };
			break;
		}
		case 'blocks': {
			const variants = blockSchemas(field as CollectionField & { blocks?: unknown; blockReferences?: string[] }, ctx, ownerName);
			const explicit = (field as { interfaceName?: string }).interfaceName;
			const item = variants.length === 0
				? empty()
				: variants.length === 1 ? variants[0]! : { anyOf: variants };
			if (explicit) {
				const name = uniqueName(explicit, ctx);
				ctx.definitions[name] = { type: 'array', items: item };
				schema = ref(name);
			} else {
				schema = { type: 'array', items: item };
			}
			break;
		}
		default:
			schema = empty();
	}
	return (field as { localized?: boolean }).localized === true ? localizedSchema(schema, ctx) : schema;
}

function documentSchema(
	fields: CollectionField[],
	ctx: BuildContext,
	name: string,
	withTimestamps: boolean,
	idType: 'string' | 'number' = ctx.idType,
	globalSlug?: string,
): TypeScriptJsonSchema {
	const ownerName = name;
	const properties: Record<string, TypeScriptJsonSchema> = { id: { type: idType } };
	const required = ['id'];
	for (const field of effectiveFields(fields)) {
		const fieldName = (field as { name?: string }).name;
		if (!fieldName) continue;
		properties[fieldName] = fieldSchema(field, ctx, ownerName);
		// `id` ya está en `required`: no duplicarlo cuando se declara como override.
		if (field.required === true && fieldName !== 'id') required.push(fieldName);
	}
	if (globalSlug !== undefined) {
		properties.globalType = { type: 'string', enum: [globalSlug] };
		required.push('globalType');
	}
	if (withTimestamps) {
		properties.createdAt = { type: 'string', format: 'date-time' };
		properties.updatedAt = { type: 'string', format: 'date-time' };
		required.push('createdAt', 'updatedAt');
	}
	return object(properties, required);
}

function taskOrWorkflowSchema(
	entry: TaskConfig<any, any> | WorkflowConfig<any>,
	ctx: BuildContext,
	prefix: 'Task' | 'Workflow',
	withOutput: boolean,
): TypeScriptJsonSchema {
	const explicit = (entry as { interfaceName?: string }).interfaceName;
	const baseName = uniqueName(explicit ? sanitizeInterfaceName(explicit) : `${prefix}${pascalCase(entry.slug)}`, ctx);
	const input = (entry as { inputSchema?: Field[] }).inputSchema;
	ctx.definitions[baseName] = input ? fieldObjectSchema(input as CollectionField[], ctx, baseName) : object();
	const valueProperties: Record<string, TypeScriptJsonSchema> = { input: ref(baseName) };
	const valueRequired = ['input'];
	if (withOutput) {
		const output = (entry as { outputSchema?: Field[] }).outputSchema;
		if (output) {
			const outputName = uniqueName(`${baseName}Output`, ctx);
			ctx.definitions[outputName] = fieldObjectSchema(output as CollectionField[], ctx, baseName);
			valueProperties.output = ref(outputName);
			valueRequired.push('output');
		}
	}
	const valueName = uniqueName(`${baseName}Types`, ctx);
	ctx.definitions[valueName] = object(valueProperties, valueRequired);
	return ref(valueName);
}

/**
 * Construye el JSON schema completo (definitions + mapa de colecciones,
 * globals, tasks y workflows) sobre la config efectiva post-plugins (R3).
 */
export function buildTypescriptSchema(config: FlexiCmsConfig, options: BuildSchemaOptions = {}): BuildSchemaResult {
	const warnings: string[] = [];
	const warn = options.warn ?? (() => {});
	const ctx: BuildContext = {
		config,
		definitions: {},
		usedNames: new Set<string>(),
		warnings,
		warn,
		idType: (config.db as { idType?: string } | undefined)?.idType === 'serial' ? 'number' : 'string',
		collectionIDTypes: new Map(),
		localeCodes: localeCodes(config),
		collectionNames: new Map<string, string>(),
	};

	// Reservar primero todos los nombres para que las referencias entre
	// colecciones resuelvan aunque se declaren después.
	const collections = config.collections ?? [];
	for (const collection of collections) {
		ctx.collectionNames.set(collection.slug, uniqueName(pascalCase(collection.slug), ctx));
		ctx.definitions[ctx.collectionNames.get(collection.slug)!] = object();
	}
	const globals = config.globals ?? [];
	const globalNames = new Map<string, string>();
	for (const global of globals) {
		globalNames.set(global.slug, uniqueName(pascalCase(global.slug), ctx));
		ctx.definitions[globalNames.get(global.slug)!] = object();
	}

	const collectionProperties: Record<string, TypeScriptJsonSchema> = {};
	for (const collection of collections) {
		const name = ctx.collectionNames.get(collection.slug)!;
		const withStatus = collection.versions !== undefined && collection.versions !== true &&
			typeof collection.versions === 'object' && collection.versions.drafts !== undefined;
		const fields = resolveAuthFields(collection);
		const withFields = withStatus ? injectDraftStatusField({ ...collection, fields }, 'collection', config) : { ...collection, fields };
		const collectionIDType = customIDType(collection) === 'number' ? 'number' : ctx.idType;
		ctx.collectionIDTypes.set(collection.slug, collectionIDType);
		Object.assign(ctx.definitions[name]!, documentSchema(withFields.fields, ctx, name, true, collectionIDType));
		collectionProperties[collection.slug] = ref(name);
	}

	const globalProperties: Record<string, TypeScriptJsonSchema> = {};
	for (const global of globals) {
		const name = globalNames.get(global.slug)!;
		const withStatus = global.versions !== undefined && global.versions !== true &&
			typeof global.versions === 'object' && global.versions.drafts !== undefined;
		const target: Global = withStatus ? injectDraftStatusField(global, 'global', config) : global;
		Object.assign(ctx.definitions[name]!, documentSchema(target.fields, ctx, name, false, ctx.idType, global.slug));
		globalProperties[global.slug] = ref(name);
	}

	const taskProperties: Record<string, TypeScriptJsonSchema> = {};
	for (const task of config.jobs?.tasks ?? []) {
		taskProperties[task.slug] = taskOrWorkflowSchema(task, ctx, 'Task', true);
	}
	const workflowProperties: Record<string, TypeScriptJsonSchema> = {};
	for (const workflow of config.jobs?.workflows ?? []) {
		workflowProperties[workflow.slug] = taskOrWorkflowSchema(workflow, ctx, 'Workflow', false);
	}

	const schema: TypeScriptJsonSchema = {
		type: 'object',
		properties: {
			collections: object(collectionProperties, Object.keys(collectionProperties)),
			globals: object(globalProperties, Object.keys(globalProperties)),
			tasks: object(taskProperties, Object.keys(taskProperties)),
			workflows: object(workflowProperties, Object.keys(workflowProperties)),
		},
		required: ['collections', 'globals', 'tasks', 'workflows'],
		additionalProperties: false,
		definitions: ctx.definitions,
	};
	return { schema, warnings };
}
