import { randomBytes, scrypt as scryptCallback, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import { createRequire } from 'node:module';
import bcrypt from 'bcryptjs';
import type { Algorithm as Argon2Algorithm, ParsedHashOptions } from '@node-rs/argon2';
import type {
	Collection,
	FlexiCmsConfig,
	PasswordHashingAlgorithm,
	PasswordHashingConfig,
} from '../flexi/types';

/** `@node-rs/argon2` expone Algorithm como const enum ambiental; con verbatimModuleSyntax usamos el valor numérico. */
const ARGON2ID_ALGORITHM = 2 as Argon2Algorithm;

interface Argon2Bindings {
	hash(
		password: string | Uint8Array,
		options?: {
			algorithm?: Argon2Algorithm;
			memoryCost?: number;
			timeCost?: number;
			parallelism?: number;
		},
	): Promise<string>;
	verify(hashed: string | Uint8Array, password: string | Uint8Array): Promise<boolean>;
	parseOptions(hashed: string | Uint8Array): ParsedHashOptions;
}

let argon2Bindings: Argon2Bindings | undefined;

/**
 * Carga `@node-rs/argon2` de forma perezosa (solo si se usa Argon2id) y sin
 * import estático del binario nativo: el default bcrypt no necesita el addon y
 * los bundlers SSR (Vite) no intentan empaquetar el `.node`.
 */
function getArgon2(): Argon2Bindings {
	if (!argon2Bindings) {
		const require = createRequire(import.meta.url);
		argon2Bindings = require('@node-rs/argon2') as Argon2Bindings;
	}
	return argon2Bindings;
}

/** Default bcrypt cost: higher than the historical 10 while staying pure-JS friendly. */
export const DEFAULT_BCRYPT_COST = 12;
/** OWASP minimum for Argon2id: 19 MiB, 2 passes, 1 lane. */
export const DEFAULT_ARGON2ID_MEMORY_COST = 19456;
export const DEFAULT_ARGON2ID_TIME_COST = 2;
export const DEFAULT_ARGON2ID_PARALLELISM = 1;
/** scrypt defaults: N=2^15, r=8, p=1 (~32 MiB per hash). */
export const DEFAULT_SCRYPT_COST = 32768;
export const DEFAULT_SCRYPT_BLOCK_SIZE = 8;
export const DEFAULT_SCRYPT_PARALLELISM = 1;

const SCRYPT_SALT_BYTES = 16;
const DEFAULT_SCRYPT_KEY_LENGTH = 64;
const SCRYPT_MIN_MAXMEM = 32 * 1024 * 1024;

function scryptAsync(
	password: string,
	salt: Buffer,
	keylen: number,
	options: ScryptOptions,
): Promise<Buffer> {
	return new Promise((resolve, reject) => {
		scryptCallback(password, salt, keylen, options, (err, derivedKey) => {
			if (err) reject(err);
			else resolve(derivedKey);
		});
	});
}

export type ResolvedPasswordHashing =
	| { algorithm: 'bcrypt'; cost: number }
	| { algorithm: 'argon2id'; memoryCost: number; timeCost: number; parallelism: number }
	| {
			algorithm: 'scrypt';
			cost: number;
			blockSize: number;
			parallelism: number;
			maxmem: number;
	  };

function scryptRequiredMaxmem(cost: number, blockSize: number): number {
	return 128 * cost * blockSize;
}

function isResolvedPasswordHashing(
	value: PasswordHashingConfig | ResolvedPasswordHashing,
): value is ResolvedPasswordHashing {
	if (value.algorithm === 'bcrypt') return typeof (value as { cost?: unknown }).cost === 'number';
	if (value.algorithm === 'argon2id') return typeof (value as { memoryCost?: unknown }).memoryCost === 'number';
	if (value.algorithm === 'scrypt') return typeof (value as { blockSize?: unknown }).blockSize === 'number';
	return false;
}

/**
 * Resuelve la política efectiva: override de colección sobre config global,
 * con defaults seguros por algoritmo.
 */
export function resolvePasswordHashing(
	globalConfig?: PasswordHashingConfig,
	override?: PasswordHashingConfig,
): ResolvedPasswordHashing {
	const algorithm: PasswordHashingAlgorithm =
		override?.algorithm ?? globalConfig?.algorithm ?? 'bcrypt';
	const bcryptOptions = { ...(globalConfig?.bcrypt ?? {}), ...(override?.bcrypt ?? {}) };
	const argon2Options = { ...(globalConfig?.argon2id ?? {}), ...(override?.argon2id ?? {}) };
	const scryptOptions = { ...(globalConfig?.scrypt ?? {}), ...(override?.scrypt ?? {}) };

	switch (algorithm) {
		case 'bcrypt':
			return { algorithm: 'bcrypt', cost: bcryptOptions.cost ?? DEFAULT_BCRYPT_COST };
		case 'argon2id':
			return {
				algorithm: 'argon2id',
				memoryCost: argon2Options.memoryCost ?? DEFAULT_ARGON2ID_MEMORY_COST,
				timeCost: argon2Options.timeCost ?? DEFAULT_ARGON2ID_TIME_COST,
				parallelism: argon2Options.parallelism ?? DEFAULT_ARGON2ID_PARALLELISM,
			};
		case 'scrypt': {
			const cost = scryptOptions.cost ?? DEFAULT_SCRYPT_COST;
			const blockSize = scryptOptions.blockSize ?? DEFAULT_SCRYPT_BLOCK_SIZE;
			const parallelism = scryptOptions.parallelism ?? DEFAULT_SCRYPT_PARALLELISM;
			const maxmem =
				scryptOptions.maxmem ??
				Math.max(SCRYPT_MIN_MAXMEM, scryptRequiredMaxmem(cost, blockSize) * 2);
			return { algorithm: 'scrypt', cost, blockSize, parallelism, maxmem };
		}
		default:
			throw new Error(`Unsupported password hashing algorithm: '${String(algorithm)}'`);
	}
}

/** Política efectiva de una colección: `auth.passwordHashing` sobre `config.passwordHashing`. */
export function resolveCollectionPasswordHashing(
	collection: Collection,
	config?: Pick<FlexiCmsConfig, 'passwordHashing'>,
): ResolvedPasswordHashing {
	const auth = collection.auth;
	const override = typeof auth === 'object' && auth !== null ? auth.passwordHashing : undefined;
	return resolvePasswordHashing(config?.passwordHashing, override);
}

/**
 * Hash autodescriptivo en un único campo `password`:
 * - bcrypt: `$2b$<cost>$<salt+hash>`
 * - Argon2id: PHC `$argon2id$v=19$m=...,t=...,p=...$<salt>$<hash>`
 * - scrypt: `scrypt$<N>$<r>$<p>$<salt b64url>$<hash b64url>`
 */
export async function hashPassword(
	password: string,
	config?: PasswordHashingConfig | ResolvedPasswordHashing,
): Promise<string> {
	const resolved = config
		? isResolvedPasswordHashing(config)
			? config
			: resolvePasswordHashing(config)
		: resolvePasswordHashing();

	switch (resolved.algorithm) {
		case 'bcrypt':
			return bcrypt.hash(password, resolved.cost);
		case 'argon2id':
			return getArgon2().hash(password, {
				algorithm: ARGON2ID_ALGORITHM,
				memoryCost: resolved.memoryCost,
				timeCost: resolved.timeCost,
				parallelism: resolved.parallelism,
			});
		case 'scrypt': {
			const salt = randomBytes(SCRYPT_SALT_BYTES);
			const derived = await scryptAsync(password, salt, DEFAULT_SCRYPT_KEY_LENGTH, {
				N: resolved.cost,
				r: resolved.blockSize,
				p: resolved.parallelism,
				maxmem: resolved.maxmem,
			});
			return [
				'scrypt',
				resolved.cost,
				resolved.blockSize,
				resolved.parallelism,
				salt.toString('base64url'),
				derived.toString('base64url'),
			].join('$');
		}
	}
}

/** Verifica una contraseña contra cualquier formato soportado (detección por prefijo). */
export async function verifyPassword(password: string, hash: string | null | undefined): Promise<boolean> {
	if (typeof password !== 'string' || typeof hash !== 'string' || hash === '') return false;
	try {
		if (hash.startsWith('$2a$') || hash.startsWith('$2b$') || hash.startsWith('$2y$')) {
			return await bcrypt.compare(password, hash);
		}
		if (hash.startsWith('$argon2id$')) {
			return await getArgon2().verify(hash, password);
		}
		if (hash.startsWith('scrypt$')) {
			return await verifyScrypt(password, hash);
		}
		return false;
	} catch {
		return false;
	}
}

async function verifyScrypt(password: string, stored: string): Promise<boolean> {
	const parts = stored.split('$');
	if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
	const cost = Number(parts[1]);
	const blockSize = Number(parts[2]);
	const parallelism = Number(parts[3]);
	if (
		!Number.isInteger(cost) || cost < 1024 || cost > 1_048_576 || (cost & (cost - 1)) !== 0 ||
		!Number.isInteger(blockSize) || blockSize < 1 || blockSize > 64 ||
		!Number.isInteger(parallelism) || parallelism < 1 || parallelism > 64
	) {
		return false;
	}
	const salt = Buffer.from(parts[4], 'base64url');
	const expected = Buffer.from(parts[5], 'base64url');
	if (salt.length === 0 || expected.length === 0 || expected.length > 128) return false;
	const derived = await scryptAsync(password, salt, expected.length, {
		N: cost,
		r: blockSize,
		p: parallelism,
		maxmem: Math.max(SCRYPT_MIN_MAXMEM, scryptRequiredMaxmem(cost, blockSize) * 2),
	});
	return derived.length === expected.length && timingSafeEqual(derived, expected);
}

/**
 * `true` si el hash almacenado no cumple la política vigente (distinto algoritmo
 * o parámetros) y conviene rehashearlo tras un login correcto.
 */
export function needsPasswordRehash(
	hash: string | null | undefined,
	policy: ResolvedPasswordHashing,
): boolean {
	if (typeof hash !== 'string' || hash === '') return true;

	if (policy.algorithm === 'bcrypt') {
		const match = /^\$2[aby]\$(\d{2})\$/.exec(hash);
		return !match || Number(match[1]) !== policy.cost;
	}

	if (policy.algorithm === 'argon2id') {
		if (!hash.startsWith('$argon2id$')) return true;
		try {
			const parsed = getArgon2().parseOptions(hash);
			return (
				parsed.algorithm !== ARGON2ID_ALGORITHM ||
				parsed.memoryCost !== policy.memoryCost ||
				parsed.timeCost !== policy.timeCost ||
				parsed.parallelism !== policy.parallelism
			);
		} catch {
			return true;
		}
	}

	if (policy.algorithm === 'scrypt') {
		const parts = hash.split('$');
		if (parts.length !== 6 || parts[0] !== 'scrypt') return true;
		return (
			Number(parts[1]) !== policy.cost ||
			Number(parts[2]) !== policy.blockSize ||
			Number(parts[3]) !== policy.parallelism
		);
	}

	return true;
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
