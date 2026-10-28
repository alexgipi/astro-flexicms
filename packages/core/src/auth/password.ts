import bcrypt from 'bcryptjs';
import type { FlexiCmsConfig } from '../flexi/types';

/** Hash bcryptjs autodescriptivo (`$2b$...`, sal embebida) — desviación de Payload (B2). */
export async function hashPassword(password: string): Promise<string> {
	return bcrypt.hash(password, 10);
}

export async function verifyPassword(password: string, hash: string | null | undefined): Promise<boolean> {
	if (typeof password !== 'string' || typeof hash !== 'string' || hash === '') return false;
	try {
		return await bcrypt.compare(password, hash);
	} catch {
		return false;
	}
}

/** Último recurso: env `FLEXICMS_SECRET` (A3). */
export function getSecret(config: FlexiCmsConfig): string {
	return config.secret ?? process.env.FLEXICMS_SECRET ?? '';
}

/**
 * Indica si el usuario está bloqueado en el instante `now` (B4, C1).
 * `lockUntil` es un timestamp (ms) o fecha legible (`Date` o string de pg).
 */
export function isLocked(lockUntil: unknown, now = Date.now()): boolean {
	if (!lockUntil) return false;
	let time: number;
	if (lockUntil instanceof Date) {
		time = lockUntil.getTime();
	} else if (typeof lockUntil === 'number') {
		time = lockUntil;
	} else {
		time = new Date(String(lockUntil)).getTime();
	}
	if (!Number.isFinite(time)) return false;
	return time > now;
}

/** Devuelve el timestamp de bloqueo (ms) tras un fallo, o `null` si no se bloquea. */
export function computeLockUntil(
	maxLoginAttempts: number,
	lockTime: number,
	loginAttempts: number,
	now = Date.now(),
): number | null {
	if (maxLoginAttempts <= 0) return null;
	if (loginAttempts >= maxLoginAttempts) return now + lockTime;
	return null;
}