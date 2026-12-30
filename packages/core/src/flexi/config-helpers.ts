import type {
	BlockConfig,
	Collection,
	CollectionField,
	Endpoint,
	FlexiCmsConfig,
	Global,
	LivePreviewEntityConfig,
} from './types';
import { normalizeAuth, resolveAuthFields } from '../auth/fields';
import { resolveBlocks, globalBlocks } from './blocks';
import { flattenContainerFields } from '../layout';
import { isSafeFieldPath, isSafeLinkPrefix } from '../admin/ui-link';
import { getJoinOrderFieldName } from '../orderable';
import { getDefaultCollectionLabels } from './labels';
import { isCronParseable } from '../jobs/cron';
import { hasSchedulePublishEnabled, SCHEDULE_PUBLISH_TASK_SLUG } from '../versions/scheduled-publish';
import { hasIDGenerator } from '../custom-id';
import { JOBS_TABLE } from '../jobs/table';
import { validateLockDocuments } from '../locks/config';
import { validateRichTextEditorConfig } from '@flexicms/richtext/server';

export function getCollection(config: FlexiCmsConfig, slug: string): Collection | undefined {
	const collection = config.collections.find((c) => c.slug === slug);
	if (!collection) return undefined;
	const defaults = getDefaultCollectionLabels(collection.slug);
	return {
		...collection,
		labels: {
			singular: collection.labels?.singular ?? defaults.singular,
			plural: collection.labels?.plural ?? defaults.plural,
		},
	};
}

export function getGlobal(config: FlexiCmsConfig, slug: string): Global | undefined {
	return config.globals?.find((g) => g.slug === slug);
}

/**
 * live-preview/spec R1.6 (versión mínima de la Fase 0): una entidad muestra el
 * botón de Live Preview cuando tiene override propio (`admin.livePreview`,
 * salvo `false` explícito) o cuando su slug está listado en la config raíz
 * `admin.livePreview.collections`/`.globals`.
 */
export function isLivePreviewEnabled(
	config: FlexiCmsConfig,
	slug: string,
): boolean {
	const entity =
		getCollection(config, slug)?.admin?.livePreview ??
		getGlobal(config, slug)?.admin?.livePreview;
	if (entity !== undefined) return entity !== false;
	const root = config.admin?.livePreview;
	return Boolean(
		root?.collections?.includes(slug) || root?.globals?.includes(slug),
	);
}

/**
 * live-preview/spec R1.3: config efectiva de una entidad, fusionada root→entity
 * con prevalencia del override. `null` significa "sin preview" (entidad
 * deshabilitada, no listada o sin URL ni en raíz ni en el override).
 */
export function resolveLivePreviewConfig(
	config: FlexiCmsConfig,
	slug: string,
): LivePreviewEntityConfig | null {
	if (!isLivePreviewEnabled(config, slug)) return null;
	const root = config.admin?.livePreview;
	const base: LivePreviewEntityConfig = {
		...(root?.url !== undefined ? { url: root.url } : {}),
		...(root?.breakpoints !== undefined ? { breakpoints: root.breakpoints } : {}),
	};
	const entity =
		getCollection(config, slug)?.admin?.livePreview ??
		getGlobal(config, slug)?.admin?.livePreview;
	if (entity === undefined || entity === true) {
		return base.url !== undefined ? base : null;
	}
	if (typeof entity !== 'object' || entity === null) return null;
	const merged: LivePreviewEntityConfig = {
		...(entity.url !== undefined ? { url: entity.url } : base.url !== undefined ? { url: base.url } : {}),
		...(entity.breakpoints !== undefined
			? { breakpoints: entity.breakpoints }
			: base.breakpoints !== undefined ? { breakpoints: base.breakpoints } : {}),
	};
	return merged.url !== undefined ? merged : null;
}

/**
 * Valida una entrada de `jobs.autoRun`. Compartida por `validateConfig` (forma
 * array, estática) y `resolveAutoRunEntries` (forma función, resuelta en caliente)
 * para que ambas aplicuen exactamente las mismas reglas (queues F5).
 */
export function validateAutoRunEntry(entry: unknown, label: string): string[] {
	const errors: string[] = [];
	if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
		errors.push(`${label} debe ser un objeto`);
		return errors;
	}
	const a = entry as Record<string, unknown>;
	if (typeof a.cron !== 'string' || a.cron.trim() === '') {
		errors.push(`${label}.cron requerido`);
	} else if (!isCronParseable(a.cron)) {
		errors.push(`${label}.cron invalido: '${a.cron}'`);
	}
	if (a.queue !== undefined && (typeof a.queue !== 'string' || a.queue.trim() === '')) {
		errors.push(`${label}.queue debe ser un string no vacio`);
	}
	if (a.limit !== undefined && (!Number.isInteger(a.limit) || (a.limit as number) <= 0)) {
		errors.push(`${label}.limit debe ser un entero >= 1`);
	}
	if (a.disableScheduling !== undefined && typeof a.disableScheduling !== 'boolean') {
		errors.push(`${label}.disableScheduling debe ser boolean`);
	}
	return errors;
}

function validateLivePreviewBreakpoints(owner: string, value: unknown, errors: string[]): void {
	if (!Array.isArray(value)) {
		errors.push(`${owner}.breakpoints debe ser un array`);
		return;
	}
	for (const [index, breakpoint] of value.entries()) {
		const label = `${owner}.breakpoints[${index}]`;
		if (!breakpoint || typeof breakpoint !== 'object' || Array.isArray(breakpoint)) {
			errors.push(`${label} debe ser un objeto`);
			continue;
		}
		const bp = breakpoint as Record<string, unknown>;
		for (const key of ['label', 'name'] as const) {
			if (typeof bp[key] !== 'string' || (bp[key] as string).trim() === '') {
				errors.push(`${label}.${key} debe ser un string no vacío`);
			}
		}
		for (const key of ['width', 'height'] as const) {
			if (!Number.isSafeInteger(bp[key]) || (bp[key] as number) <= 0) {
				errors.push(`${label}.${key} debe ser un entero positivo`);
			}
		}
	}
}

/** live-preview/spec R1.7: validación del shape de `admin.livePreview`. */
function validateLivePreviewEntity(owner: string, value: unknown, errors: string[]): void {
	if (value === undefined || typeof value === 'boolean') return;
	if (!value || typeof value !== 'object' || Array.isArray(value)) {
		errors.push(`${owner} debe ser boolean o un objeto`);
		return;
	}
	const options = value as Record<string, unknown>;
	if (options.url !== undefined && typeof options.url !== 'string' && typeof options.url !== 'function') {
		errors.push(`${owner}.url debe ser un string o una función`);
	}
	if (options.breakpoints !== undefined) {
		validateLivePreviewBreakpoints(owner, options.breakpoints, errors);
	}
}

function validateLivePreview(config: FlexiCmsConfig, collections: Set<string>, globalSlugs: string[], errors: string[]): void {
	const root = config.admin?.livePreview;
	if (root === undefined) return;
	validateLivePreviewEntity('admin.livePreview', root, errors);
	if (!root || typeof root !== 'object' || Array.isArray(root)) return;
	const options = root as unknown as Record<string, unknown>;
	if (options.url === undefined) {
		errors.push('admin.livePreview.url es obligatorio');
	}
	for (const [key, slugs] of [['collections', collections], ['globals', new Set(globalSlugs)]] as const) {
		if (options[key] === undefined) continue;
		if (!Array.isArray(options[key])) {
			errors.push(`admin.livePreview.${key} debe ser un array de slugs`);
			continue;
		}
		for (const slug of options[key] as unknown[]) {
			if (typeof slug !== 'string' || slug.trim() === '') {
				errors.push(`admin.livePreview.${key} debe contener strings no vacíos`);
			} else if (!slugs.has(slug)) {
				errors.push(`admin.livePreview.${key}: la entidad '${slug}' no existe`);
			}
		}
	}
}

/** spec authentication I1–I6: validación de `admin.autoRefresh` y `admin.autoLogin`. */
function validateAdminAutoOptions(config: FlexiCmsConfig, errors: string[]): void {
	if (config.admin?.autoRefresh !== undefined && typeof config.admin.autoRefresh !== 'boolean') {
		errors.push('admin.autoRefresh debe ser boolean');
	}

	const autoLogin = config.admin?.autoLogin;
	if (autoLogin === undefined || autoLogin === false) return;
	if (autoLogin === null || typeof autoLogin !== 'object' || Array.isArray(autoLogin)) {
		errors.push('admin.autoLogin debe ser false o un objeto { email?, username?, password?, prefillOnly? }');
		return;
	}

	const options = autoLogin as unknown as Record<string, unknown>;
	let hasEmail = false;
	let hasUsername = false;

	if (options.email !== undefined) {
		if (typeof options.email !== 'string' || options.email.trim() === '') {
			errors.push('admin.autoLogin.email debe ser un string no vacío');
		} else {
			hasEmail = true;
		}
	}
	if (options.username !== undefined) {
		if (typeof options.username !== 'string' || options.username.trim() === '') {
			errors.push('admin.autoLogin.username debe ser un string no vacío');
		} else {
			hasUsername = true;
		}
	}
	if (!hasEmail && !hasUsername) {
		errors.push("admin.autoLogin requiere 'email' o 'username'");
	}
	if (options.prefillOnly !== undefined && typeof options.prefillOnly !== 'boolean') {
		errors.push('admin.autoLogin.prefillOnly debe ser boolean');
	}
	if (options.password !== undefined && typeof options.password !== 'string') {
		errors.push('admin.autoLogin.password debe ser un string');
	} else if (
		options.prefillOnly !== true &&
		(typeof options.password !== 'string' || options.password === '')
	) {
		errors.push("admin.autoLogin.password es obligatorio cuando 'prefillOnly' no es true");
	}
}

export function validateConfig(config: FlexiCmsConfig): string[] {
	const errors: string[] = [];
	const collections = new Set(config.collections.map((c) => c.slug));
	const uploadCollections = new Set(config.collections.filter((c) => c.upload).map((c) => c.slug));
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

	validatePasswordHashing('passwordHashing', config.passwordHashing, errors);

	validateGlobalUploadConfig(config, errors);
	validateLivePreview(config, collections, globalSlugs, errors);

	// localization/spec R2.1: validación de la config raíz de localización.
	validateLocalization(config, errors);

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

	validateAdminAutoOptions(config, errors);

	const validateEndpoints = (scope: string, endpoints: Endpoint[] | undefined) => {
		for (const ep of endpoints ?? []) {
			if (typeof ep.path !== 'string' || !ep.path.startsWith('/')) {
				errors.push(`${scope}: endpoint '${ep.method} ${ep.path}' — 'path' debe empezar con '/'`);
			}
			if (typeof ep.handler !== 'function') {
				errors.push(`${scope}: endpoint '${ep.method} ${ep.path}' — falta 'handler'`);
			}
		}
	};
	validateEndpoints('config', config.endpoints);
	for (const collection of config.collections) {
		validateEndpoints(`collection '${collection.slug}'`, collection.endpoints);
	}
	for (const slug of globalSlugs) {
		const global = config.globals?.find((g) => g.slug === slug);
		if (global) validateEndpoints(`global '${slug}'`, global.endpoints);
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
		validateCollectionLabels(collection.slug, collection.labels, errors);
		if (collection.orderable !== undefined && typeof collection.orderable !== 'boolean') {
			errors.push(`collection '${collection.slug}'.orderable debe ser boolean`);
		}
		validateLockDocuments(`collection '${collection.slug}'`, collection.lockDocuments, errors);
		if (collection.defaultSort !== undefined) {
			if (typeof collection.defaultSort !== 'string' || collection.defaultSort.trim() === '') {
				errors.push(`collection '${collection.slug}'.defaultSort debe ser un string no vacío`);
			} else {
				const columns = new Set(['id', 'createdAt', 'updatedAt', ...flattenContainerFields(collection.fields)
					.filter((field) => !['join', 'ui'].includes(field.type)).map((field) => field.name)]);
				for (const key of collection.defaultSort.split(',')) {
					const name = key.replace(/^-/, '').trim();
					if (!name || !columns.has(name)) errors.push(`collection '${collection.slug}'.defaultSort contiene un campo inválido: '${name}'`);
				}
			}
		}
		if (collection.orderable && flattenContainerFields(collection.fields).some((field) => field.name === '_order')) {
			errors.push(`collection '${collection.slug}': '_order' está reservado para el orden manual`);
		}
		validateCollectionUploadConfig(collection, errors);
		validateFields(collection.slug, collection.fields, collections, errors, {
			scope: 'collection',
			trash: collection.trash === true,
			// La tabla interna de jobs persiste `deletedAt` como campo propio
			// (no es soft delete de contenido).
			internal: collection.slug === JOBS_TABLE,
		});
		validateIndexes(`collection '${collection.slug}'`, collection, errors);
		if (!config.localization) {
			// localization/spec R1.3/R5: `localized` sin config raíz no cambia el
			// shape de datos en silencio; se rechaza en la validación.
			walkFieldTree(collection.fields, (field) => {
				if ((field as { localized?: unknown }).localized === true) {
					errors.push(`collection '${collection.slug}': 'localized' en '${(field as { name?: string }).name ?? field.type}' requiere 'localization' en la config raíz`);
				}
			});
		}
		validateUploadTargets(collection.slug, collection.fields, uploadCollections, errors);
		validateJoinTargets(collection, config, errors);
		walkFieldTree(collection.fields, (field) => {
			if (field.type === 'join' && field.orderable === true && !collection.fields.includes(field)) {
				errors.push(`${collection.slug}.${field.name}: Join orderable solo está soportado en el nivel raíz de una Collection`);
			}
		});
		validateAdmin(collection, errors);
		validateAuth(collection, errors);
		validateAccess(collection.slug, collection.access, COLLECTION_ACCESS_OPS, errors);
		validateVersions(`collection '${collection.slug}'`, collection.versions, 'collection', errors);
		const collectionDeclaresStatus = collection.fields.some((field) => 'name' in field && field.name === '_status');
		const collectionHasStatus = flattenContainerFields(collection.fields).some((field) => field.name === '_status');
		if (collectionHasStatus && !collectionDeclaresStatus) {
			errors.push(`collection '${collection.slug}': '_status' debe declararse como campo top-level, no dentro de un layout`);
		}
		if (collectionDeclaresStatus &&
			!(collection.versions !== undefined && collection.versions !== true && collection.versions.drafts !== undefined && collection.versions.drafts !== false)) {
			errors.push(`collection '${collection.slug}': '_status' solo está disponible con versions.drafts`);
		}
	}
	for (const global of config.globals ?? []) {
		validateLockDocuments(`global '${global.slug}'`, global.lockDocuments, errors);
		validateAdminNavigation(`global '${global.slug}'`, global.admin, errors);
		validateFields(global.slug, global.fields, collections, errors);
		validateIndexes(`global '${global.slug}'`, global, errors);
		if (!config.localization) {
			walkFieldTree(global.fields, (field) => {
				if ((field as { localized?: unknown }).localized === true) {
					errors.push(`global '${global.slug}': 'localized' en '${(field as { name?: string }).name ?? field.type}' requiere 'localization' en la config raíz`);
				}
			});
		}
		if (flattenContainerFields(global.fields).some((field) => field.type === 'join' && field.orderable === true)) {
			errors.push(`global '${global.slug}': Join orderable no está soportado en Globals`);
		}
		validateUploadTargets(global.slug, global.fields, uploadCollections, errors);
		validateAccess(global.slug, global.access, GLOBAL_ACCESS_OPS, errors);
		validateVersions(`global '${global.slug}'`, global.versions, 'global', errors);
		const globalDeclaresStatus = global.fields.some((field) => 'name' in field && field.name === '_status');
		const globalHasStatus = flattenContainerFields(global.fields).some((field) => field.name === '_status');
		if (globalHasStatus && !globalDeclaresStatus) {
			errors.push(`global '${global.slug}': '_status' debe declararse como campo top-level, no dentro de un layout`);
		}
		if (globalDeclaresStatus &&
			!(global.versions !== undefined && global.versions !== true && global.versions.drafts !== undefined && global.versions.drafts !== false)) {
			errors.push(`global '${global.slug}': '_status' solo está disponible con versions.drafts`);
		}
	}

	validateGlobalBlocks(config, errors);

	validateJobsConfig(config, errors);

	validateTypeScriptConfig(config, errors);

	return errors;
}

/** typescript/generating-types R2: validación del bloque `typescript`. */
function validateTypeScriptConfig(config: FlexiCmsConfig, errors: string[]): void {
	const ts = config.typescript as unknown;
	if (ts === undefined) return;
	if (typeof ts !== 'object' || ts === null || Array.isArray(ts)) {
		errors.push('typescript debe ser un objeto');
		return;
	}
	const options = ts as Record<string, unknown>;
	if (options.declare !== undefined && typeof options.declare !== 'boolean') {
		errors.push('typescript.declare debe ser boolean');
	}
	if (options.outputFile !== undefined && (typeof options.outputFile !== 'string' || options.outputFile.trim() === '')) {
		errors.push('typescript.outputFile debe ser una ruta no vacía');
	}
	if (options.schema !== undefined) {
		if (!Array.isArray(options.schema)) {
			errors.push('typescript.schema debe ser un array de funciones');
		} else {
			options.schema.forEach((mutator, index) => {
				if (typeof mutator !== 'function') {
					errors.push(`typescript.schema[${index}] debe ser una función`);
				}
			});
		}
	}
}

function isConfiguredLabel(value: unknown): boolean {
	if (typeof value === 'string') return value.trim() !== '';
	if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
	const entries = Object.entries(value as Record<string, unknown>);
	return entries.length > 0 && entries.every(([language, text]) => language.trim() !== '' && typeof text === 'string' && text.trim() !== '');
}

function validateCollectionLabels(owner: string, labels: unknown, errors: string[]): void {
	if (labels === undefined) return;
	if (typeof labels !== 'object' || labels === null || Array.isArray(labels)) {
		errors.push(`collection '${owner}'.labels debe ser un objeto con singular/plural`);
		return;
	}
	const labelRecord = labels as Record<string, unknown>;
	for (const key of ['singular', 'plural'] as const) {
		if (labelRecord[key] !== undefined && !isConfiguredLabel(labelRecord[key])) {
			errors.push(`collection '${owner}'.labels.${key} debe ser un string no vacío o un mapa de idioma a string`);
		}
	}
}

const COLLECTION_ACCESS_OPS = ['create', 'read', 'readVersions', 'update', 'delete', 'admin', 'unlock'];
const GLOBAL_ACCESS_OPS = ['read', 'readVersions', 'update'];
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
	'richText',
	'group',
	'row',
	'collapsible',
	'tabs',
	'join',
	'point',
	'ui',
];

/**
 * Nombres internos que **no** admiten override en `fields` (default-fields R4.3):
 * `salt`/`hash` (parity Payload) y las claves de storage de uploads, que nunca
 * son editables por `data`. El resto de campos generados (`email`, `username`,
 * `apiKey`, `_verified`, `filename`, …) sí admiten override por merge (R4.2).
 */
const RESERVED_FIELD_NAMES = ['salt', 'hash', 'file', 'storageKey', 'storageAdapter'] as const;

/** Tipos que aceptan `options` (`{ label, value }[]`). */
const OPTIONS_FIELD_TYPES = ['radio', 'select'];
/** Tipos que aceptan multi-valor `hasMany` (R1.4). */
const HAS_MANY_FIELD_TYPES = ['relationship', 'upload', 'select', 'number'];

function validateVersions(
	owner: string,
	versions: unknown,
	scope: 'collection' | 'global',
	errors: string[],
): void {
	if (versions === undefined) return;
	if (versions !== true && (typeof versions !== 'object' || versions === null || Array.isArray(versions))) {
		errors.push(`${owner}.versions debe ser true o un objeto de opciones`);
		return;
	}
	if (versions === true) return;

	const options = versions as Record<string, unknown>;
	const limitName = scope === 'collection' ? 'maxPerDoc' : 'max';
	const unsupportedLimitName = scope === 'collection' ? 'max' : 'maxPerDoc';
	if (options[unsupportedLimitName] !== undefined) {
		errors.push(`${owner}.versions.${unsupportedLimitName} no es válido para ${scope === 'collection' ? 'colecciones' : 'globals'}`);
	}
	const limit = options[limitName];
	if (limit !== undefined && (!Number.isSafeInteger(limit) || (limit as number) < 0)) {
		errors.push(`${owner}.versions.${limitName} debe ser un entero >= 0`);
	}
	if (options.drafts === undefined) return;
	if (options.drafts !== true && (typeof options.drafts !== 'object' || options.drafts === null || Array.isArray(options.drafts))) {
		errors.push(`${owner}.versions.drafts debe ser true o un objeto de opciones`);
		return;
	}
	if (options.drafts === true) return;

	const drafts = options.drafts as Record<string, unknown>;
	for (const key of ['validate'] as const) {
		if (drafts[key] !== undefined && typeof drafts[key] !== 'boolean') {
			errors.push(`${owner}.versions.drafts.${key} debe ser boolean`);
		}
	}
	if (drafts.schedulePublish !== undefined &&
		typeof drafts.schedulePublish !== 'boolean' &&
		(typeof drafts.schedulePublish !== 'object' || drafts.schedulePublish === null || Array.isArray(drafts.schedulePublish))) {
		errors.push(`${owner}.versions.drafts.schedulePublish debe ser boolean o un objeto`);
	}
	if (drafts.autosave === undefined) return;
	if (drafts.autosave !== true &&
		(typeof drafts.autosave !== 'object' || drafts.autosave === null || Array.isArray(drafts.autosave))) {
		errors.push(`${owner}.versions.drafts.autosave debe ser true o un objeto de opciones`);
		return;
	}
	if (drafts.autosave === true) return;

	const autosave = drafts.autosave as Record<string, unknown>;
	if (autosave.interval !== undefined &&
		(!Number.isSafeInteger(autosave.interval) || (autosave.interval as number) <= 0)) {
		errors.push(`${owner}.versions.drafts.autosave.interval debe ser un entero > 0`);
	}
	if (autosave.showSaveDraftButton !== undefined && typeof autosave.showSaveDraftButton !== 'boolean') {
		errors.push(`${owner}.versions.drafts.autosave.showSaveDraftButton debe ser boolean`);
	}
}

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

/**
 * Validación de `config.localization` (localization/spec R2.1): `locales` no
 * vacío, `defaultLocale` existente, códigos únicos y `fallbackLocale` de cada
 * locale referenciando códigos existentes. El error identifica la opción y el
 * locale problemático.
 */
function validateLocalization(config: FlexiCmsConfig, errors: string[]): void {
	const localization = config.localization as unknown;
	if (localization === undefined) return;
	if (typeof localization !== 'object' || localization === null || Array.isArray(localization)) {
		errors.push(`localization debe ser un objeto de opciones`);
		return;
	}
	const options = localization as Record<string, unknown>;
	const rawLocales = options.locales;
	if (!Array.isArray(rawLocales) || rawLocales.length === 0) {
		errors.push(`localization.locales debe ser un array no vacío de códigos u objetos locale`);
		return;
	}
	const codes: string[] = [];
	const entries: Record<string, unknown>[] = [];
	rawLocales.forEach((entry, index) => {
		if (typeof entry === 'string') {
			if (entry.trim() === '') {
				errors.push(`localization.locales[${index}]: el código de locale no puede estar vacío`);
				return;
			}
			codes.push(entry);
			entries.push({ code: entry });
			return;
		}
		if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
			errors.push(`localization.locales[${index}]: debe ser un string de código o un objeto locale`);
			return;
		}
		const locale = entry as Record<string, unknown>;
		if (typeof locale.code !== 'string' || locale.code.trim() === '') {
			errors.push(`localization.locales[${index}]: 'code' es obligatorio y debe ser un string no vacío`);
			return;
		}
		if (locale.label !== undefined && !isConfiguredLabel(locale.label)) {
			errors.push(`localization.locales (${locale.code}): 'label' debe ser un string no vacío o un mapa de idioma a string`);
		}
		if (locale.rtl !== undefined && typeof locale.rtl !== 'boolean') {
			errors.push(`localization.locales (${locale.code}): 'rtl' debe ser boolean`);
		}
		codes.push(locale.code);
		entries.push(locale);
	});
	const seen = new Set<string>();
	for (const code of codes) {
		if (seen.has(code)) errors.push(`localization.locales: código de locale duplicado '${code}'`);
		seen.add(code);
	}
	if (typeof options.defaultLocale !== 'string' || !seen.has(options.defaultLocale)) {
		errors.push(`localization.defaultLocale debe coincidir con uno de los códigos de locales ('${String(options.defaultLocale)}' no existe)`);
	}
	if (options.fallback !== undefined && typeof options.fallback !== 'boolean') {
		errors.push(`localization.fallback debe ser boolean`);
	}
	if (options.filterAvailableLocales !== undefined && typeof options.filterAvailableLocales !== 'function') {
		errors.push(`localization.filterAvailableLocales debe ser una función`);
	}
	for (const locale of entries) {
		const fallback = locale.fallbackLocale;
		if (fallback === undefined) continue;
		const targets = Array.isArray(fallback) ? fallback : [fallback];
		if (!Array.isArray(fallback) && typeof fallback !== 'string') {
			errors.push(`localization.locales (${String(locale.code)}): 'fallbackLocale' debe ser un código o un array de códigos`);
			continue;
		}
		for (const target of targets) {
			if (typeof target !== 'string' || !seen.has(target)) {
				errors.push(`localization.locales (${String(locale.code)}): 'fallbackLocale' referencia el código inexistente '${String(target)}'`);
			}
		}
	}
}

function validateGlobalUploadConfig(config: FlexiCmsConfig, errors: string[]): void {
	const upload = config.upload;
	if (!upload) return;
	const validateLimit = (name: string, value: number | undefined) => {
		if (value !== undefined && (!Number.isSafeInteger(value) || value <= 0)) {
			errors.push(`upload.${name} debe ser un entero finito > 0`);
		}
	};
	validateLimit('requestSizeLimit', upload.requestSizeLimit);
	validateLimit('limits.fileSize', upload.limits?.fileSize);
	validateLimit('limits.files', upload.limits?.files);
	validateLimit('limits.fields', upload.limits?.fields);
	validateLimit('limits.fieldSize', upload.limits?.fieldSize);
}

function validateCollectionUploadConfig(collection: Collection, errors: string[]): void {
	if (collection.upload === undefined) return;
	const upload = collection.upload === true ? {} : collection.upload;
	const reserved = new Set(['filename', 'mimeType', 'filesize', 'width', 'height', 'sizes', 'storageKey', 'storageAdapter', 'prefix']);
	for (const field of flattenContainerFields(collection.fields)) {
		if (reserved.has(field.name)) errors.push(`collection '${collection.slug}': '${field.name}' está reservado por uploads`);
	}
	for (const [name, value] of Object.entries({
		filesRequiredOnCreate: upload.filesRequiredOnCreate,
		useCompositePrefixes: upload.useCompositePrefixes,
		displayPreview: upload.displayPreview,
		bulkUpload: upload.bulkUpload,
		hideFileInputOnCreate: upload.hideFileInputOnCreate,
		hideRemoveFile: upload.hideRemoveFile,
		disableAccessControl: upload.disableAccessControl,
		crop: upload.crop,
	})) {
		if (value !== undefined && typeof value !== 'boolean') errors.push(`collection '${collection.slug}'.upload.${name} debe ser boolean`);
	}
	if (upload.pasteURL !== undefined && typeof upload.pasteURL !== 'boolean') {
		if (!upload.pasteURL || typeof upload.pasteURL !== 'object' || Array.isArray(upload.pasteURL)) {
			errors.push(`collection '${collection.slug}'.upload.pasteURL debe ser boolean o un objeto con allowList`);
		} else {
			const allowList = (upload.pasteURL as { allowList?: unknown }).allowList;
			if (allowList !== undefined && !Array.isArray(allowList)) {
				errors.push(`collection '${collection.slug}'.upload.pasteURL.allowList debe ser un array`);
			} else if (Array.isArray(allowList)) {
				for (const [index, item] of allowList.entries()) {
					const entry = item as Record<string, unknown> | null;
					if (!entry || typeof entry !== 'object' || typeof entry.hostname !== 'string' || entry.hostname.trim() === '') {
						errors.push(`collection '${collection.slug}'.upload.pasteURL.allowList[${index}] requiere hostname`);
						continue;
					}
					if (entry.protocol !== undefined && entry.protocol !== 'http' && entry.protocol !== 'https') {
						errors.push(`collection '${collection.slug}'.upload.pasteURL.allowList[${index}].protocol debe ser http o https`);
					}
					for (const key of ['pathname', 'port', 'search'] as const) {
						if (entry[key] !== undefined && typeof entry[key] !== 'string') {
							errors.push(`collection '${collection.slug}'.upload.pasteURL.allowList[${index}].${key} debe ser string`);
						}
					}
				}
			}
		}
	}
	if (upload.staticDir !== undefined && (typeof upload.staticDir !== 'string' || upload.staticDir.trim() === '' || upload.staticDir.includes('\0'))) {
		errors.push(`collection '${collection.slug}'.upload.staticDir debe ser una ruta no vacía`);
	}
	if (upload.prefix !== undefined && (typeof upload.prefix !== 'string' || upload.prefix.startsWith('/') || upload.prefix.includes('\\') || upload.prefix.split('/').some((part) => part === '.' || part === '..'))) {
		errors.push(`collection '${collection.slug}'.upload.prefix debe ser una ruta lógica relativa y segura`);
	}
	for (const mime of upload.mimeTypes ?? []) {
		if (typeof mime !== 'string' || !/^[a-z0-9!#$&^_.+-]+\/(?:[a-z0-9!#$&^_.+-]+|\*)$/i.test(mime)) {
			errors.push(`collection '${collection.slug}'.upload.mimeTypes contiene un MIME inválido: '${String(mime)}'`);
		}
	}
	const imageSizeFits = new Set(['cover', 'contain', 'fill', 'inside', 'outside']);
	for (const [name, size] of Object.entries(upload.imageSizes ?? {})) {
		if (!name.trim() || !Number.isSafeInteger(size.width) || size.width <= 0 || !Number.isSafeInteger(size.height) || size.height <= 0) {
			errors.push(`collection '${collection.slug}'.upload.imageSizes.'${name}' requiere width/height enteros > 0`);
		}
		if (size.fit !== undefined && !imageSizeFits.has(size.fit)) {
			errors.push(`collection '${collection.slug}'.upload.imageSizes.'${name}'.fit debe ser uno de: ${[...imageSizeFits].join(', ')}`);
		}
	}
	if (upload.adapter !== undefined) {
		const adapter = upload.adapter as unknown as Record<string, unknown>;
		if (typeof adapter.name !== 'string' || typeof adapter.put !== 'function' || typeof adapter.get !== 'function' || typeof adapter.delete !== 'function') {
			errors.push(`collection '${collection.slug}'.upload.adapter debe exponer name, put, get y delete`);
		}
	}
}

function validatePasswordHashing(scope: string, value: unknown, errors: string[]): void {
	if (value === undefined) return;
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		errors.push(`${scope} debe ser un objeto`);
		return;
	}
	const cfg = value as Record<string, unknown>;
	if (
		cfg.algorithm !== undefined &&
		cfg.algorithm !== 'bcrypt' &&
		cfg.algorithm !== 'argon2id' &&
		cfg.algorithm !== 'scrypt'
	) {
		errors.push(`${scope}.algorithm debe ser uno de: bcrypt, argon2id, scrypt`);
	}

	if (cfg.bcrypt !== undefined) {
		const section = cfg.bcrypt;
		if (typeof section !== 'object' || section === null || Array.isArray(section)) {
			errors.push(`${scope}.bcrypt debe ser un objeto`);
		} else {
			const cost = (section as Record<string, unknown>).cost;
			if (cost !== undefined && (!Number.isInteger(cost) || (cost as number) < 4 || (cost as number) > 31)) {
				errors.push(`${scope}.bcrypt.cost debe ser un entero entre 4 y 31`);
			}
		}
	}

	if (cfg.argon2id !== undefined) {
		const section = cfg.argon2id;
		if (typeof section !== 'object' || section === null || Array.isArray(section)) {
			errors.push(`${scope}.argon2id debe ser un objeto`);
		} else {
			const { memoryCost, timeCost, parallelism } = section as Record<string, unknown>;
			if (memoryCost !== undefined && (!Number.isInteger(memoryCost) || (memoryCost as number) < 1024 || (memoryCost as number) > 4_194_304)) {
				errors.push(`${scope}.argon2id.memoryCost debe ser un entero entre 1024 y 4194304 (KiB)`);
			}
			if (timeCost !== undefined && (!Number.isInteger(timeCost) || (timeCost as number) < 1 || (timeCost as number) > 1000)) {
				errors.push(`${scope}.argon2id.timeCost debe ser un entero entre 1 y 1000`);
			}
			if (parallelism !== undefined && (!Number.isInteger(parallelism) || (parallelism as number) < 1 || (parallelism as number) > 64)) {
				errors.push(`${scope}.argon2id.parallelism debe ser un entero entre 1 y 64`);
			}
		}
	}

	if (cfg.scrypt !== undefined) {
		const section = cfg.scrypt;
		if (typeof section !== 'object' || section === null || Array.isArray(section)) {
			errors.push(`${scope}.scrypt debe ser un objeto`);
		} else {
			const { cost, blockSize, parallelism, maxmem } = section as Record<string, unknown>;
			if (
				cost !== undefined &&
				(!Number.isInteger(cost) ||
					(cost as number) < 1024 ||
					(cost as number) > 1_048_576 ||
					((cost as number) & ((cost as number) - 1)) !== 0)
			) {
				errors.push(`${scope}.scrypt.cost debe ser una potencia de 2 entre 1024 y 1048576 (N)`);
			}
			if (blockSize !== undefined && (!Number.isInteger(blockSize) || (blockSize as number) < 1 || (blockSize as number) > 64)) {
				errors.push(`${scope}.scrypt.blockSize debe ser un entero entre 1 y 64 (r)`);
			}
			if (parallelism !== undefined && (!Number.isInteger(parallelism) || (parallelism as number) < 1 || (parallelism as number) > 64)) {
				errors.push(`${scope}.scrypt.parallelism debe ser un entero entre 1 y 64 (p)`);
			}
			if (maxmem !== undefined && (!Number.isInteger(maxmem) || (maxmem as number) < 1024)) {
				errors.push(`${scope}.scrypt.maxmem debe ser un entero >= 1024 (bytes)`);
			} else if (maxmem !== undefined) {
				const effectiveCost = typeof cost === 'number' ? cost : 32768;
				const effectiveBlockSize = typeof blockSize === 'number' ? blockSize : 8;
				const required = 128 * effectiveCost * effectiveBlockSize;
				if ((maxmem as number) < required) {
					errors.push(`${scope}.scrypt.maxmem debe ser >= 128 * cost * blockSize (${required} bytes)`);
				}
			}
		}
	}
}

function validateAuth(collection: Collection, errors: string[]): void {
	if (!collection.auth) return;

	const auth = normalizeAuth(collection.auth);
	const rawAuth =
		typeof collection.auth === 'object' && collection.auth !== null
			? (collection.auth as Record<string, unknown>)
			: {};
	const rawRefreshTokens = rawAuth.refreshTokens;
	const scope = `${collection.slug}.auth.refreshTokens`;
	let refreshTokensActive = false;
	if (rawRefreshTokens !== undefined && typeof rawRefreshTokens !== 'boolean') {
		const plainObject =
			typeof rawRefreshTokens === 'object' &&
			rawRefreshTokens !== null &&
			!Array.isArray(rawRefreshTokens) &&
			(Object.getPrototypeOf(rawRefreshTokens) === Object.prototype ||
				Object.getPrototypeOf(rawRefreshTokens) === null);
		if (!plainObject) {
			errors.push(`${scope} debe ser boolean o un objeto { expiration? }`);
		} else {
			refreshTokensActive = true;
			const expiration = (rawRefreshTokens as Record<string, unknown>).expiration;
			if (
				expiration !== undefined &&
				(typeof expiration !== 'number' ||
					!Number.isFinite(expiration) ||
					!Number.isInteger(expiration) ||
					expiration <= 0)
			) {
				errors.push(`${scope}.expiration debe ser un entero > 0 (segundos)`);
			}
		}
	} else if (rawRefreshTokens === true) {
		refreshTokensActive = true;
	}
	if (refreshTokensActive && rawAuth.useSessions === false) {
		errors.push(`${scope} requires useSessions`);
	}
	validatePasswordHashing(`${collection.slug}.auth.passwordHashing`, auth.passwordHashing, errors);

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
		const emailField = flattenContainerFields(collection.fields).find((f) => f.name === 'email');
		if (emailField && emailField.type !== 'text' && emailField.type !== 'email') {
			errors.push(`${collection.slug}.auth.verify: el campo 'email' debe ser de tipo 'text' o 'email'`);
		}
	}

	if (auth.loginWithUsername.enabled) {
		// El campo `username` se inyecta automáticamente (B4); la validación existe
		// por si la colección redefine `username` de forma incompatible.
		const usernameField = flattenContainerFields(collection.fields).find((f) => f.name === 'username');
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

function validateAdminNavigation(owner: string, admin: unknown, errors: string[]): void {
	if (admin === undefined) return;
	if (typeof admin !== 'object' || admin === null || Array.isArray(admin)) {
		errors.push(`${owner}.admin debe ser un objeto`);
		return;
	}
	const options = admin as Record<string, unknown>;
	const group = options.group;
	if (group !== undefined && group !== false) {
		if (typeof group === 'string') {
			if (group.trim() === '') errors.push(`${owner}.admin.group debe ser un string no vacío, un mapa de idioma a string o false`);
		} else if (typeof group === 'object' && group !== null && !Array.isArray(group)) {
			const entries = Object.entries(group);
			if (entries.length === 0 || entries.some(([language, label]) => language.trim() === '' || typeof label !== 'string' || label.trim() === '')) {
				errors.push(`${owner}.admin.group debe ser un mapa no vacío de idioma a string no vacío`);
			}
		} else {
			errors.push(`${owner}.admin.group debe ser un string no vacío, un mapa de idioma a string o false`);
		}
	}
	if (options.hidden !== undefined && typeof options.hidden !== 'boolean' && typeof options.hidden !== 'function') {
		errors.push(`${owner}.admin.hidden debe ser boolean o una función`);
	}
	if (options.preview !== undefined && typeof options.preview !== 'function') {
		errors.push(`${owner}.admin.preview debe ser una función`);
	}
	if (options.livePreview !== undefined) {
		validateLivePreviewEntity(`${owner}.admin.livePreview`, options.livePreview, errors);
	}
}

function validateAdmin(
	collection: Collection,
	errors: string[],
): void {
	const admin = collection.admin;
	validateAdminNavigation(`collection '${collection.slug}'`, admin, errors);
	if (!admin) return;
	validateCollectionListAdmin(collection.slug, admin, errors);

	const fields = flattenContainerFields(resolveAuthFields(collection));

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
	if (admin.tree !== undefined) {
		const tree = admin.tree as unknown;
		const owner = `collection '${collection.slug}'.admin.tree`;
		if (!tree || typeof tree !== 'object' || Array.isArray(tree)) {
			errors.push(`${owner} debe ser un objeto`);
		} else {
			const { parentField, field, sortField } = tree as Record<string, unknown>;
			if (typeof parentField !== 'string' || parentField.trim() === '') {
				errors.push(`${owner}.parentField debe ser un string no vacío`);
			} else {
				const parent = fields.find((f) => f.name === parentField);
				const relationTo = parent && (parent as { relationTo?: unknown }).relationTo;
				const targets = Array.isArray(relationTo) ? relationTo : [relationTo];
				if (!parent || !['relationship', 'upload'].includes(parent.type) || (parent as { hasMany?: boolean }).hasMany === true) {
					errors.push(`${owner}.parentField debe ser un relationship/upload singular`);
				} else if (!targets.includes(collection.slug)) {
					errors.push(`${owner}.parentField debe apuntar a la propia colección ('${collection.slug}')`);
				}
			}
			if (field !== undefined && (typeof field !== 'string' || (field !== 'id' && !fields.some((f) => f.name === field)))) {
				errors.push(`${owner}.field: campo '${String(field)}' no existe`);
			}
			const effectiveSort = typeof collection.defaultSort === 'string'
				? collection.defaultSort.split(',')[0]?.replace(/^-/, '').trim()
				: undefined;
			if (typeof sortField !== 'string' || sortField.trim() === '') {
				errors.push(`${owner}.sortField debe ser un string no vacío`);
			} else if (!effectiveSort || effectiveSort !== sortField) {
				errors.push(`${owner}.sortField '${sortField}' debe coincidir con el campo principal de '${collection.slug}'.defaultSort (${effectiveSort ?? 'no declarado'})`);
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

function validateCollectionListAdmin(
	slug: string,
	admin: unknown,
	errors: string[],
): void {
	if (typeof admin !== 'object' || admin === null || Array.isArray(admin)) return;
	const options = admin as Record<string, unknown>;
	const owner = `collection '${slug}'`;
	if (options.description !== undefined && !isConfiguredLabel(options.description)) {
		errors.push(`${owner}.admin.description debe ser un string no vacío o un mapa de idioma a string no vacío`);
	}
	if (options.pagination === undefined) return;
	if (typeof options.pagination !== 'object' || options.pagination === null || Array.isArray(options.pagination)) {
		errors.push(`${owner}.admin.pagination debe ser un objeto`);
		return;
	}
	const pagination = options.pagination as Record<string, unknown>;
	const defaultLimit = pagination.defaultLimit;
	const limits = pagination.limits;
	if (defaultLimit !== undefined && (!Number.isSafeInteger(defaultLimit) || (defaultLimit as number) <= 0)) {
		errors.push(`${owner}.admin.pagination.defaultLimit debe ser un entero positivo`);
	}
	if (limits !== undefined) {
		if (!Array.isArray(limits) || limits.length === 0) {
			errors.push(`${owner}.admin.pagination.limits debe ser una lista no vacía de enteros positivos sin duplicados`);
		} else {
			const validLimits = limits.every((limit) => Number.isSafeInteger(limit) && (limit as number) > 0);
			if (!validLimits || new Set(limits).size !== limits.length) {
				errors.push(`${owner}.admin.pagination.limits debe ser una lista no vacía de enteros positivos sin duplicados`);
			} else if (defaultLimit !== undefined && !limits.includes(defaultLimit)) {
				errors.push(`${owner}.admin.pagination.defaultLimit debe pertenecer a admin.pagination.limits`);
			}
		}
	}
}

type FieldScope = { scope?: 'collection' | 'global' | 'schema'; trash?: boolean; internal?: boolean };

function validateFields(
	owner: string,
	fields: CollectionField[],
	relationTargets: Set<string>,
	errors: string[],
	options: FieldScope = {},
): void {
	for (const field of fields) {
		validateFieldConfig(owner, field, errors, fields, relationTargets);
	}
	validateTopLevelFieldNames(owner, fields, errors, options);
}

/**
 * Nombres de campo protegidos a nivel raíz del documento (default-fields R4.3/R5):
 * los internos de FlexiCMS que **no** admiten override y los overrides de los
 * campos generados, que solo se aceptan con el tipo correcto.
 *
 * Solo aplica a la raíz: los nombres reservados son claves del documento, no de
 * un `group`/`array`/`blocks` anidado (p.ej. `seo.file` es legítimo).
 */
function validateTopLevelFieldNames(
	owner: string,
	fields: CollectionField[],
	errors: string[],
	options: FieldScope,
): void {
	for (const field of flattenContainerFields(fields)) {
		if ((RESERVED_FIELD_NAMES as readonly string[]).includes(field.name)) {
			errors.push(`${owner}.${field.name}: '${field.name}' es un nombre de campo interno reservado`);
			continue;
		}
		if ((field.name === 'createdAt' || field.name === 'updatedAt') && field.type !== 'date') {
			errors.push(`${owner}.${field.name}: el override de '${field.name}' debe ser de tipo 'date'`);
		}
		if (field.name === 'id') {
			// default-fields R1.1/R4.2 (parity Payload): los IDs custom son text/number
			// y el campo debe ser required o generarse en un hook `beforeChange`.
			if (field.type !== 'text' && field.type !== 'number') {
				errors.push(`${owner}.id: el override de 'id' debe ser de tipo 'text' o 'number'`);
			} else if (!hasIDGenerator(field)) {
				errors.push(`${owner}.id: el ID custom debe ser 'required' o tener un hook 'beforeChange' que lo genere`);
			}
		}
		if (field.name === 'deletedAt') {
			if (options.scope !== 'collection' || (options.trash !== true && options.internal !== true)) {
				errors.push(`${owner}.deletedAt: 'deletedAt' solo se puede declarar en colecciones con 'trash: true'`);
			} else if (field.type !== 'date') {
				errors.push(`${owner}.deletedAt: el override de 'deletedAt' debe ser de tipo 'date'`);
			}
		}
	}
}

function validateUploadTargets(
	owner: string,
	fields: readonly CollectionField[],
	uploadCollections: Set<string>,
	errors: string[],
): void {
	walkFieldTree(fields, (field) => {
		if (field.type !== 'upload' || !field.relationTo) return;
		const targets = Array.isArray(field.relationTo) ? field.relationTo : [field.relationTo];
		for (const target of targets) {
			if (typeof target === 'string' && target.trim() !== '' && !uploadCollections.has(target)) {
				errors.push(`${owner}.${field.name}: upload 'relationTo' debe apuntar a una colección con 'upload' habilitado ('${target}')`);
			}
		}
	});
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
	const fieldName = (field as { name?: string }).name ?? `<${field.type}>`;
	const configuredLabel = (field as { label?: unknown }).label;
	const allowsFunctionLabel = field.type === 'collapsible';
	if (
		configuredLabel !== undefined &&
		!isConfiguredLabel(configuredLabel) &&
		!(allowsFunctionLabel && typeof configuredLabel === 'function')
	) {
		errors.push(`${owner}.${fieldName}: 'label' debe ser un string no vacío o un mapa de idioma a string`);
	}
	// localization/spec R5: `localized` solo en data fields con persistencia propia.
	const localized = (field as { localized?: unknown }).localized;
	if (localized !== undefined) {
		if (typeof localized !== 'boolean') {
			errors.push(`${owner}.${fieldName}: 'localized' debe ser boolean`);
		} else if (localized === true) {
			if (field.type === 'ui' || field.type === 'join' || field.type === 'tabs' || field.type === 'row' || field.type === 'collapsible') {
				errors.push(`${owner}.${fieldName}: 'localized' no está soportado en type '${field.type}' (no persiste datos propios)`);
			} else if (field.type === 'group' && !(field as { name?: string }).name) {
				errors.push(`${owner}.${fieldName}: 'localized' requiere un 'group' con 'name'`);
			}
		}
	}
	if (!IMPLEMENTED_FIELD_TYPES.includes(field.type)) {
		errors.push(
			`${owner}.${fieldName}: type '${field.type}' no está implementado todavía (ver specs/fields/common, Fase 8)`,
		);
	}
	const adminPosition = (field as { admin?: { position?: unknown } }).admin?.position;
	if (adminPosition !== undefined && adminPosition !== 'main' && adminPosition !== 'sidebar') {
		errors.push(`${owner}.${fieldName}: admin.position debe ser 'main' o 'sidebar'`);
	}
	if (field.type === 'ui') {
		const uiField = field as CollectionField & { required?: unknown; unique?: unknown; index?: unknown; defaultValue?: unknown; validate?: unknown };
		if (uiField.required === true || uiField.unique === true || uiField.index === true) {
			errors.push(`${owner}.${fieldName}: type 'ui' no soporta 'required', 'unique' ni 'index'`);
		}
		if (uiField.defaultValue !== undefined || uiField.validate !== undefined) {
			errors.push(`${owner}.${fieldName}: type 'ui' no soporta 'defaultValue' ni 'validate'`);
		}
		const link = (field as { admin?: { link?: unknown } }).admin?.link;
		if (link !== undefined) {
			if (!link || typeof link !== 'object' || Array.isArray(link)) {
				errors.push(`${owner}.${fieldName}: admin.link debe ser un objeto con valuePath y hrefPrefix`);
			} else {
				const candidate = link as { valuePath?: unknown; hrefPrefix?: unknown; label?: unknown };
				if (!isSafeFieldPath(candidate.valuePath) || !isSafeLinkPrefix(candidate.hrefPrefix)) {
					errors.push(`${owner}.${fieldName}: admin.link requiere un valuePath seguro y un hrefPrefix HTTPS válido terminado en '/'`);
				}
				if (candidate.label !== undefined && typeof candidate.label !== 'string') {
					errors.push(`${owner}.${fieldName}: admin.link.label debe ser un string`);
				}
			}
		}
	} else if ((field as { admin?: { link?: unknown } }).admin?.link !== undefined) {
		errors.push(`${owner}.${fieldName}: admin.link solo está soportado en type 'ui'`);
	}
	if (field.type === 'relationship') {
		const relationship = field as CollectionField & {
			relationTo?: unknown;
			hasMany?: unknown;
			filterOptions?: unknown;
			sortOptions?: unknown;
			admin?: { isSortable?: unknown };
		};
		const relationTo = relationship.relationTo;
		const validTarget = (target: unknown): target is string => typeof target === 'string' && target.trim() !== '';
		if (!validTarget(relationTo) && !(Array.isArray(relationTo) && relationTo.length > 0 && relationTo.every(validTarget))) {
			errors.push(`${owner}.${fieldName}: type 'relationship' requiere 'relationTo' (slug o array de slugs)`);
		}
		if (relationship.hasMany !== undefined && typeof relationship.hasMany !== 'boolean') {
			errors.push(`${owner}.${fieldName}: 'hasMany' debe ser boolean`);
		}
		if (relationship.filterOptions !== undefined && typeof relationship.filterOptions !== 'function' && !isPlainWhere(relationship.filterOptions)) {
			errors.push(`${owner}.${fieldName}: 'filterOptions' debe ser un objeto Where válido o una función`);
		}
		if (relationship.sortOptions !== undefined && typeof relationship.sortOptions !== 'function' &&
			(!Array.isArray(relationship.sortOptions) || relationship.sortOptions.some((sort) =>
				!sort || typeof sort !== 'object' || typeof sort.field !== 'string' ||
				(sort.direction !== 'asc' && sort.direction !== 'desc')))) {
			errors.push(`${owner}.${fieldName}: 'sortOptions' debe ser SortKey[] o una función`);
		}
		if (relationship.admin?.isSortable !== undefined && typeof relationship.admin.isSortable !== 'boolean') {
			errors.push(`${owner}.${fieldName}: 'admin.isSortable' debe ser boolean`);
		}
	}
	if (field.type === 'upload') {
		const uploadField = field as CollectionField & {
			relationTo?: unknown;
			hasMany?: unknown;
			minRows?: unknown;
			maxRows?: unknown;
			maxDepth?: unknown;
			filterOptions?: unknown;
			displayPreview?: unknown;
			admin?: { isSortable?: unknown };
		};
		const relationTo = uploadField.relationTo;
		if (
			!(typeof relationTo === 'string' && relationTo.trim() !== '') &&
			!(Array.isArray(relationTo) && relationTo.length > 0 && relationTo.every((slug) => typeof slug === 'string' && slug.trim() !== ''))
		) {
			errors.push(`${owner}.${field.name}: type 'upload' requiere 'relationTo' (slug string o array de slugs)`);
		}
		if (uploadField.hasMany !== undefined && typeof uploadField.hasMany !== 'boolean') {
			errors.push(`${owner}.${field.name}: 'hasMany' debe ser boolean`);
		}
		if (uploadField.hasMany === true && uploadField.unique === true) {
			errors.push(`${owner}.${field.name}: 'unique' no es compatible con 'hasMany: true' en fields de tipo upload`);
		}
		if (uploadField.hasMany !== true && (uploadField.minRows !== undefined || uploadField.maxRows !== undefined)) {
			errors.push(`${owner}.${field.name}: 'minRows'/'maxRows' solo son válidos con 'hasMany: true'`);
		}
		for (const [option, value] of [['minRows', uploadField.minRows], ['maxRows', uploadField.maxRows]] as const) {
			if (value !== undefined && (!Number.isInteger(value) || (value as number) < 0)) {
				errors.push(`${owner}.${field.name}: '${option}' debe ser un entero >= 0`);
			}
		}
		if (
			uploadField.minRows !== undefined &&
			uploadField.maxRows !== undefined &&
			Number.isInteger(uploadField.minRows) &&
			Number.isInteger(uploadField.maxRows) &&
			(uploadField.minRows as number) > (uploadField.maxRows as number)
		) {
			errors.push(`${owner}.${field.name}: 'minRows' no puede ser mayor que 'maxRows'`);
		}
		if (uploadField.filterOptions !== undefined && typeof uploadField.filterOptions !== 'function' && !isPlainWhere(uploadField.filterOptions)) {
			errors.push(`${owner}.${field.name}: 'filterOptions' debe ser un objeto Where válido o una función`);
		}
		if (uploadField.displayPreview !== undefined && typeof uploadField.displayPreview !== 'boolean') {
			errors.push(`${owner}.${field.name}: 'displayPreview' debe ser boolean`);
		}
		if (uploadField.admin?.isSortable !== undefined && typeof uploadField.admin.isSortable !== 'boolean') {
			errors.push(`${owner}.${field.name}: 'admin.isSortable' debe ser boolean`);
		}
	}
	if ((field as { relationTo?: unknown }).relationTo !== undefined && field.type !== 'relationship' && field.type !== 'upload') {
		errors.push(
			`${owner}.${fieldName}: 'relationTo' solo es válido con type 'relationship'/'upload'`,
		);
	}
	if (field.maxDepth !== undefined && field.type !== 'relationship' && field.type !== 'upload' && field.type !== 'join') {
		errors.push(`${owner}.${fieldName}: 'maxDepth' solo es válido con type 'relationship'/'upload'/'join'`);
	}
	if (field.type === 'array') {
		const arrayField = field as CollectionField & { fields?: CollectionField[]; minRows?: number; maxRows?: number };
		if (!Array.isArray(arrayField.fields) || arrayField.fields.length === 0) {
			errors.push(`${owner}.${field.name}: type 'array' requiere 'fields' (array no vacío)`);
		} else {
			if (flattenContainerFields(arrayField.fields).some((rowField) => rowField.name === 'id')) {
				errors.push(`${owner}.${field.name}: 'id' está reservado para las filas de un array`);
			}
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
				if (flattenContainerFields(blockFields).some((blockField) => blockField.name === 'id')) {
					errors.push(`${owner}.${field.name}.blocks.${block.slug}: 'id' está reservado para las filas de un bloque`);
				}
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
	if (field.type === 'richText') {
		// R6 (rich-text/spec): los bloques embebidos son opcionales, pero si se
		// declaran siguen las mismas reglas que el campo `blocks`.
		const rf = field as CollectionField & {
			blocks?: BlockConfig[];
			blockReferences?: string[];
		};
		const local = Array.isArray(rf.blocks) ? rf.blocks : [];
		const refs = Array.isArray(rf.blockReferences) ? rf.blockReferences : [];
		const hasLocal = local.length > 0;
		const hasRefs = refs.length > 0;
		if (hasLocal && hasRefs) {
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
				const blockFields = Array.isArray(block.fields) ? block.fields : [];
				if (flattenContainerFields(blockFields).some((blockField) => blockField.name === 'id')) {
					errors.push(`${owner}.${field.name}.${block.slug}: 'id' está reservado para las filas de un bloque`);
				}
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
		if (hasRefs && !refs.every((r) => typeof r === 'string' && r.trim() !== '')) {
			errors.push(`${owner}.${field.name}: 'blockReferences' debe contener strings no vacíos`);
		}
		errors.push(
			...validateRichTextEditorConfig(
				(rf as { editor?: unknown }).editor,
				`${owner}.${field.name}.editor`,
			),
		);
	}
	if (field.type !== 'richText' && (field as { editor?: unknown }).editor !== undefined) {
		errors.push(`${owner}.${fieldName}: 'editor' solo es válido con type 'richText'`);
	}
	if (field.type === 'group') {
		const groupField = field as CollectionField & { fields?: CollectionField[]; name?: string; label?: unknown };
		if (!Array.isArray(groupField.fields) || groupField.fields.length === 0) {
			errors.push(`${owner}.${groupField.name ?? 'group'}: type 'group' requiere 'fields' (array no vacío)`);
		} else {
			const childOwner = groupField.name ? `${owner}.${groupField.name}` : owner;
			for (const groupNested of groupField.fields) {
				validateFieldConfig(
					childOwner,
					groupNested,
					errors,
					groupField.fields,
					relationTargets,
					checkRelationExistence,
				);
			}
		}
	}
	if (field.type === 'row' || field.type === 'collapsible') {
		const containerField = field as CollectionField & { fields?: CollectionField[]; label?: unknown };
		if (!Array.isArray(containerField.fields) || containerField.fields.length === 0) {
			errors.push(`${owner}.${field.type}: type '${field.type}' requiere 'fields' (array no vacío)`);
		} else {
			for (const nested of containerField.fields) {
				validateFieldConfig(
					`${owner}.${field.type}`,
					nested,
					errors,
					containerField.fields,
					relationTargets,
					checkRelationExistence,
				);
			}
		}
		if (
			field.type === 'collapsible' &&
			!isConfiguredLabel(containerField.label) &&
			typeof containerField.label !== 'function'
		) {
			errors.push(`${owner}.collapsible: requiere 'label' (string no vacío, mapa de idioma a string o función)`);
		}
		return;
	}
	if (field.type === 'tabs') {
		const tabsField = field as CollectionField & { tabs?: { label?: string; name?: string; fields?: CollectionField[] }[] };
		const tabsArr = Array.isArray(tabsField.tabs) ? tabsField.tabs : [];
		if (tabsArr.length === 0) {
			errors.push(`${owner}.tabs: type 'tabs' requiere 'tabs' (array no vacío)`);
			return;
		}
		const seen = new Set<string>();
		tabsArr.forEach((tab, i) => {
			const tabOwner = `${owner}.tabs[${i}]`;
			if (tab === null || typeof tab !== 'object') {
				errors.push(`${tabOwner}: cada tab debe ser un objeto`);
				return;
			}
			const tabName = typeof tab.name === 'string' && tab.name.trim() !== '' ? tab.name : undefined;
			const hasLabel = tab.label !== undefined && isConfiguredLabel(tab.label);
			if (tab.label !== undefined && !isConfiguredLabel(tab.label)) {
				errors.push(`${tabOwner}: 'label' debe ser un string no vacío o un mapa de idioma a string`);
			}
			if (tabName === undefined && !hasLabel) {
				errors.push(`${tabOwner}: cada tab requiere 'name' o 'label'`);
			}
			const tabFields = Array.isArray(tab.fields) ? tab.fields : [];
			if (tabFields.length === 0) {
				errors.push(`${tabOwner}: tab requiere 'fields' (array no vacío)`);
			}
			if (tabName !== undefined) {
				if (seen.has(tabName)) errors.push(`${tabOwner}: tab 'name' duplicado '${tabName}'`);
				seen.add(tabName);
			}
			for (const tabField of tabFields) {
				validateFieldConfig(tabOwner, tabField, errors, tabFields, relationTargets, checkRelationExistence);
			}
		});
		return;
	}
	if (field.hasMany !== undefined && !HAS_MANY_FIELD_TYPES.includes(field.type)) {
		errors.push(
			`${owner}.${field.name}: 'hasMany' solo es válido con type '${HAS_MANY_FIELD_TYPES.join('/')}'`,
		);
	}
	if (field.type !== 'join' && 'orderable' in (field as unknown as Record<string, unknown>)) {
		errors.push(`${owner}.${fieldName}: 'orderable' solo es válido en Collections o campos Join`);
	}
	if (field.type === 'join') {
		const joinField = field as CollectionField & { collection?: unknown; on?: unknown; defaultLimit?: unknown; maxDepth?: unknown; where?: unknown; orderable?: unknown };
		if (joinField.orderable !== undefined && typeof joinField.orderable !== 'boolean') {
			errors.push(`${owner}.${fieldName}: 'orderable' debe ser boolean`);
		}
		if (typeof joinField.collection !== 'string' || joinField.collection.trim() === '') {
			errors.push(`${owner}.${field.name}: type 'join' requiere 'collection' (slug string no vacío)`);
		} else if (checkRelationExistence && !relationTargets.has(joinField.collection)) {
			errors.push(
				`${owner}.${field.name}: join 'collection' apunta a la colección inexistente '${joinField.collection}'`,
			);
		}
		if (typeof joinField.on !== 'string' || joinField.on.trim() === '') {
			errors.push(`${owner}.${field.name}: type 'join' requiere 'on' (path del relationship inverso)`);
		}
		for (const [opt, label] of [['defaultLimit', 'defaultLimit'], ['maxDepth', 'maxDepth']] as const) {
			const v = joinField[opt];
			if (v !== undefined && v !== null && (typeof v !== 'number' || !Number.isInteger(v) || v < 0)) {
				errors.push(`${owner}.${field.name}: '${label}' debe ser un entero >= 0`);
			}
		}
		if (joinField.where !== undefined && !isPlainWhere(joinField.where)) {
			errors.push(`${owner}.${field.name}: 'where' debe ser un objeto Where válido`);
		}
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
		const slugField = field as CollectionField & {
			useAsSlug?: unknown;
			slugify?: unknown;
			checkboxName?: unknown;
			lockName?: unknown;
			disableUnique?: unknown;
		};
		const source = (slugField.useAsSlug as string | undefined) ?? 'title';
		const target = flattenContainerFields(fields).find((f) => f.name === source);
		if (!target) {
			errors.push(
				`${owner}.${field.name}: type 'slug' requiere un campo '${source}' para autogenerar (usa 'useAsSlug')`,
			);
		} else if (!STRING_FIELD_TYPES.includes(target.type)) {
			errors.push(`${owner}.${field.name}.useAsSlug: '${source}' debe ser un campo de tipo string`);
		}
		if (slugField.slugify !== undefined && typeof slugField.slugify !== 'function') {
			errors.push(`${owner}.${field.name}.slugify debe ser una función`);
		}
		if (slugField.lockName !== undefined) {
			if (typeof slugField.lockName !== 'string' || !slugField.lockName.trim() || !/^[a-zA-Z0-9_]+$/.test(slugField.lockName)) {
				errors.push(`${owner}.${field.name}.lockName debe ser un string válido de identificador`);
			} else if (flattenContainerFields(fields).some((f) => f !== field && f.name === slugField.lockName)) {
				errors.push(`${owner}.${field.name}.lockName: '${slugField.lockName}' colisiona con un campo existente`);
			}
		}
		if (slugField.checkboxName !== undefined) {
			if (typeof slugField.checkboxName !== 'string' || !slugField.checkboxName.trim() || !/^[a-zA-Z0-9_]+$/.test(slugField.checkboxName)) {
				errors.push(`${owner}.${field.name}.checkboxName debe ser un string válido de identificador`);
			} else if (flattenContainerFields(fields).some((f) => f !== field && f.name === slugField.checkboxName)) {
				errors.push(`${owner}.${field.name}.checkboxName: '${slugField.checkboxName}' colisiona con un campo existente`);
			}
		}
		if (slugField.disableUnique !== undefined && typeof slugField.disableUnique !== 'boolean') {
			errors.push(`${owner}.${field.name}.disableUnique debe ser boolean`);
		}
	}
	if (checkRelationExistence && field.relationTo) {
		const targets = Array.isArray(field.relationTo) ? field.relationTo : [field.relationTo as string];
		for (const target of targets) {
			if (!relationTargets.has(target)) {
				errors.push(
					`${owner}.${field.name}: 'relationTo' apunta a la colección inexistente '${target}'`,
				);
			}
		}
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
		} else if (field.type === 'row' || field.type === 'collapsible') {
			const containerFields = (field as CollectionField & { fields?: CollectionField[] }).fields ?? [];
			walkFieldTree(containerFields, cb);
		} else if (field.type === 'tabs') {
			const tabs = (field as CollectionField & { tabs?: { fields?: CollectionField[] }[] }).tabs ?? [];
			for (const tab of tabs) walkFieldTree(tab.fields ?? [], cb);
		} else if (field.type === 'blocks') {
			const blocks = (field as CollectionField & { blocks?: BlockConfig[] }).blocks ?? [];
			for (const block of blocks) walkFieldTree(block.fields ?? [], cb);
		}
	}
}

const WHERE_OPERATORS = ['equals', 'not_equals', 'contains', 'not_contains', 'like', 'exists', 'in', 'not_in', 'greater_than', 'greater_than_equal', 'less_than', 'less_than_equal'];

/** Chequeo estructural de un `Where` (join R3.2): no valida contra el esquema de BD. */
export function isPlainWhere(value: unknown, depth = 0): boolean {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
	if (depth > 8) return false;
	for (const [key, operand] of Object.entries(value)) {
		if (key === 'and' || key === 'or') {
			if (!Array.isArray(operand) || operand.some((w) => !isPlainWhere(w, depth + 1))) return false;
			continue;
		}
		if (key === 'id' || key.startsWith('_')) continue;
		if (typeof operand !== 'object' || operand === null || Array.isArray(operand)) return false;
		for (const [op, val] of Object.entries(operand)) {
			if (!WHERE_OPERATORS.includes(op)) return false;
			if (Array.isArray(val) && val.length === 0) return false;
		}
	}
	return true;
}

/**
 * Busca un campo por path (soporta `on: 'group.subfield'`) dentro de los fields.
 *
 * Los segmentos numéricos (índices de `array`, filas de `blocks` o posiciones de
 * nodo en `richText`) se ignoran: no son nombres de campo. En un `richText` los
 * campos de sus bloques embebidos viven tras el marcador `block` (o `content`
 * en errores de validación), que se omite antes de resolver el campo del bloque.
 */
export function findFieldByPath(fields: readonly CollectionField[], path: string[]): CollectionField | undefined {
	const segments = path.filter((part) => part !== '' && !/^\d+$/.test(part));
	if (segments.length === 0) return undefined;
	const [head, ...rest] = segments;
	const field = flattenContainerFields(fields).find((f) => f.name === head);
	if (!field || rest.length === 0) return field;
	if (
		field.type === 'group' ||
		field.type === 'array' ||
		field.type === 'row' ||
		field.type === 'collapsible'
	) {
		return findFieldByPath((field as CollectionField & { fields?: CollectionField[] }).fields ?? [], rest);
	}
	if (field.type === 'blocks' || field.type === 'richText') {
		const blockPath = field.type === 'richText' && (rest[0] === 'block' || rest[0] === 'content')
			? rest.slice(1)
			: rest;
		const blockFields = resolveBlocks(field as CollectionField).flatMap((b) => b.fields);
		return findFieldByPath(blockFields, blockPath);
	}
	if (field.type === 'tabs') {
		const tabs = (field as CollectionField & { tabs?: { name?: string; fields?: CollectionField[] }[] }).tabs ?? [];
		const tab = tabs.find((t) => t.name === head);
		if (tab && rest.length > 0) {
			return findFieldByPath(tab.fields ?? [], rest);
		}
		return tab && rest.length === 0 ? (tab as unknown as CollectionField) : undefined;
	}
	return undefined;
}

/**
 * Validación cruzada de campos `join` (fields/join R3.1):
 * `collection` existe y `on` es un `relationship`/`upload` de esa colección
 * cuyo `relationTo` incluye la colección que contiene el join.
 */
function validateJoinTargets(collection: Collection, config: FlexiCmsConfig, errors: string[]): void {
	const currentSlug = collection.slug;
	walkFieldTree(collection.fields, (field) => {
		if (field.type !== 'join') return;
		const joinField = field as CollectionField & { collection?: unknown; on?: unknown; orderable?: unknown };
		const target = getCollection(config, String(joinField.collection ?? ''));
		if (!target) return;
		const onPath = String(joinField.on ?? '').split('.');
		const onField = findFieldByPath(target.fields, onPath);
		if (!onField) {
			errors.push(
				`${currentSlug}.${field.name}: join 'on' apunta al campo inexistente '${joinField.on}' en '${target.slug}'`,
			);
			return;
		}
		if (!['relationship', 'upload'].includes(onField.type)) {
			errors.push(
				`${currentSlug}.${field.name}: join 'on' '${joinField.on}' debe ser un campo 'relationship'/'upload' en '${target.slug}'`,
			);
			return;
		}
		if (joinField.orderable === true && pathCrossesRepeatedContainer(target.fields, String(joinField.on).split('.'))) {
			errors.push(`${currentSlug}.${field.name}: orderable no admite un 'on' dentro de array/blocks porque una clave no representa órdenes por fila`);
		}
		if (joinField.orderable === true && onField.hasMany === true) {
			errors.push(`${currentSlug}.${field.name}: orderable requiere que '${joinField.on}' sea singular (hasMany no puede ser true)`);
		}
		if (joinField.orderable === true && flattenContainerFields(target.fields).some((candidate) => candidate.name === getJoinOrderFieldName(currentSlug, field.name))) {
			errors.push(`${currentSlug}.${field.name}: la clave interna orderable colisiona con un campo de '${target.slug}'`);
		}
		const relTo = Array.isArray(onField.relationTo) ? onField.relationTo : [onField.relationTo];
		if (!relTo.includes(currentSlug)) {
			errors.push(
				`${currentSlug}.${field.name}: join 'on' '${joinField.on}' debe apuntar hacia la colección actual ('${currentSlug}')`,
			);
		}

		const targetColumns = new Set([
			'id',
			'createdAt',
			'updatedAt',
			...flattenContainerFields(target.fields)
				.filter((f) => !['join', 'ui'].includes(f.type))
				.map((f) => f.name),
		]);
		const joinSort = (joinField as { defaultSort?: unknown }).defaultSort;
		if (joinSort !== undefined && joinSort !== null) {
			if (typeof joinSort !== 'string' || joinSort.trim() === '') {
				errors.push(`${currentSlug}.${field.name}: 'defaultSort' debe ser un string no vacío`);
			} else {
				for (const key of joinSort.split(',')) {
					const name = key.replace(/^-/, '').trim();
					if (name === '') {
						errors.push(`${currentSlug}.${field.name}: 'defaultSort' contiene un campo vacío`);
					} else if (!targetColumns.has(name)) {
						errors.push(
							`${currentSlug}.${field.name}: 'defaultSort' campo '${name}' no existe en '${target.slug}'`,
						);
					}
				}
			}
		}
		const joinAdmin = (field as { admin?: { defaultColumns?: unknown } }).admin;
		if (Array.isArray(joinAdmin?.defaultColumns) && joinAdmin.defaultColumns.length > 0) {
			for (const name of joinAdmin.defaultColumns) {
				if (!targetColumns.has(name)) {
					errors.push(
						`${currentSlug}.${field.name}.admin.defaultColumns: campo '${name}' no existe en '${target.slug}'`,
					);
				}
			}
		}
	});
}

function pathCrossesRepeatedContainer(fields: readonly CollectionField[], path: string[]): boolean {
	const [head, ...rest] = path;
	if (!head) return false;
	const field = flattenContainerFields(fields).find((candidate) => candidate.name === head);
	if (!field || rest.length === 0) return false;
	if (field.type === 'array' || field.type === 'blocks') return true;
	if (field.type === 'group' || field.type === 'row' || field.type === 'collapsible') {
		return pathCrossesRepeatedContainer((field as CollectionField & { fields?: CollectionField[] }).fields ?? [], rest);
	}
	return false;
}

/**
 * Reglas globales de `blocks` (con acceso al registro `FlexiCmsConfig.blocks`):
 * - `blockReferences` deben existir en el registro global (R1.3/R5);
 * - aviso (no error, paridad Payload R4.5) si un campo dentro de un bloque tiene
 *   `unique`: crea índice único a nivel de colección, no por documento.
 */
function validateGlobalBlocks(config: FlexiCmsConfig, errors: string[]): void {
	const globalVisible = new Set(globalBlocks(config).map((b) => b.slug));

	const warnNested = (owner: string, fields: readonly CollectionField[], insideRepeated: boolean): void => {
		for (const field of fields) {
			const fieldName = (field as { name?: string }).name ?? field.type;
			const nextRepeated = insideRepeated || field.type === 'array' || field.type === 'blocks';
			if (insideRepeated && (field.index === true || field.unique === true)) {
				const kind = field.unique === true ? 'unique' : 'index';
				console.warn(
					`FlexiCMS: '${owner}' — '${kind}' en el campo anidado '${fieldName}' (dentro de array/blocks) se ignora a nivel de BD: los contenedores persisten como una columna unica; usa 'validate' custom para unicidad intra-documento (indexes/spec R5)`,
				);
			}
			if (field.type === 'array') {
				warnNested(`${owner}.${fieldName}`, (field as CollectionField & { fields?: CollectionField[] }).fields ?? [], true);
			} else if (field.type === 'blocks') {
				for (const block of (field as CollectionField & { blocks?: BlockConfig[] }).blocks ?? []) {
					warnNested(`${owner}.${fieldName}.${block.slug}`, block.fields ?? [], true);
				}
				for (const slug of (field as CollectionField & { blockReferences?: string[] }).blockReferences ?? []) {
					const block = globalBlocks(config).find((b) => b.slug === slug);
					if (block) warnNested(`${owner}.${fieldName}.${block.slug}`, block.fields ?? [], true);
				}
			} else if (field.type === 'group' || field.type === 'row' || field.type === 'collapsible') {
				warnNested(owner, (field as CollectionField & { fields?: CollectionField[] }).fields ?? [], insideRepeated);
			} else if (field.type === 'tabs') {
				const tabs = (field as CollectionField & { tabs?: { fields?: CollectionField[] }[] }).tabs ?? [];
				for (const tab of tabs) {
					warnNested(owner, tab.fields ?? [], insideRepeated);
				}
			}
		}
	};

	const visit = (owner: string, fields: readonly CollectionField[]): void => {
		for (const field of fields) {
			if (field.type !== 'blocks' && field.type !== 'richText') {
				if (field.type === 'array' || field.type === 'group' || field.type === 'row' || field.type === 'collapsible') {
					visit(owner, flattenContainerFields((field as CollectionField & { fields?: CollectionField[] }).fields ?? []));
				} else if (field.type === 'tabs') {
					const tabs = (field as CollectionField & { tabs?: { fields?: CollectionField[] }[] }).tabs ?? [];
					for (const tab of tabs) {
						visit(owner, flattenContainerFields(tab.fields ?? []));
					}
				}
				continue;
			}
			// richText sin bloques declarados no tiene blockReferences que revisar.
			if (field.type === 'richText') {
				const rf = field as CollectionField & { blocks?: unknown; blockReferences?: unknown };
				const hasDecl =
					(Array.isArray(rf.blocks) && rf.blocks.length > 0) ||
					(Array.isArray(rf.blockReferences) && rf.blockReferences.length > 0);
				if (!hasDecl) continue;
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
					if (nested.unique === true || nested.index === true) {
						const kind = nested.unique === true ? 'unique' : 'index';
						console.warn(
							`FlexiCMS: '${owner}.${field.name}' — '${kind}' en el campo '${(nested as { name?: string }).name}' del bloque '${block.slug}' crea un índice a nivel de colección, no por documento (paridad Payload R4.5/R5)`,
						);
					}
				});
			}
		}
		// Warn for nested index/unique inside arrays/blocks at this level.
		warnNested(owner, fields, false);
	};

	for (const collection of config.collections) visit(collection.slug, collection.fields);
	for (const global of config.globals ?? []) visit(global.slug, global.fields);
}

function validateIndexes(owner: string, entity: unknown, errors: string[]): void {
	const indexes = (entity as { indexes?: unknown }).indexes;
	if (indexes === undefined) return;
	if (!Array.isArray(indexes)) {
		errors.push(owner + '.indexes debe ser un array');
		return;
	}
	if (indexes.length === 0) {
		errors.push(owner + '.indexes no puede estar vacio');
	}
	const fields = (entity as { fields?: unknown }).fields;
	const effective = (typeof flattenContainerFields === 'function' ? flattenContainerFields(fields as never) : []).filter((f) => !['join', 'ui'].includes((f as { type?: string }).type ?? ''));
	const allowed = new Set(['id', 'createdAt', 'updatedAt', ...effective.map((f) => (f as { name: string }).name)]);
	indexes.forEach((entry, i) => {
		if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
			errors.push(owner + '.indexes[' + i + '] debe ser un objeto con fields');
			return;
		}
		const e = entry as Record<string, unknown>;
		const fs = e.fields;
		if (!Array.isArray(fs) || fs.length === 0) {
			errors.push(owner + '.indexes[' + i + '].fields debe ser un array no vacio');
			return;
		}
		if (fs.some((f) => typeof f !== 'string' || (f as string).trim() === '')) {
			errors.push(owner + '.indexes[' + i + '].fields debe contener strings no vacios');
		}
		if (new Set(fs).size !== fs.length) {
			errors.push(owner + '.indexes[' + i + ']: campos duplicados en el indice');
		}
		for (const f of fs) {
			if (typeof f === 'string' && !allowed.has(f)) {
				errors.push(owner + '.indexes[' + i + ']: campo inexistente en el schema efectivo: ' + f);
			}
		}
		if (e.unique !== undefined && typeof e.unique !== 'boolean') {
			errors.push(owner + '.indexes[' + i + '].unique debe ser boolean');
		}
	});
}
function isRetriesWellFormed(value: unknown): boolean {
	if (value === undefined) return true;
	if (typeof value === 'number') return Number.isInteger(value) && value >= 0;
	if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
		const r = value as Record<string, unknown>;
		if (r.shouldRestore !== undefined) {
			if (typeof r.shouldRestore === 'boolean') return true;
			if (typeof r.shouldRestore === 'function') return true;
			return false;
		}
		return Object.keys(r).length === 0;
	}
	return false;
}

function validateJobsConfig(config: FlexiCmsConfig, errors: string[]): void {
	const jobs = config.jobs as unknown;
	if (jobs === undefined) return;
	if (typeof jobs !== 'object' || jobs === null || Array.isArray(jobs)) {
		errors.push('jobs debe ser un objeto de configuracion');
		return;
	}
	const j = jobs as Record<string, unknown>;
	const collections = new Set(config.collections.map((c) => c.slug));

	const tasks = Array.isArray(j.tasks) ? (j.tasks as unknown[]) : [];
	const workflows = Array.isArray(j.workflows) ? (j.workflows as unknown[]) : [];

	const seen = new Set<string>();
	// V4.11: el task interno de publicación programada tiene un slug reservado
	// para que una config de usuario no lo sombre en el registro compartido.
	if (hasSchedulePublishEnabled(config)) {
		for (const item of [...tasks, ...workflows]) {
			const entry = item as Record<string, unknown>;
			if (entry?.slug === SCHEDULE_PUBLISH_TASK_SLUG) {
				errors.push(`jobs.tasks/workflows: el slug '${SCHEDULE_PUBLISH_TASK_SLUG}' está reservado por versions.drafts.schedulePublish`);
			}
		}
	}
	for (const t of tasks) {
		if (typeof t !== 'object' || t === null || Array.isArray(t)) {
			errors.push('jobs.tasks: cada task debe ser un objeto');
			continue;
		}
		const tc = t as Record<string, unknown>;
		if (typeof tc.slug !== 'string' || tc.slug.trim() === '') {
			errors.push('jobs.tasks: slug requerido');
			continue;
		}
		if (seen.has(tc.slug)) {
			errors.push("slug de task/workflow duplicado: '" + tc.slug + "'");
		}
		seen.add(tc.slug);
		if (typeof tc.handler !== 'function') {
			errors.push("jobs.tasks '" + tc.slug + "': handler requerido");
		}
		if (!isRetriesWellFormed(tc.retries)) {
			errors.push("jobs.tasks '" + tc.slug + "'.retries debe ser un entero >= 0 o { shouldRestore }");
		}
		if (tc.inputSchema !== undefined) {
			if (!Array.isArray(tc.inputSchema)) {
				errors.push("jobs.tasks '" + tc.slug + "'.inputSchema debe ser un array de campos");
			} else {
				validateFields("jobs.tasks '" + tc.slug + "'.inputSchema", tc.inputSchema as never, collections, errors);
			}
		}
		if (tc.outputSchema !== undefined) {
			if (!Array.isArray(tc.outputSchema)) {
				errors.push("jobs.tasks '" + tc.slug + "'.outputSchema debe ser un array de campos");
			} else {
				validateFields("jobs.tasks '" + tc.slug + "'.outputSchema", tc.outputSchema as never, collections, errors);
			}
		}
		if (tc.schedule !== undefined) {
			if (!Array.isArray(tc.schedule)) {
				errors.push("jobs.tasks '" + tc.slug + "'.schedule debe ser un array");
			} else {
				for (const s of tc.schedule) {
					if (typeof s !== 'object' || s === null || Array.isArray(s)) {
						errors.push("jobs.tasks '" + tc.slug + "'.schedule: entrada invalida");
						continue;
					}
					const sc = s as Record<string, unknown>;
					if (typeof sc.cron !== 'string' || sc.cron.trim() === '') {
						errors.push("jobs.tasks '" + tc.slug + "'.schedule: cron requerido");
					} else if (!isCronParseable(sc.cron)) {
						// schedules/spec R1: cron debe ser parseable (5/6 campos).
						errors.push("jobs.tasks '" + tc.slug + "'.schedule: cron invalido: '" + sc.cron + "'");
					}
					if (typeof sc.queue !== 'string' || sc.queue.trim() === '') {
						errors.push("jobs.tasks '" + tc.slug + "'.schedule: queue requerido");
					}
				}
			}
		}
	}

	for (const w of workflows) {
		if (typeof w !== 'object' || w === null || Array.isArray(w)) {
			errors.push('jobs.workflows: cada workflow debe ser un objeto');
			continue;
		}
		const wc = w as Record<string, unknown>;
		if (typeof wc.slug !== 'string' || wc.slug.trim() === '') {
			errors.push('jobs.workflows: slug requerido');
			continue;
		}
		if (seen.has(wc.slug)) {
			errors.push("slug de task/workflow duplicado: '" + wc.slug + "'");
		}
		seen.add(wc.slug);
		if (typeof wc.handler !== 'function') {
			errors.push("jobs.workflows '" + wc.slug + "': handler requerido");
		}
		if (!isRetriesWellFormed(wc.retries)) {
			errors.push("jobs.workflows '" + wc.slug + "'.retries debe ser un entero >= 0 o { shouldRestore }");
		}
		if (wc.inputSchema !== undefined) {
			if (!Array.isArray(wc.inputSchema)) {
				errors.push("jobs.workflows '" + wc.slug + "'.inputSchema debe ser un array de campos");
			} else {
				validateFields("jobs.workflows '" + wc.slug + "'.inputSchema", wc.inputSchema as never, collections, errors);
			}
		}
		if (wc.queue !== undefined && (typeof wc.queue !== 'string' || wc.queue.trim() === '')) {
			errors.push("jobs.workflows '" + wc.slug + "'.queue debe ser un string no vacio");
		}
		if (wc.schedule !== undefined) {
			if (!Array.isArray(wc.schedule)) {
				errors.push("jobs.workflows '" + wc.slug + "'.schedule debe ser un array");
			} else {
				for (const s of wc.schedule) {
					if (typeof s !== 'object' || s === null || Array.isArray(s)) {
						errors.push("jobs.workflows '" + wc.slug + "'.schedule: entrada invalida");
						continue;
					}
					const sc = s as Record<string, unknown>;
					if (typeof sc.cron !== 'string' || sc.cron.trim() === '') {
						errors.push("jobs.workflows '" + wc.slug + "'.schedule: cron requerido");
					} else if (!isCronParseable(sc.cron)) {
						errors.push("jobs.workflows '" + wc.slug + "'.schedule: cron invalido: '" + sc.cron + "'");
					}
					if (typeof sc.queue !== 'string' || sc.queue.trim() === '') {
						errors.push("jobs.workflows '" + wc.slug + "'.schedule: queue requerido");
					}
				}
			}
		}
	}

	if (j.access !== undefined) {
		if (typeof j.access !== 'object' || j.access === null || Array.isArray(j.access)) {
			errors.push('jobs.access debe ser un objeto');
		} else {
			const a = j.access as Record<string, unknown>;
			for (const op of ['queue', 'run', 'cancel']) {
				if (a[op] !== undefined && typeof a[op] !== 'function') {
					errors.push('jobs.access.' + op + ' debe ser una funcion');
				}
			}
		}
	}

	if (j.processingOrder !== undefined) {
		const po = j.processingOrder;
		if (typeof po !== 'string' && typeof po !== 'function' && !(typeof po === 'object' && po !== null && !Array.isArray(po))) {
			errors.push('jobs.processingOrder debe ser string, funcion o { default, queues }');
		}
	}

	// queues/spec R2/R3: `autoRun` (array o funcion) y `shouldAutoRun`.
	if (j.autoRun !== undefined && typeof j.autoRun !== 'function') {
		if (!Array.isArray(j.autoRun)) {
			errors.push('jobs.autoRun debe ser un array o una funcion (flexicms) => array');
		} else {
			j.autoRun.forEach((entry, index) => {
				errors.push(...validateAutoRunEntry(entry, `jobs.autoRun[${index}]`));
			});
		}
	}
	if (j.shouldAutoRun !== undefined && typeof j.shouldAutoRun !== 'function') {
		errors.push('jobs.shouldAutoRun debe ser una funcion');
	}
}
