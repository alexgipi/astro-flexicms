import type {
	AccessFunction,
	AccessRequest,
	AccessReturn,
	Collection,
	CollectionField,
	FlexiCmsConfig,
	Global,
} from '../flexi/types';
import type { Where } from '../db';

/** Resultado normalizado del access: permitir, denegar o restringir por `Where`. */
export type AccessResolution = true | false | Where;

export type AccessOperation = 'create' | 'read' | 'update' | 'delete' | 'admin' | 'unlock';

export interface ResolveAccessArgs {
	owner: Collection | Global | CollectionField;
	operation: AccessOperation;
	req: AccessRequest;
	id?: string | number;
	data?: Record<string, unknown>;
	doc?: Record<string, unknown>;
	siblingData?: Record<string, unknown>;
}

/**
 * Construye el `req` unificado que reciben las funciones de access (G2).
 * Todavía no existe una instancia `flexicms`/Local API.
 */
export function buildAccessRequest(
	collection: Collection | Global,
	user: Record<string, unknown> | null | undefined,
	config: FlexiCmsConfig,
): AccessRequest {
	return { user: user ?? null, collection, config };
}

export function isFieldOwner(owner: Collection | Global | CollectionField): owner is CollectionField {
	return !('slug' in owner);
}

/**
 * Default fiel a Payload (B1–B3): colecciones/globals `Boolean(user)`;
 * campos `true` (la puerta de la colección ya protege).
 */
function defaultResolution(
	owner: Collection | Global | CollectionField,
	req: AccessRequest,
): AccessResolution {
	if (isFieldOwner(owner)) return true;
	return Boolean(req.user);
}

function accessFunction(
	owner: Collection | Global | CollectionField,
	operation: AccessOperation,
): AccessFunction | undefined {
	const access = owner.access as Record<string, AccessFunction | undefined> | undefined;
	return access?.[operation];
}

/** Normaliza el valor devuelto por una access fn; `undefined`/`null` se tratan como deny. */
function normalize(result: AccessReturn | undefined | null): AccessResolution {
	if (result === true) return true;
	if (result === false || result === null || result === undefined) return false;
	if (typeof result === 'object') return result as Where;
	return false;
}

/**
 * Evalúa el access de una operación sobre un owner (colección/global/campo),
 * aplicando el default cuando no hay access definido (G1).
 */
export async function resolveAccess(args: ResolveAccessArgs): Promise<AccessResolution> {
	const fn = accessFunction(args.owner, args.operation);
	if (!fn) return defaultResolution(args.owner, args.req);

	const result = await fn({
		req: args.req,
		id: args.id,
		data: args.data,
		doc: args.doc,
		siblingData: args.siblingData,
	});
	return normalize(result);
}

/** AND-mergea dos `Where`, ignorando los vacíos. */
export function mergeWhere(a: Where | undefined, b: Where | undefined): Where {
	const aEmpty = !a || Object.keys(a).length === 0;
	const bEmpty = !b || Object.keys(b).length === 0;
	if (aEmpty) return b ?? {};
	if (bEmpty) return a ?? {};
	return { and: [a, b] };
}

/** `true` si el owner define al menos una access fn (para el flag del middleware, G4). */
export function hasAccess(owner: Collection | Global): boolean {
	const access = owner.access as Record<string, unknown> | undefined;
	return Boolean(access && Object.keys(access).length > 0);
}
