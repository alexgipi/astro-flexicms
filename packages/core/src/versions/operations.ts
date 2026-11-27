import { getCollection as getCollectionFromConfig, getGlobal as getGlobalFromConfig } from '../flexi/config-helpers';
import { buildAccessRequest, mergeWhere, resolveAccess } from '../access/resolve-access';
import { flattenContainerFields } from '../layout';
import { populate } from '../populate';
import { stripHiddenFields } from '../auth/fields';
import { stripFieldAccess } from '../access/fields';
import { DEFAULT_LIMIT, paginationMeta } from '../pagination';
import { APIError, forbiddenError, notFoundError } from '../local-api/errors';
import { versionsTableName } from './store';
import { isTrashed } from '../trash';
import { injectDraftStatusField } from './status';
import { resolveLocaleContext } from '../localization/resolve';
import { resolveLocalizedDoc } from '../localization/fields';
import type { FlexiCms } from '../local-api/types';
import type {
	Document,
	FindGlobalVersionByIDOptions,
	FindGlobalVersionsOptions,
	FindVersionByIDOptions,
	FindVersionsOptions,
	FindVersionsResult,
	RestoreGlobalVersionOptions,
	RestoreVersionOptions,
	VersionDocument,
} from '../local-api/types';
import type { Collection, Global } from '../flexi/types';
import type { Where } from '@flexicms/db';

function getCollection(flexicms: FlexiCms, slug: string): Collection {
	const collection = getCollectionFromConfig(flexicms.config, slug);
	if (!collection) throw new APIError(`Unknown collection: ${slug}`, 404);
	// localization/spec R6.2: con el `_status` localizado, el snapshot debe
	// presentarse al locale pedido como cualquier campo `localized`.
	return injectDraftStatusField(collection, 'collection', flexicms.config);
}

function getGlobal(flexicms: FlexiCms, slug: string): Global {
	const global = getGlobalFromConfig(flexicms.config, slug);
	if (!global) throw new APIError(`Unknown global: ${slug}`, 404);
	return injectDraftStatusField(global, 'global', flexicms.config);
}

function ensureVersions(owner: Collection | Global): void {
	if (owner.versions === undefined) {
		throw new APIError(`Versions is not enabled for '${owner.slug}'`, 400);
	}
}

async function versionsAccess(
	flexicms: FlexiCms,
	owner: Collection | Global,
	user: Record<string, unknown> | null | undefined,
	overrideAccess: boolean | undefined,
	context?: import('../flexi/types').HookContext,
): Promise<true | Where> {
	if (overrideAccess !== false) return true;
	const req = buildAccessRequest(owner, user, flexicms.config, context, flexicms);
	const resolution = await resolveAccess({ owner, operation: 'readVersions', req });
	if (resolution === false) throw forbiddenError();
	return resolution === true ? true : resolution;
}

function normalizedSnapshot(version: Record<string, unknown>): Document {
	const value = version.version;
	if (typeof value === 'string') {
		try {
			return JSON.parse(value) as Document;
		} catch {
			throw new APIError('La versión almacenada no contiene un snapshot JSON válido', 500);
		}
	}
	if (!value || typeof value !== 'object' || Array.isArray(value)) {
		throw new APIError('La versión almacenada no contiene un snapshot JSON válido', 500);
	}
	return value as Document;
}

async function presentVersion(
	flexicms: FlexiCms,
	owner: Collection | Global,
	row: Record<string, unknown>,
	options: {
		user?: Record<string, unknown> | null;
		overrideAccess?: boolean;
		showHiddenFields?: boolean;
		depth?: number;
		context?: import('../flexi/types').HookContext;
		/** localization/spec R7.1: el snapshot se devuelve al locale pedido. */
		locale?: string;
		fallbackLocale?: string | string[] | false;
	},
	scope: 'collection' | 'global',
): Promise<VersionDocument> {
	const localization = resolveLocaleContext(flexicms.config, options);
	const snapshot = resolveLocalizedDoc(owner, normalizedSnapshot(row), localization, flexicms.config);
	const depth = options.depth ?? flexicms.config.defaultDepth ?? 2;
	const canRead = options.overrideAccess === false
		? async (collection: Collection, id: string): Promise<Where | false> => {
			const req = buildAccessRequest(collection, options.user, flexicms.config, options.context, flexicms);
			const resolution = await resolveAccess({ owner: collection, operation: 'read', req, id });
			return resolution === true ? {} : resolution;
		}
		: undefined;
	let [version] = await populate(owner, [snapshot], depth, { canRead, localization }, flexicms.config.db, flexicms.config);
	if (!version) version = snapshot;
	if (options.showHiddenFields !== true) {
		[version] = stripHiddenFields([version], owner);
	}
	if (options.overrideAccess === false) {
		const req = buildAccessRequest(owner, options.user, flexicms.config, options.context, flexicms);
		[version] = await stripFieldAccess({ owner, req, docs: [version] });
	}
	const output = { ...row, version } as VersionDocument;
	delete (output as Record<string, unknown>).autosaveRevision;
	if (scope === 'global') delete output.parent;
	return output;
}

async function findVersions(
	flexicms: FlexiCms,
	owner: Collection | Global,
	scope: 'collection' | 'global',
	options: FindVersionsOptions | FindGlobalVersionsOptions,
): Promise<FindVersionsResult> {
	ensureVersions(owner);
	const access = await versionsAccess(flexicms, owner, options.user, options.overrideAccess, options.context);
	let where = access === true ? options.where : mergeWhere(options.where, access);
	// Trash (S15/S20): por defecto las versiones de un documento en papelera no
	// aparecen; `trash: true` las incluye. La vista de papelera del Admin las pide
	// explícitamente para poder mostrar el historial completo.
	if (scope === 'collection' && (owner as Collection).trash && (options as FindVersionsOptions).trash !== true) {
		const trashedParents = await trashedParentIDs(flexicms, owner as Collection);
		if (trashedParents.length > 0) where = mergeWhere(where, { parent: { not_in: trashedParents } });
	}
	const limit = options.limit ?? DEFAULT_LIMIT;
	if (!Number.isSafeInteger(limit) || limit <= 0) throw new APIError('limit debe ser un entero > 0', 400);
	const page = options.page ?? 1;
	if (!Number.isSafeInteger(page) || page < 1) throw new APIError('page debe ser un entero >= 1', 400);
	const offset = options.offset ?? (page - 1) * limit;
	if (!Number.isSafeInteger(offset) || offset < 0) throw new APIError('offset debe ser un entero >= 0', 400);
	const table = versionsTableName(flexicms.config.db, owner, scope);
	const totalDocs = await flexicms.config.db.count(table, where);
	const rows = await flexicms.config.db.list(table, {
		where,
		sort: options.sort?.length ? options.sort : [{ field: 'updatedAt', direction: 'desc' }],
		limit,
		offset,
	});
	const docs = await Promise.all(rows.map((row) => presentVersion(flexicms, owner, row, options, scope)));
	return { ...paginationMeta(totalDocs, page, limit), docs };
}

async function findVersionByID(
	flexicms: FlexiCms,
	owner: Collection | Global,
	scope: 'collection' | 'global',
	options: FindVersionByIDOptions | FindGlobalVersionByIDOptions,
): Promise<VersionDocument | null> {
	ensureVersions(owner);
	const access = await versionsAccess(flexicms, owner, options.user, options.overrideAccess, options.context);
	const table = versionsTableName(flexicms.config.db, owner, scope);
	const where = access === true ? { id: { equals: options.id } } : mergeWhere({ id: { equals: options.id } }, access);
	const [row] = await flexicms.config.db.list(table, { where, limit: 1 });
	if (!row) throw notFoundError();
	if (scope === 'collection' && (owner as Collection).trash && (options as FindVersionByIDOptions).trash !== true) {
		if (isTrashed(await parentDoc(flexicms, owner as Collection, row))) throw notFoundError();
	}
	return presentVersion(flexicms, owner, row, options, scope);
}

/** Documento padre de una fila de versión, o `null` si ya no existe. */
async function parentDoc(
	flexicms: FlexiCms,
	owner: Collection,
	row: Record<string, unknown>,
): Promise<Record<string, unknown> | null> {
	const parent = row.parent;
	if (typeof parent !== 'string' && typeof parent !== 'number') return null;
	return flexicms.config.db.get(owner.slug, parent);
}

/** IDs de los documentos de la colección que están en papelera. */
async function trashedParentIDs(flexicms: FlexiCms, owner: Collection): Promise<(string | number)[]> {
	const rows = await flexicms.config.db.list(owner.slug, {
		where: { deletedAt: { exists: true } },
		limit: 0,
	});
	return rows.map((row) => row.id as string | number);
}

function restoreData(owner: Collection | Global, snapshot: Document): Document {
	const data: Document = {};
	for (const field of flattenContainerFields(owner.fields)) {
		if (field.type === 'join' || field.type === 'ui') continue;
		data[field.name] = Object.hasOwn(snapshot, field.name) ? snapshot[field.name] : null;
	}
	return data;
}

async function loadVersionForRestore(
	flexicms: FlexiCms,
	owner: Collection | Global,
	scope: 'collection' | 'global',
	options: RestoreVersionOptions | RestoreGlobalVersionOptions,
): Promise<Record<string, unknown>> {
	ensureVersions(owner);
	const access = await versionsAccess(flexicms, owner, options.user, options.overrideAccess, options.context);
	const table = versionsTableName(flexicms.config.db, owner, scope);
	const where = access === true ? { id: { equals: options.id } } : mergeWhere({ id: { equals: options.id } }, access);
	const [row] = await flexicms.config.db.list(table, { where, limit: 1 });
	if (!row) throw notFoundError();
	return row;
}

export async function findVersionsOperation(flexicms: FlexiCms, options: FindVersionsOptions) {
	return findVersions(flexicms, getCollection(flexicms, options.collection), 'collection', options);
}

export async function findVersionByIDOperation(flexicms: FlexiCms, options: FindVersionByIDOptions) {
	return findVersionByID(flexicms, getCollection(flexicms, options.collection), 'collection', options);
}

export async function restoreVersionOperation(flexicms: FlexiCms, options: RestoreVersionOptions): Promise<Document> {
	const owner = getCollection(flexicms, options.collection);
	const row = await loadVersionForRestore(flexicms, owner, 'collection', options);
	const parent = row.parent;
	if (typeof parent !== 'string' && typeof parent !== 'number') throw new APIError('La versión no tiene parent válido', 500);
	// S20: un documento en papelera no puede recibir la restauración de una
	// versión mientras no se lo restaure a él primero.
	if (owner.trash && isTrashed(await flexicms.config.db.get(owner.slug, parent))) {
		throw new APIError(
			'No puedes restaurar una versión de un documento que está en la papelera. Restaura el documento primero.',
			400,
		);
	}
	const restored = await flexicms.update({
		collection: owner.slug,
		id: parent,
		data: restoreData(owner, normalizedSnapshot(row)),
		user: options.user,
		overrideAccess: options.overrideAccess,
		showHiddenFields: options.showHiddenFields,
		depth: options.depth,
		req: options.req,
		context: options.context,
	});
	if ('docs' in restored) throw new APIError('Restore devolvió un resultado bulk inesperado', 500);
	return restored;
}

export async function findGlobalVersionsOperation(flexicms: FlexiCms, options: FindGlobalVersionsOptions) {
	return findVersions(flexicms, getGlobal(flexicms, options.slug), 'global', options);
}

export async function findGlobalVersionByIDOperation(flexicms: FlexiCms, options: FindGlobalVersionByIDOptions) {
	return findVersionByID(flexicms, getGlobal(flexicms, options.slug), 'global', options);
}

export async function restoreGlobalVersionOperation(
	flexicms: FlexiCms,
	options: RestoreGlobalVersionOptions,
): Promise<Document> {
	const owner = getGlobal(flexicms, options.slug);
	const row = await loadVersionForRestore(flexicms, owner, 'global', options);
	return flexicms.updateGlobal({
		slug: owner.slug,
		data: restoreData(owner, normalizedSnapshot(row)),
		user: options.user,
		overrideAccess: options.overrideAccess,
		showHiddenFields: options.showHiddenFields,
		depth: options.depth,
		req: options.req,
		context: options.context,
	});
}
