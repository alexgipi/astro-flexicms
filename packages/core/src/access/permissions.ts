import type { Where } from '@flexicms/db';
import type { Collection, FlexiCmsConfig, Global, HookContext } from '../flexi/types';
import type { FlexiCmsRef } from '../flexi/context';
import { SESSIONS_TABLE } from '../auth/sessions';
import { JOBS_TABLE, JOBS_STATS_TABLE } from '../jobs/table';
import { LOCKS_TABLE } from '../locks/table';
import { buildAccessRequest, resolveAccess, type AccessOperation } from './resolve-access';

/**
 * Entrada del mapa de permisos (spec local-api L23, parity con el Access
 * Operation de Payload). `where` se expone tal cual lo devuelve la función de
 * access: es una política, no una constraint evaluada contra un documento.
 */
export interface OperationPermission {
	permission: boolean;
	where?: Where;
}

export interface CollectionPermissions {
	create: OperationPermission;
	read: OperationPermission;
	update: OperationPermission;
	delete: OperationPermission;
	/** Presente en la colección que autentica el Admin (`admin.user`). */
	admin?: OperationPermission;
	/** Presente en colecciones con `auth` (operación de desbloqueo). */
	unlock?: OperationPermission;
	/** Presente cuando la colección tiene Versions habilitadas. */
	readVersions?: OperationPermission;
}

export interface GlobalPermissions {
	read: OperationPermission;
	update: OperationPermission;
	/** Presente cuando el global tiene Versions habilitadas. */
	readVersions?: OperationPermission;
}

/** Reflexión de lo que el usuario actual puede hacer, sin consultar documentos. */
export interface Permissions {
	canAccessAdmin: boolean;
	collections: Record<string, CollectionPermissions>;
	globals: Record<string, GlobalPermissions>;
}

export interface ComputePermissionsArgs {
	config: FlexiCmsConfig;
	user?: Record<string, unknown> | null;
	context?: HookContext;
	/** Instancia de la Local API expuesta como `req.flexicms` en las access fns. */
	flexicms?: FlexiCmsRef;
}

/** Tablas/globales internos: no son contenido y no aparecen en el mapa. */
const INTERNAL_SLUGS = new Set([SESSIONS_TABLE, JOBS_TABLE, JOBS_STATS_TABLE, LOCKS_TABLE]);

/**
 * Calcula el mapa de permisos ejecutando cada función de access una sola vez,
 * con `id`/`data`/`doc`/`siblingData` indefinidos (Access Operation de Payload:
 * las constraints `Where` no se ejecutan contra documentos, se reflejan).
 * Reutiliza `resolveAccess`, de modo que los defaults (`Boolean(user)`) y las
 * declaraciones de access son exactamente las mismas que enforcement ya usa.
 */
export async function computePermissions(args: ComputePermissionsArgs): Promise<Permissions> {
	const { config, user = null, context, flexicms } = args;

	const resolve = async (owner: Collection | Global, operation: AccessOperation): Promise<OperationPermission> => {
		const req = buildAccessRequest(owner, user, config, context, flexicms);
		const result = await resolveAccess({ owner, operation, req });
		if (result === true) return { permission: true };
		if (result === false) return { permission: false };
		return { permission: true, where: result };
	};

	const adminSlug = config.admin?.user ?? config.collections?.find((c: Collection) => c.auth)?.slug;
	const adminCollection = adminSlug
		? (config.collections ?? []).find((c: Collection) => c.slug === adminSlug)
		: undefined;
	const canAccessAdmin = adminCollection ? (await resolve(adminCollection, 'admin')).permission : false;

	const collections: Record<string, CollectionPermissions> = {};
	for (const collection of config.collections ?? []) {
		if (INTERNAL_SLUGS.has(collection.slug)) continue;
		const item: CollectionPermissions = {
			create: await resolve(collection, 'create'),
			read: await resolve(collection, 'read'),
			update: await resolve(collection, 'update'),
			delete: await resolve(collection, 'delete'),
		};
		if (collection.slug === adminSlug) item.admin = await resolve(collection, 'admin');
		if (collection.auth) item.unlock = await resolve(collection, 'unlock');
		if (collection.versions) item.readVersions = await resolve(collection, 'readVersions');
		collections[collection.slug] = item;
	}

	const globals: Record<string, GlobalPermissions> = {};
	for (const global of config.globals ?? []) {
		if (INTERNAL_SLUGS.has(global.slug)) continue;
		const item: GlobalPermissions = {
			read: await resolve(global, 'read'),
			update: await resolve(global, 'update'),
		};
		if (global.versions) item.readVersions = await resolve(global, 'readVersions');
		globals[global.slug] = item;
	}

	return { canAccessAdmin, collections, globals };
}
