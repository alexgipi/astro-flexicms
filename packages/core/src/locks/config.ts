import type { LockDocumentsConfig } from '../flexi/types';

/**
 * admin/locked-documents/spec R1.2: el lock está habilitado por defecto con
 * `duration: 300` segundos (5 minutos), igual que en la referencia de Payload.
 */
export const DEFAULT_LOCK_DURATION = 300;

export type LockDocumentsOption = boolean | LockDocumentsConfig;

export interface EffectiveLockConfig {
	duration: number;
}

/**
 * Resuelve la config efectiva de locking para una colección/global sin mutar
 * la config de usuario (patrón `normalizeAuth` de `auth/fields.ts`). Devuelve
 * `null` cuando `lockDocuments: false`.
 */
export function normalizeLockDocuments(
	owner: { lockDocuments?: LockDocumentsOption } | undefined,
): EffectiveLockConfig | null {
	const raw = owner?.lockDocuments;
	if (raw === false) return null;
	if (raw === true || raw === undefined || raw === null) return { duration: DEFAULT_LOCK_DURATION };
	if (typeof raw === 'object') {
		return { duration: raw.duration ?? DEFAULT_LOCK_DURATION };
	}
	// Valores inválidos los rechaza `validateLockDocuments` en `defineConfig`;
	// aquí se degradan al default para no romper el runtime.
	return { duration: DEFAULT_LOCK_DURATION };
}

export function isLockDocumentsEnabled(owner: { lockDocuments?: LockDocumentsOption } | undefined): boolean {
	return normalizeLockDocuments(owner) !== null;
}

export function lockDurationFor(owner: { lockDocuments?: LockDocumentsOption } | undefined): number {
	return normalizeLockDocuments(owner)?.duration ?? DEFAULT_LOCK_DURATION;
}

/**
 * admin/locked-documents/spec R1.3: `duration` se expresa en segundos y debe
 * ser un entero > 0. Se valida desde `validateConfig` (que `ensureSchema`
 * ejecuta al inicializar) — `defineConfig` solo compone plugins en FlexiCMS.
 */
export function validateLockDocuments(label: string, value: unknown, errors: string[]): void {
	if (value === undefined || typeof value === 'boolean') return;
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		errors.push(`${label}.lockDocuments debe ser boolean o un objeto con 'duration'`);
		return;
	}
	const duration = (value as { duration?: unknown }).duration;
	if (duration !== undefined && (!Number.isSafeInteger(duration) || (duration as number) <= 0)) {
		errors.push(`${label}.lockDocuments.duration debe ser un entero > 0 (segundos)`);
	}
}
