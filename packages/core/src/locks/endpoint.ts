import type { DatabaseAdapter } from '@flexicms/db';
import type { LockDocumentsOption } from './config';
import { isLockDocumentsEnabled } from './config';
import {
	LockConflictError,
	acquireLock,
	durationForOwner,
	getLock,
	lockUserId,
	releaseLock,
	type DocumentLock,
	type LockClock,
} from '../locks';

/** Operaciones del ciclo de la isla de edición (spec R5.1). */
export type LockEndpointOperation = 'get' | 'acquire' | 'release';

export interface RunLockEndpointArgs {
	db: DatabaseAdapter;
	owner: { slug: string; lockDocuments?: LockDocumentsOption };
	docId: string | number | null;
	user: Record<string, unknown> | null;
	operation: LockEndpointOperation;
	/** Take Over: sustituye un lock ajeno (R5.2). */
	takeOver?: boolean;
	clock?: LockClock;
}

export interface LockEndpointResult {
	status: number;
	body: Record<string, unknown>;
}

/**
 * Núcleo compartido de los endpoints internos del Admin. Toda decisión de
 * access se resuelve con la sesión (`locals.user`): sin usuario autenticado
 * no se adquiere/renueva/libera ningún lock (spec R5.2/R5.3).
 */
export async function runLockEndpoint(args: RunLockEndpointArgs): Promise<LockEndpointResult> {
	const currentUser = lockUserId(args.user);
	if (!currentUser) return { status: 403, body: { error: 'Authentication required' } };

	if (!isLockDocumentsEnabled(args.owner)) {
		if (args.operation === 'get') return { status: 200, body: { enabled: false, lock: null } };
		return { status: 404, body: { error: 'Document locking is disabled for this collection or global' } };
	}

	const target = { slug: args.owner.slug, docId: args.docId };

	if (args.operation === 'get') {
		const lock = await getLock(args.db, target, { clock: args.clock });
		return { status: 200, body: { enabled: true, lock, ownedByMe: lock?.user === currentUser } };
	}

	if (args.operation === 'acquire') {
		try {
			const lock = await acquireLock(args.db, {
				...target,
				user: currentUser,
				duration: durationForOwner(args.owner),
				takeOver: args.takeOver === true,
				clock: args.clock,
			});
			return { status: 200, body: { lock, acquired: true } };
		} catch (error) {
			if (error instanceof LockConflictError) {
				return { status: 423, body: { error: error.message, lock: error.lock as unknown as Record<string, unknown> } };
			}
			throw error;
		}
	}

	const released = await releaseLock(args.db, { ...target, user: currentUser, clock: args.clock });
	if (!released) return { status: 403, body: { error: 'Only the lock owner can release it' } };
	return { status: 200, body: { released: true } };
}
