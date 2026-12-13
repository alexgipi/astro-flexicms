import type { DatabaseAdapter, Where } from '@flexicms/db';
import { LOCKS_TABLE, ensureLocksTable, lockTableFields } from './locks/table';
import { DEFAULT_LOCK_DURATION, lockDurationFor, normalizeLockDocuments, type LockDocumentsOption } from './locks/config';

export { LOCKS_TABLE, ensureLocksTable, lockTableFields } from './locks/table';
export {
	DEFAULT_LOCK_DURATION,
	isLockDocumentsEnabled,
	lockDurationFor,
	normalizeLockDocuments,
	validateLockDocuments,
} from './locks/config';
export type { EffectiveLockConfig, LockDocumentsOption } from './locks/config';

/** Representación pública de un lock (admin/locked-documents/spec R2). */
export interface DocumentLock {
	id: string | number;
	slug: string;
	/** `null` para globals (R2.1). */
	docId: string | null;
	user: string;
	lockedAt: string;
	expiresAt: string;
}

/** Estado que el SSR pasa a la isla de edición (R3.4/R5.1). */
export interface DocumentLockState {
	enabled: boolean;
	lock: DocumentLock | null;
	ownedByMe: boolean;
}

export interface LockClock {
	now(): Date;
}

const realClock: LockClock = { now: () => new Date() };

type LockRow = Record<string, unknown> & {
	id: string | number;
	slug: string;
	user: string;
	lockedAt: string;
	expiresAt: string;
};

export interface LockTarget {
	/** Slug de la colección o del global. */
	slug: string;
	/** Id del documento; `null` para globals. */
	docId?: string | number | null;
	/** Id del usuario lockeador (o el propio usuario con `id`). */
	user: string | number | Record<string, unknown> | null | undefined;
}

export interface AcquireLockArgs extends LockTarget {
	/** Segundos de vigencia sin actividad (default: config del owner o 300). */
	duration?: number;
	/** Take Over: sustituye un lock vivo de otro usuario (R3.4/R5.2). */
	takeOver?: boolean;
	clock?: LockClock;
}

export interface LockOperationArgs extends LockTarget {
	clock?: LockClock;
}

/**
 * Identidad canónica del lockeador: `id` (o `email` como fallback). La usan
 * tanto la capa de locks como la Local API y los endpoints para que un lock
 * propio nunca se confunda con uno ajeno (R4.3/R5.2).
 */
export function lockUserId(user: LockTarget['user']): string | null {
	if (user === null || user === undefined) return null;
	let value: unknown = user;
	if (typeof user === 'object' && !Array.isArray(user)) {
		value = (user as Record<string, unknown>).id ?? (user as Record<string, unknown>).email;
	}
	if (value === null || value === undefined) return null;
	const result = String(value);
	return result === '' || result === '[object Object]' ? null : result;
}

function lockWhere(slug: string, docId: string | number | null | undefined): Where {
	const id = docId === undefined || docId === null ? null : String(docId);
	return {
		and: [
			{ slug: { equals: slug } },
			{ docId: { equals: id } },
		],
	};
}

function toLock(row: Record<string, unknown> | undefined | null): DocumentLock | null {
	if (!row || row.id === undefined || row.id === null) return null;
	return {
		id: row.id as string | number,
		slug: String(row.slug),
		docId: row.docId === undefined || row.docId === null ? null : String(row.docId),
		user: String(row.user),
		lockedAt: String(row.lockedAt),
		expiresAt: String(row.expiresAt),
	};
}

function expiresAtFrom(now: Date, duration: number): string {
	return new Date(now.getTime() + duration * 1000).toISOString();
}

/** R2.3: un lock expirado no bloquea nada, aunque siga físicamente en la tabla. */
export function isLockAlive(lock: DocumentLock | null, now: Date = new Date()): boolean {
	if (!lock) return false;
	const expires = new Date(lock.expiresAt).getTime();
	return Number.isFinite(expires) && expires > now.getTime();
}

/** Conflicto de lock: otro usuario tiene el lock vivo. */
export class LockConflictError extends Error {
	readonly status = 423;
	readonly lock: DocumentLock;

	constructor(lock: DocumentLock, message?: string) {
		super(message ?? `Document is currently locked by user ${lock.user}.`);
		this.name = 'LockConflictError';
		this.lock = lock;
	}
}

function messageWithOwner(lock: DocumentLock): string {
	return `Document is currently locked by user ${lock.user}.`;
}

/**
 * Expiración lazy: lee el lock vivo y borra oportunistamente las filas
 * caducadas. No hay barrido periódico (R2.3 / decisión de diseño).
 */
export async function getLock(
	db: DatabaseAdapter,
	target: Pick<LockTarget, 'slug' | 'docId'>,
	options: { clock?: LockClock } = {},
): Promise<DocumentLock | null> {
	const now = (options.clock ?? realClock).now();
	const rows = await db.list(LOCKS_TABLE, { where: lockWhere(target.slug, target.docId), limit: 2 });
	let alive: DocumentLock | null = null;
	for (const row of rows) {
		const lock = toLock(row as LockRow);
		if (!lock) continue;
		if (isLockAlive(lock, now)) {
			if (!alive) alive = lock;
		} else {
			await db.delete(LOCKS_TABLE, lock.id).catch(() => undefined);
		}
	}
	return alive;
}

/**
 * Adquiere el lock. Si ya es del usuario lo renueva; si es de otro usuario
 * falla con `LockConflictError` salvo `takeOver: true`, que lo transfiere
 * (R3.1, R3.4, R5.2).
 */
export async function acquireLock(
	db: DatabaseAdapter,
	args: AcquireLockArgs,
): Promise<DocumentLock> {
	const user = lockUserId(args.user);
	if (user === null) throw new Error('lockDocuments requiere un usuario autenticado');

	const clock = args.clock ?? realClock;
	const duration = args.duration ?? DEFAULT_LOCK_DURATION;
	const now = clock.now();
	const existing = await getLock(db, args, { clock });

	if (existing) {
		if (existing.user === user) {
			const renewed = await db.update(LOCKS_TABLE, existing.id, { expiresAt: expiresAtFrom(now, duration) });
			return toLock(renewed) ?? { ...existing, expiresAt: expiresAtFrom(now, duration) };
		}
		if (!args.takeOver) throw new LockConflictError(existing, messageWithOwner(existing));
		const taken = await db.update(LOCKS_TABLE, existing.id, {
			user,
			lockedAt: now.toISOString(),
			expiresAt: expiresAtFrom(now, duration),
		});
		return toLock(taken) ?? { ...existing, user, lockedAt: now.toISOString(), expiresAt: expiresAtFrom(now, duration) };
	}

	const created = await db.create(LOCKS_TABLE, {
		slug: args.slug,
		docId: args.docId === undefined || args.docId === null ? null : String(args.docId),
		user,
		lockedAt: now.toISOString(),
		expiresAt: expiresAtFrom(now, duration),
	});
	const lock = toLock(created);
	if (lock) return lock;
	// El adapter puede no devolver la fila creada (contrato lo permite en
	// implementaciones antiguas): se relee y, si hay carrera, se reevalúa.
	const raced = await getLock(db, args, { clock });
	if (!raced) throw new Error('No se pudo adquirir el lock');
	if (raced.user === user) return raced;
	if (!args.takeOver) throw new LockConflictError(raced, messageWithOwner(raced));
	const taken = await db.update(LOCKS_TABLE, raced.id, {
		user,
		lockedAt: now.toISOString(),
		expiresAt: expiresAtFrom(now, duration),
	});
	return toLock(taken) ?? { ...raced, user, expiresAt: expiresAtFrom(now, duration) };
}

/**
 * Estado que la vista SSR resuelve antes de hidratar la isla (R3.4/R5.1).
 * Con `lockDocuments: false` devuelve `enabled: false` y ni consulta la tabla.
 */
export async function resolveLockState(
	db: DatabaseAdapter,
	owner: { slug: string; lockDocuments?: LockDocumentsOption } | undefined,
	docId: string | number | null,
	user: Record<string, unknown> | null,
): Promise<DocumentLockState> {
	if (!owner || normalizeLockDocuments(owner) === null) {
		return { enabled: false, lock: null, ownedByMe: false };
	}
	const lock = await getLock(db, { slug: owner.slug, docId });
	const current = lockUserId(user);
	return {
		enabled: true,
		lock,
		ownedByMe: Boolean(lock && current !== null && lock.user === current),
	};
}

/** Renueva el lock del usuario; `null` si ya expiró o fue liberado. */
export async function renewLock(
	db: DatabaseAdapter,
	args: AcquireLockArgs,
): Promise<DocumentLock | null> {
	const user = lockUserId(args.user);
	if (user === null) throw new Error('lockDocuments requiere un usuario autenticado');
	const clock = args.clock ?? realClock;
	const duration = args.duration ?? DEFAULT_LOCK_DURATION;
	const now = clock.now();
	const existing = await getLock(db, args, { clock });
	if (!existing) return null;
	if (existing.user !== user) throw new LockConflictError(existing, messageWithOwner(existing));
	const renewed = await db.update(LOCKS_TABLE, existing.id, { expiresAt: expiresAtFrom(now, duration) });
	return toLock(renewed) ?? { ...existing, expiresAt: expiresAtFrom(now, duration) };
}

/** Libera el lock solo si pertenece al usuario; `false` si no existe o es ajeno. */
export async function releaseLock(
	db: DatabaseAdapter,
	args: LockOperationArgs,
): Promise<boolean> {
	const user = lockUserId(args.user);
	if (user === null) return false;
	const existing = await getLock(db, args, { clock: args.clock });
	if (!existing || existing.user !== user) return false;
	await db.delete(LOCKS_TABLE, existing.id);
	return true;
}

/**
 * Comprueba un lock antes de una escritura de la Local API (R4.2). Devuelve
 * `false` cuando no hay bloqueo que aplicar (default `overrideLock: true`).
 */
export function shouldEnforceLock(options: { overrideLock?: boolean }): boolean {
	return options.overrideLock === false;
}

/** Duración efectiva (segundos) para una colección/global. */
export function durationForOwner(owner: { lockDocuments?: import('./locks/config').LockDocumentsOption } | undefined): number {
	return lockDurationFor(owner);
}
