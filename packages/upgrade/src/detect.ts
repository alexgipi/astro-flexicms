import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { compareVersions, extractExactVersion, maxVersion, parseVersion } from './versions';

/**
 * Detección de proyecto FlexiCMS (D1) y versión actual (D3). No se asume ni
 * se consulta el template de origen: un proyecto es FlexiCMS si su
 * `package.json` declara cualquier dependencia `@flexicms/*` en cualquier
 * grupo, o si existe `flexicms.config.ts|js|mjs`.
 */

/** Grupos de dependencias donde buscar `@flexicms/*` (D1: cualquier grupo). */
export const DEP_GROUPS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'] as const;

export type DependencyGroup = (typeof DEP_GROUPS)[number];

/** Ficheros de config que marcan un proyecto FlexiCMS (D1). */
export const CONFIG_FILES = ['flexicms.config.ts', 'flexicms.config.js', 'flexicms.config.mjs'] as const;

/** Ocurrencia de una dependencia `@flexicms/*` en un grupo. */
export interface FlexicmsDependency {
	group: DependencyGroup;
	name: string;
	spec: string;
}

/** Resultado de la detección sobre el directorio del proyecto. */
export interface ProjectDetection {
	/** Ruta absoluta del `package.json`. */
	pkgPath: string;
	/** `package.json` parseado (base de la transformación, T1). */
	pkg: Record<string, unknown>;
	/** Texto original del `package.json` (para conservar el formato, S4). */
	raw: string;
	flexicmsDeps: FlexicmsDependency[];
	/**
	 * Mayor versión `@flexicms/*` con versión exacta resoluble (D3); `null`
	 * cuando no se puede determinar (p. ej. solo `workspace:*`).
	 */
	currentVersion: string | null;
	/** Versiones exactas distintas encontradas (aviso de mezcla, D3). */
	distinctVersions: string[];
	/** Existe `flexicms.config.ts|js|mjs`. */
	hasFlexicmsConfig: boolean;
}

/** Error de detección: el directorio no es un proyecto FlexiCMS (D1). */
export class NotAFlexicmsProjectError extends Error {}

/** ¿Es un nombre de dependencia del scope FlexiCMS (`@flexicms/*`)? */
export function isFlexicmsDependencyName(name: string): boolean {
	return name.startsWith('@flexicms/');
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * D1/D3 — detecta el proyecto FlexiCMS en `cwd`. Lanza
 * `NotAFlexicmsProjectError` si no hay dependencias `@flexicms/*` ni fichero
 * de config.
 */
export function detectFlexicmsProject(cwd: string): ProjectDetection {
	const pkgPath = path.join(cwd, 'package.json');
	if (!existsSync(pkgPath)) {
		throw new NotAFlexicmsProjectError(`No se encontró package.json en "${cwd}"`);
	}
	const raw = readFileSync(pkgPath, 'utf8');
	let pkg: Record<string, unknown>;
	try {
		pkg = JSON.parse(raw) as Record<string, unknown>;
	} catch (error) {
		throw new Error(
			`package.json inválido en "${cwd}": ${error instanceof Error ? error.message : String(error)}`,
		);
	}

	const flexicmsDeps: FlexicmsDependency[] = [];
	for (const group of DEP_GROUPS) {
		const deps = pkg[group];
		if (!isRecord(deps)) continue;
		for (const [name, spec] of Object.entries(deps)) {
			if (isFlexicmsDependencyName(name)) {
				flexicmsDeps.push({ group, name, spec: String(spec) });
			}
		}
	}

	const hasFlexicmsConfig = CONFIG_FILES.some((file) => existsSync(path.join(cwd, file)));
	if (flexicmsDeps.length === 0 && !hasFlexicmsConfig) {
		throw new NotAFlexicmsProjectError(
			`"${cwd}" no parece un proyecto FlexiCMS: no hay dependencias @flexicms/* en package.json ni flexicms.config.ts|js. Para crear un proyecto nuevo usa create-flexicms-app.`,
		);
	}

	// D3: versiones exactas informativas; specs como `workspace:*`, `file:` o
	// `github:` no determinan la versión actual.
	const versions = new Set<string>();
	for (const dep of flexicmsDeps) {
		const exact = extractExactVersion(dep.spec);
		if (exact && parseVersion(exact)) versions.add(exact);
	}
	const distinctVersions = [...versions].sort(compareVersions);

	return {
		pkgPath,
		pkg,
		raw,
		flexicmsDeps,
		currentVersion: distinctVersions.length > 0 ? maxVersion(distinctVersions) : null,
		distinctVersions,
		hasFlexicmsConfig,
	};
}
