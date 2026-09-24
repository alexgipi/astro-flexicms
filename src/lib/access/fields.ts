import type { AccessRequest, Collection, CollectionField, Global } from '../flexi/types';
import { resolveAccess } from './resolve-access';
import { flattenContainerFields } from '../layout';

type FieldOwner = Collection | Global;

type WriteOperation = 'create' | 'update';

/** Nombres de campos cuyo `access.<operation>` deniega el acceso (E1–E3). */
export async function deniedFieldNames(
	owner: FieldOwner,
	operation: 'create' | 'read' | 'update',
	req: AccessRequest,
	context: { id?: string | number; data?: Record<string, unknown>; doc?: Record<string, unknown> },
): Promise<Set<string>> {
	const denied = new Set<string>();
	await Promise.all(
		flattenContainerFields(owner.fields).map(async (field) => {
			if (!field.access?.[operation]) return;
			const resolution = await resolveAccess({
				owner: field,
				operation,
				req,
				id: context.id,
				data: context.data,
				doc: context.doc,
				siblingData: context.doc ?? context.data,
			});
			if (resolution !== true) denied.add(field.name);
		}),
	);
	return denied;
}

/**
 * Field create/update (E2–E3): descarta silenciosamente los valores de campos
 * cuyo `access.<operation>` no sea `true`. Se aplica antes de `buildRecord`/`buildPatch`.
 */
export async function filterFieldsByAccess(args: {
	owner: FieldOwner;
	operation: WriteOperation;
	req: AccessRequest;
	body: Record<string, unknown>;
	id?: string | number;
}): Promise<Record<string, unknown>> {
	const denied = await deniedFieldNames(args.owner, args.operation, args.req, {
		id: args.id,
		data: args.body,
	});
	if (denied.size === 0) return args.body;

	const out: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(args.body)) {
		if (!denied.has(key)) out[key] = value;
	}
	return out;
}

/**
 * Field read (E1): omite del documento las propiedades cuyo `access.read` no sea `true`.
 * Se aplica después de leer/poblar el doc y antes de responder; complementa a `hidden`.
 */
export async function stripFieldAccess(args: {
	owner: FieldOwner;
	req: AccessRequest;
	docs: Record<string, unknown>[];
}): Promise<Record<string, unknown>[]> {
	if (args.docs.length === 0) return args.docs;
	if (!flattenContainerFields(args.owner.fields).some((field) => field.access?.read)) return args.docs;

	const out: Record<string, unknown>[] = [];
	for (const doc of args.docs) {
		const denied = await deniedFieldNames(args.owner, 'read', args.req, {
			id: doc.id as string | number | undefined,
			doc,
		});
		if (denied.size === 0) {
			out.push(doc);
			continue;
		}
		const copy = { ...doc };
		for (const name of denied) delete copy[name];
		out.push(copy);
	}
	return out;
}
