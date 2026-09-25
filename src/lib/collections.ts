import flexicmsConfig from '../../flexicms.config';
import type { Collection, CollectionField, FlexiCmsConfig, Global } from './flexi';
import {
	getCollection as getCollectionFromConfig,
	getGlobal as getGlobalFromConfig,
	validateConfig as validateConfigFromConfig,
} from './flexi/config-helpers';
import type { DatabaseAdapter, Where } from './db';
import { emptyValue } from './casting';
import { populate } from './populate';
import { buildSearchWhere, SEARCH_TERM_MAX } from './search';
import { DEFAULT_LIMIT, paginationMeta, type PaginationMeta } from './pagination';
import { hasAuth, normalizeAuth } from './auth/fields';
import { injectSlugFields } from './slug';
import { flattenContainerFields, type FlattenedField } from './layout';
import { ensureSessionsTable } from './auth/sessions';
import { backfillUsernames } from './auth/usernames';
import { injectUploadFields } from './uploads/runtime';

export { flexicmsConfig };
export type { Collection, Global };

export interface InvalidRelation {
	field: string;
	invalidIds: string[];
}

export async function findInvalidRelations(
	owner: { slug: string; fields: CollectionField[] },
	data: Record<string, unknown>,
	db: DatabaseAdapter = getDb(),
): Promise<InvalidRelation[]> {
	const problems: InvalidRelation[] = [];

	for (const field of owner.fields) {
		if (field.type !== 'relationship' || !field.relationTo) continue;
		const raw = data[field.name];
		if (raw === null || raw === undefined) continue;

		const ids = (Array.isArray(raw) ? raw : [raw])
			.map((v) => String(v).trim())
			.filter((v) => v.length > 0);
		if (ids.length === 0) continue;

		const rows = await db.list(field.relationTo, { where: { id: ids } });
		const found = new Set(rows.map((r) => String(r.id)));
		const invalidIds = ids.filter((id) => !found.has(id));
		if (invalidIds.length > 0) {
			problems.push({ field: field.name, invalidIds });
		}
	}

	return problems;
}

export const getCollection = (slug: string): Collection | undefined => {
	const collection = getCollectionFromConfig(flexicmsConfig, slug);
	if (!collection) return undefined;
	return injectUploadFields({ ...collection, fields: injectSlugFields(collection) });
};

export const getGlobal = (slug: string): Global | undefined =>
	getGlobalFromConfig(flexicmsConfig, slug);

/**
 * Colección con `auth` que autentica el Admin Panel (R1):
 * `admin.user` si está definido, si no la primera colección con `auth`.
 */
export const getAdminUserCollection = (): Collection | undefined => {
	const slug =
		flexicmsConfig.admin?.user ?? flexicmsConfig.collections.find((c) => c.auth)?.slug;
	return slug ? getCollection(slug) : undefined;
};

export const validateConfig = (): string[] => validateConfigFromConfig(flexicmsConfig);

export function getDb(): DatabaseAdapter {
	return flexicmsConfig.db;
}

export interface ListCollectionResult extends PaginationMeta {
	docs: Record<string, unknown>[];
}

export async function listCollection(
	collection: Collection,
	options: { page?: number; limit?: number; search?: string; where?: Where; clampPage?: boolean } = {},
): Promise<ListCollectionResult> {
	const page = options.page ?? 1;
	const limit = options.limit ?? DEFAULT_LIMIT;
	const clampPage = options.clampPage ?? true;

	await ensureSchema();

	let where = options.where;
	const searchRaw = options.search;
	if (searchRaw !== undefined && searchRaw.trim() !== '') {
		const term = searchRaw.trim().slice(0, SEARCH_TERM_MAX);
		const searchWhere = buildSearchWhere(collection, term);
		where = where && Object.keys(where).length > 0 ? { and: [where, searchWhere] } : searchWhere;
	}

	const totalDocs = await getDb().count(collection.slug, where);
	const totalPages = totalDocs === 0 ? 0 : Math.ceil(totalDocs / limit);
	const effectivePage = clampPage ? Math.min(page, Math.max(1, totalPages)) : page;

	const rows = await getDb().list(collection.slug, {
		sort: [{ field: 'createdAt', direction: 'desc' }],
		where,
		limit,
		offset: (effectivePage - 1) * limit,
	});
	const docs = await populate(collection, rows, flexicmsConfig.defaultDepth ?? 2);

	return {
		docs,
		...paginationMeta(totalDocs, effectivePage, limit),
	};
}

let usernamesBackfilled = false;

export async function ensureSchema(config: FlexiCmsConfig = flexicmsConfig) {
	const errors = validateConfigFromConfig(config);
	if (errors.length > 0) {
		throw new Error(`Configuración de flexicms inválida:\n${errors.map((e) => `  - ${e}`).join('\n')}`);
	}

	const db = config.db;
	for (const collection of config.collections) {
		const fields = flattenContainerFields(injectSlugFields(injectUploadFields(collection))).filter(
			(f) => !['join', 'ui'].includes(f.type),
		);
		if (!(await db.tableExists(collection.slug))) {
			await db.createTable(collection.slug, fields);
		} else {
			await syncColumns(db, collection.slug, fields);
		}
		await db.ensureIndexes(collection.slug, fields);
		if (hasAuth(collection) && !usernamesBackfilled) {
			await backfillUsernames(db, collection);
		}
	}
	usernamesBackfilled = true;

	const sessionsUsed = config.collections.some((c) => hasAuth(c) && normalizeAuth(c.auth).useSessions);
	if (sessionsUsed) {
		await ensureSessionsTable(db);
	}

	for (const global of config.globals ?? []) {
		const fields = flattenContainerFields(global.fields).filter(
			(f) => !['join', 'ui'].includes(f.type),
		);
		if (!(await db.tableExists(global.slug))) {
			await db.createTable(global.slug, fields);
			await db.create(global.slug, {
				id: global.slug,
				...Object.fromEntries(fields.map((f) => [f.name, emptyValue(f)])),
			});
		} else {
			await syncColumns(db, global.slug, fields);
		}
		await db.ensureIndexes(global.slug, fields);
	}
}

async function syncColumns(db: DatabaseAdapter, table: string, fields: FlattenedField[]) {
	if (typeof db.listColumns !== 'function' || typeof db.dropColumn !== 'function') return;
	const existing = await db.listColumns(table);
	const wanted = new Set([
		'id',
		'createdAt',
		'updatedAt',
		// Legacy (pre-1.x): no dropear hasta que `migrateTimestamps` los renombre.
		'created_at',
		'updated_at',
		...fields.map((f) => f.name),
	]);
	for (const column of existing) {
		if (!wanted.has(column)) {
			await db.dropColumn(table, column);
		}
	}
	await db.ensureColumns(table, fields);
}