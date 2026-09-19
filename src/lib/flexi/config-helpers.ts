import type { BlockConfig, Collection, CollectionField, FlexiCmsConfig, Global } from './types';
import { normalizeAuth, resolveAuthFields } from '../auth/fields';
import { resolveBlocks, globalBlocks } from './blocks';

export function getCollection(config: FlexiCmsConfig, slug: string): Collection | undefined {
	return config.collections.find((c) => c.slug === slug);
}

export function getGlobal(config: FlexiCmsConfig, slug: string): Global | undefined {
	return config.globals?.find((g) => g.slug === slug);
}

export function validateConfig(config: FlexiCmsConfig): string[] {
	const errors: string[] = [];
	const collections = new Set(config.collections.map((c) => c.slug));
	const globalSlugs = config.globals?.map((g) => g.slug) ?? [];

	if (config.defaultDepth !== undefined && config.defaultDepth < 0) {
		errors.push(`defaultDepth debe ser un entero >= 0`);
	}

	if (config.collections.some((c) => c.auth)) {
		const secret = config.secret || process.env.FLEXICMS_SECRET;
		if (!secret || secret.trim() === '') {
			errors.push(
				`'secret' es obligatorio en la config cuando alguna colección tiene 'auth' (o env FLEXICMS_SECRET)`,
			);
		}
	}

	if (config.email) {
		if (!config.email.defaultFromAddress || config.email.defaultFromAddress.trim() === '') {
			errors.push(`'email.defaultFromAddress' es obligatorio cuando 'email' está configurado`);
		}
		if (!config.email.defaultFromName || config.email.defaultFromName.trim() === '') {
			errors.push(`'email.defaultFromName' es obligatorio cuando 'email' está configurado`);
		}
	}

	if (config.admin?.user !== undefined) {
		const adminUser = getCollection(config, config.admin.user);
		if (!adminUser) {
			errors.push(`admin.user: la colección '${config.admin.user}' no existe`);
		} else if (!adminUser.auth) {
			errors.push(`admin.user: la colección '${config.admin.user}' debe tener 'auth' habilitado`);
		}
	}

	for (const slug of globalSlugs) {
		if (collections.has(slug)) {
			errors.push(`global '${slug}' colisiona con el slug de una colección`);
		}
	}
	const seenGlobals = new Set<string>();
	for (const slug of globalSlugs) {
		if (seenGlobals.has(slug)) {
			errors.push(`slug de global duplicado: '${slug}'`);
		}
		seenGlobals.add(slug);
	}

	for (const collection of config.collections) {
		validateFields(collection.slug, collection.fields, collections, errors);
		validateAdmin(collection, errors);
		validateAuth(collection, errors);
		validateAccess(collection.slug, collection.access, COLLECTION_ACCESS_OPS, errors);
	}
	for (const global of config.globals ?? []) {
		validateFields(global.slug, global.fields, collections, errors);
		validateAccess(global.slug, global.access, GLOBAL_ACCESS_OPS, errors);
	}

	validateGlobalBlocks(config, errors);

	return errors;
}

const COLLECTION_ACCESS_OPS = ['create', 'read', 'update', 'delete', 'admin', 'unlock'];
const GLOBAL_ACCESS_OPS = ['read', 'update'];
const FIELD_ACCESS_OPS = ['create', 'read', 'update'];
const STRING_FIELD_TYPES = ['text', 'textarea', 'slug', 'upload', 'email', 'code'];
/** Tipos con infraestructura implementada (R10 ⚠️/✅). El resto llega en Fase 8. */
const IMPLEMENTED_FIELD_TYPES = [
	'text',
	'textarea',
	'slug',
	'upload',
	'checkbox',
	'number',
	'date',
	'relationship',
	'email',
	'code',
	'json',
	'radio',
	'select',
	'array',
	'blocks',
	'group',
];

/** Tipos que aceptan `options` (`{ label, value }[]`). */
const OPTIONS_FIELD_TYPES = ['radio', 'select'];
/** Tipos que aceptan multi-valor `hasMany` (R1.4). */
const HAS_MANY_FIELD_TYPES = ['relationship', 'upload', 'select', 'number'];

function validateAccess(
	owner: string,
	access: unknown,
	allowedOps: string[],
	errors: string[],
): void {
	if (access === undefined) return;
	if (typeof access !== 'object' || access === null || Array.isArray(access)) {
		errors.push(`${owner}.access debe ser un objeto`);
		return;
	}
	for (const [op, fn] of Object.entries(access)) {
		if (!allowedOps.includes(op)) {
			errors.push(`${owner}.access.'${op}' no es una operación válida (${allowedOps.join('/')})`);
			continue;
		}
		if (typeof fn !== 'function') {
			errors.push(`${owner}.access.${op} debe ser una función`);
		}
	}
}

function validateAuth(collection: Collection, errors: string[]): void {
	if (!collection.auth) return;

	const auth = normalizeAuth(collection.auth);

	if (!Number.isInteger(auth.tokenExpiration) || auth.tokenExpiration <= 0) {
		errors.push(`${collection.slug}.auth.tokenExpiration debe ser un entero > 0 (segundos)`);
	}
	if (!Number.isInteger(auth.maxLoginAttempts) || auth.maxLoginAttempts < 0) {
		errors.push(`${collection.slug}.auth.maxLoginAttempts debe ser un entero >= 0 (0 desactiva)`);
	}
	if (typeof auth.lockTime !== 'number' || !Number.isFinite(auth.lockTime) || auth.lockTime < 0) {
		errors.push(`${collection.slug}.auth.lockTime debe ser un número >= 0 (ms)`);
	}
	if (!Number.isInteger(auth.depth) || auth.depth < 0) {
		errors.push(`${collection.slug}.auth.depth debe ser un entero >= 0`);
	}
	if (auth.forgotPassword.expiration !== undefined && (typeof auth.forgotPassword.expiration !== 'number' || auth.forgotPassword.expiration <= 0)) {
		errors.push(`${collection.slug}.auth.forgotPassword.expiration debe ser un número > 0 (ms)`);
	}

	if (auth.verify) {
		// El campo `email` se inyecta automáticamente (B1); la validación existe
		// por si la colección redefine `email` de forma incompatible.
		const emailField = collection.fields.find((f) => f.name === 'email');
		if (emailField && emailField.type !== 'text' && emailField.type !== 'email') {
			errors.push(`${collection.slug}.auth.verify: el campo 'email' debe ser de tipo 'text' o 'email'`);
		}
	}

	if (auth.loginWithUsername.enabled) {
		// El campo `username` se inyecta automáticamente (B4); la validación existe
		// por si la colección redefine `username` de forma incompatible.
		const usernameField = collection.fields.find((f) => f.name === 'username');
		if (usernameField && usernameField.type !== 'text') {
			errors.push(`${collection.slug}.auth.loginWithUsername: el campo 'username' debe ser de tipo 'text'`);
		}
	}

	for (const strategy of auth.strategies) {
		if (!strategy.name || strategy.name.trim() === '') {
			errors.push(`${collection.slug}.auth.strategies: cada estrategia requiere un 'name'`);
		}
	}
}

function validateAdmin(
	collection: Collection,
	errors: string[],
): void {
	const admin = collection.admin;
	if (!admin) return;

	const fields = resolveAuthFields(collection);

	if (admin.useAsTitle !== undefined && !fields.some((f) => f.name === admin.useAsTitle)) {
		errors.push(`${collection.slug}.admin.useAsTitle: campo '${admin.useAsTitle}' no existe`);
	}
	if (Array.isArray(admin.defaultColumns) && admin.defaultColumns.length > 0) {
		for (const name of admin.defaultColumns) {
			if (name !== 'id' && !fields.some((f) => f.name === name)) {
				errors.push(`${collection.slug}.admin.defaultColumns: campo '${name}' no existe`);
			}
		}
	}
	if (Array.isArray(admin.searchFields)) {
		const stringTypes = new Set(STRING_FIELD_TYPES);
		for (const name of admin.searchFields) {
			if (name === 'id') continue;
			const field = fields.find((f) => f.name === name);
			if (!field) {
				errors.push(`${collection.slug}.admin.searchFields: campo '${name}' no existe`);
			} else if (!stringTypes.has(field.type)) {
				errors.push(
					`${collection.slug}.admin.searchFields: campo '${name}' debe ser de tipo string (text/textarea/slug/upload/email/code)`,
				);
			}
		}
	}
}

function validateFields(
	owner: string,
	fields: CollectionField[],
	relationTargets: Set<string>,
	errors: string[],
): void {
	for (const field of fields) {
		validateFieldConfig(owner, field, errors, fields, relationTargets);
	}
}

/** Reglas per-field, reutilizadas por `validateConfig` y `sanitizeFields` (R3.1). */
export function validateFieldConfig(
	owner: string,
	field: CollectionField,
	errors: string[],
	fields: readonly CollectionField[],
	relationTargets: Set<string>,
	checkRelationExistence = true,
): void {
	if (!IMPLEMENTED_FIELD_TYPES.includes(field.type)) {
		errors.push(
			`${owner}.${field.name}: type '${field.type}' no está implementado todavía (ver specs/fields/common, Fase 8)`,
		);
	}
	if (field.type === 'relationship' && !field.relationTo) {
		errors.push(`${owner}.${field.name}: type 'relationship' requiere 'relationTo'`);
	}
	if (field.type === 'upload' && !field.relationTo) {
		errors.push(`${owner}.${field.name}: type 'upload' requiere 'relationTo'`);
	}
	if (field.relationTo !== undefined && field.type !== 'relationship' && field.type !== 'upload') {
		errors.push(
			`${owner}.${field.name}: 'relationTo' solo es válido con type 'relationship'/'upload'`,
		);
	}
	if (field.maxDepth !== undefined && field.type !== 'relationship') {
		errors.push(`${owner}.${field.name}: 'maxDepth' solo es válido con type 'relationship'`);
	}
	if (field.type === 'array') {
		const arrayField = field as CollectionField & { fields?: CollectionField[]; minRows?: number; maxRows?: number };
		if (!Array.isArray(arrayField.fields) || arrayField.fields.length === 0) {
			errors.push(`${owner}.${field.name}: type 'array' requiere 'fields' (array no vacío)`);
		} else {
			for (const rowField of arrayField.fields) {
				validateFieldConfig(
					`${owner}.${field.name}`,
					rowField,
					errors,
					arrayField.fields,
					relationTargets,
					checkRelationExistence,
				);
			}
		}
		const minRows = arrayField.minRows;
		const maxRows = arrayField.maxRows;
		if (minRows !== undefined && (!Number.isInteger(minRows) || minRows < 0)) {
			errors.push(`${owner}.${field.name}: 'minRows' debe ser un entero >= 0`);
		}
		if (maxRows !== undefined && (!Number.isInteger(maxRows) || maxRows < 0)) {
			errors.push(`${owner}.${field.name}: 'maxRows' debe ser un entero >= 0`);
		}
		if (minRows !== undefined && maxRows !== undefined && minRows > maxRows) {
			errors.push(`${owner}.${field.name}: 'minRows' no puede ser mayor que 'maxRows'`);
		}
	}
	if (field.type === 'blocks') {
		const bf = field as CollectionField & {
			blocks?: BlockConfig[];
			blockReferences?: string[];
			minRows?: number;
			maxRows?: number;
			filterOptions?: unknown;
		};
		const local = Array.isArray(bf.blocks) ? bf.blocks : [];
		const refs = Array.isArray(bf.blockReferences) ? bf.blockReferences : [];
		const hasLocal = local.length > 0;
		const hasRefs = refs.length > 0;
		if (!hasLocal && !hasRefs) {
			errors.push(`${owner}.${field.name}: type 'blocks' requiere 'blocks' (array no vacío) o 'blockReferences'`);
		} else if (hasLocal && hasRefs) {
			errors.push(
				`${owner}.${field.name}: 'blocks' no puede combinarse con 'blockReferences' (deja 'blocks' vacío, paridad Payload)`,
			);
		}
		if (hasLocal) {
			const seen = new Set<string>();
			for (const block of local) {
				if (block === null || typeof block !== 'object' || typeof block.slug !== 'string' || block.slug.trim() === '') {
					errors.push(`${owner}.${field.name}.blocks: cada bloque requiere un 'slug' string`);
					continue;
				}
				if (seen.has(block.slug)) {
					errors.push(`${owner}.${field.name}.blocks: slug de bloque duplicado '${block.slug}'`);
				}
				seen.add(block.slug);
				if (block.admin?.disableBlockName !== undefined && typeof block.admin.disableBlockName !== 'boolean') {
					errors.push(`${owner}.${field.name}.blocks.${block.slug}: 'admin.disableBlockName' debe ser boolean`);
				}
				if (block.admin?.group !== undefined && typeof block.admin.group !== 'string') {
					errors.push(`${owner}.${field.name}.blocks.${block.slug}: 'admin.group' debe ser string`);
				}
				const blockFields = Array.isArray(block.fields) ? block.fields : [];
				for (const blockField of blockFields) {
					validateFieldConfig(
						`${owner}.${field.name}.${block.slug}`,
						blockField,
						errors,
						blockFields,
						relationTargets,
						checkRelationExistence,
					);
				}
			}
		}
		if (refs.length > 0 && !refs.every((r) => typeof r === 'string' && r.trim() !== '')) {
			errors.push(`${owner}.${field.name}: 'blockReferences' debe contener strings no vacíos`);
		}
		const minRows = bf.minRows;
		const maxRows = bf.maxRows;
		if (minRows !== undefined && (!Number.isInteger(minRows) || minRows < 0)) {
			errors.push(`${owner}.${field.name}: 'minRows' debe ser un entero >= 0`);
		}
		if (maxRows !== undefined && (!Number.isInteger(maxRows) || maxRows < 0)) {
			errors.push(`${owner}.${field.name}: 'maxRows' debe ser un entero >= 0`);
		}
		if (minRows !== undefined && maxRows !== undefined && minRows > maxRows) {
			errors.push(`${owner}.${field.name}: 'minRows' no puede ser mayor que 'maxRows'`);
		}
		if (bf.filterOptions !== undefined && typeof bf.filterOptions !== 'function') {
			errors.push(`${owner}.${field.name}: 'filterOptions' debe ser una función`);
		}
	}
	if (field.type === 'group') {
		const groupField = field as CollectionField & { fields?: CollectionField[] };
		if (!Array.isArray(groupField.fields) || groupField.fields.length === 0) {
			errors.push(`${owner}.${field.name}: type 'group' requiere 'fields' (array no vacío)`);
		} else {
			for (const groupNested of groupField.fields) {
				validateFieldConfig(
					`${owner}.${field.name}`,
					groupNested,
					errors,
					groupField.fields,
					relationTargets,
					checkRelationExistence,
				);
			}
		}
	}
	if (field.hasMany !== undefined && !HAS_MANY_FIELD_TYPES.includes(field.type)) {
		errors.push(
			`${owner}.${field.name}: 'hasMany' solo es válido con type '${HAS_MANY_FIELD_TYPES.join('/')}'`,
		);
	}
	if (OPTIONS_FIELD_TYPES.includes(field.type) &&
			!Array.isArray((field as { options?: unknown }).options)) {
		errors.push(`${owner}.${field.name}: type '${field.type}' requiere 'options' (array no vacío)`);
	} else if (OPTIONS_FIELD_TYPES.includes(field.type)) {
		const options = (field as { options?: { label: string; value: string }[] }).options ?? [];
		const seen = new Set<string>();
		for (const option of options) {
			if (option === null || typeof option !== 'object' || typeof option.value !== 'string') {
				errors.push(`${owner}.${field.name}.options: cada opción requiere 'label' y 'value' string`);
			} else if (seen.has(option.value)) {
				errors.push(`${owner}.${field.name}.options: valor duplicado '${option.value}'`);
			} else {
				seen.add(option.value);
			}
		}
		if (options.length === 0) {
			errors.push(`${owner}.${field.name}: 'options' no puede estar vacío en type '${field.type}'`);
		}
		const defaultValue = field.defaultValue;
		if (defaultValue !== undefined && defaultValue !== null && typeof defaultValue !== 'function') {
			const targets = Array.isArray(defaultValue) ? defaultValue : [defaultValue];
			for (const value of targets) {
				if (typeof value === 'string' && !seen.has(value)) {
					errors.push(
						`${owner}.${field.name}.defaultValue: '${value}' no está entre los values de options`,
					);
				}
			}
		}
	}
	if (field.type !== 'slug' && (field.useAsSlug !== undefined || field.slugify !== undefined)) {
		errors.push(`${owner}.${field.name}: 'useAsSlug'/'slugify' solo son válidos con type 'slug'`);
	}
	if (field.type === 'slug') {
		const source = field.useAsSlug ?? 'title';
		const target = fields.find((f) => f.name === source);
		if (!target) {
			errors.push(
				`${owner}.${field.name}: type 'slug' requiere un campo '${source}' para autogenerar (usa 'useAsSlug')`,
			);
		} else if (!STRING_FIELD_TYPES.includes(target.type)) {
			errors.push(`${owner}.${field.name}.useAsSlug: '${source}' debe ser un campo de tipo string`);
		}
		if (field.slugify !== undefined && typeof field.slugify !== 'function') {
			errors.push(`${owner}.${field.name}.slugify debe ser una función`);
		}
	}
	if (checkRelationExistence && field.relationTo && !relationTargets.has(field.relationTo)) {
		errors.push(
			`${owner}.${field.name}: 'relationTo' apunta a la colección inexistente '${field.relationTo}'`,
		);
	}
	if (field.maxDepth !== undefined && (!Number.isInteger(field.maxDepth) || field.maxDepth < 0)) {
		errors.push(`${owner}.${field.name}: 'maxDepth' debe ser un entero >= 0`);
	}
	validateAccess(`${owner}.${field.name}`, field.access, FIELD_ACCESS_OPS, errors);
}

/** Recorre campos anidados (arrays y bloques) aplicando `cb` a cada hoja/field. */
function walkFieldTree(
	fields: readonly CollectionField[],
	cb: (field: CollectionField, owner: string) => void,
): void {
	for (const field of fields) {
		cb(field, '');
		if (field.type === 'array') {
			const rowFields = (field as CollectionField & { fields?: CollectionField[] }).fields ?? [];
			walkFieldTree(rowFields, cb);
		} else if (field.type === 'group') {
			const groupFields = (field as CollectionField & { fields?: CollectionField[] }).fields ?? [];
			walkFieldTree(groupFields, cb);
		} else if (field.type === 'blocks') {
			const blocks = (field as CollectionField & { blocks?: BlockConfig[] }).blocks ?? [];
			for (const block of blocks) walkFieldTree(block.fields ?? [], cb);
		}
	}
}

/**
 * Reglas globales de `blocks` (con acceso al registro `FlexiCmsConfig.blocks`):
 * - `blockReferences` deben existir en el registro global (R1.3/R5);
 * - aviso (no error, paridad Payload R4.5) si un campo dentro de un bloque tiene
 *   `unique`: crea índice único a nivel de colección, no por documento.
 */
function validateGlobalBlocks(config: FlexiCmsConfig, errors: string[]): void {
	const globalVisible = new Set(globalBlocks(config).map((b) => b.slug));

	const visit = (owner: string, fields: readonly CollectionField[]): void => {
		for (const field of fields) {
			if (field.type !== 'blocks') {
				if (field.type === 'array') {
					visit(owner, (field as CollectionField & { fields?: CollectionField[] }).fields ?? []);
				} else if (field.type === 'group') {
					visit(owner, (field as CollectionField & { fields?: CollectionField[] }).fields ?? []);
				}
				continue;
			}
			const bf = field as CollectionField & { blockReferences?: string[] };
			for (const slug of bf.blockReferences ?? []) {
				if (!globalVisible.has(slug)) {
					errors.push(
						`${owner}.${field.name}: 'blockReferences' apunta al bloque inexistente '${slug}' (regístralo en 'blocks' de la config)`,
					);
				}
			}
			for (const block of resolveBlocks(field, config)) {
				walkFieldTree(block.fields ?? [], (nested) => {
					if (nested.unique === true) {
						console.warn(
							`FlexiCMS: '${owner}.${field.name}' — 'unique' en el campo '${nested.name}' del bloque '${block.slug}' crea un índice único a nivel de colección, no por documento (paridad Payload R4.5)`,
						);
					}
				});
			}
		}
	};

	for (const collection of config.collections) visit(collection.slug, collection.fields);
	for (const global of config.globals ?? []) visit(global.slug, global.fields);
}