import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * S3 — detección del gestor de paquetes (lockfile → `packageManager` → user
 * agent) y allowlist estricta del comando de instalación: nunca se ejecutan
 * comandos arbitrarios ni se pasan flags del usuario al gestor.
 */

export type PackageManagerName = 'pnpm' | 'npm' | 'yarn' | 'bun';

export interface PackageManagerDetection {
	name: PackageManagerName;
	/** Cómo se detectó (se muestra en el resumen). */
	reason: 'lockfile' | 'packageManager' | 'user-agent' | 'default';
}

const LOCKFILES: ReadonlyArray<readonly [PackageManagerName, string]> = [
	['pnpm', 'pnpm-lock.yaml'],
	['yarn', 'yarn.lock'],
	['bun', 'bun.lockb'],
	['bun', 'bun.lock'],
	['npm', 'package-lock.json'],
];

const MANAGERS = new Set<PackageManagerName>(['pnpm', 'npm', 'yarn', 'bun']);

function managerFromSpecifier(value: string): PackageManagerName | undefined {
	const match = /^([a-z-]+)/.exec(value.trim());
	const name = match?.[1];
	return name !== undefined && MANAGERS.has(name as PackageManagerName)
		? (name as PackageManagerName)
		: undefined;
}

/**
 * Detecta el gestor del proyecto: primero el lockfile, luego el campo
 * `packageManager`, luego el user agent (`npm_config_user_agent`) y, si no
 * hay nada, npm como default universal.
 */
export function detectPackageManager(
	cwd: string,
	options: { userAgent?: string } = {},
): PackageManagerDetection {
	for (const [name, lockfile] of LOCKFILES) {
		if (existsSync(path.join(cwd, lockfile))) return { name, reason: 'lockfile' };
	}
	const pkgPath = path.join(cwd, 'package.json');
	if (existsSync(pkgPath)) {
		try {
			const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { packageManager?: unknown };
			if (typeof pkg.packageManager === 'string') {
				const name = managerFromSpecifier(pkg.packageManager);
				if (name) return { name, reason: 'packageManager' };
			}
		} catch {
			// package.json inválido: la detección del proyecto ya reporta el error.
		}
	}
	const userAgent = options.userAgent ?? process.env.npm_config_user_agent;
	if (typeof userAgent === 'string' && userAgent.length > 0) {
		const name = managerFromSpecifier(userAgent);
		if (name) return { name, reason: 'user-agent' };
	}
	return { name: 'npm', reason: 'default' };
}

/** Único comando permitido por gestor (S3: allowlist, sin flags del usuario). */
export function installCommand(name: PackageManagerName): string[] {
	switch (name) {
		case 'pnpm':
			return ['pnpm', 'install'];
		case 'npm':
			return ['npm', 'install', '--legacy-peer-deps'];
		case 'yarn':
			return ['yarn'];
		case 'bun':
			return ['bun', 'install'];
	}
}
