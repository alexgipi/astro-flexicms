import { DEP_GROUPS } from './detect';
import type { DependencyGroup } from './detect';
import type { CompatibilityEntry } from './manifest';

/**
 * T1–T5 — transformación pura del `package.json` del proyecto:
 * `appPackageJson + entrada del manifiesto → nuevoPackageJson`.
 *
 * La base es siempre el `package.json` actual (nunca el de un template); solo
 * se actualizan claves gestionadas y todo lo demás se conserva exactamente,
 * incluido el orden de las claves (T1/T3). Es idempotente (T5): aplicar la
 * transformación a su propio resultado no produce cambios.
 */

/** `package.json` como objeto plano. */
export type PackageJson = Record<string, unknown>;

export type TransformChangeKind = 'dependency' | 'engine' | 'script';

/** Un cambio propuesto sobre el `package.json`. */
export interface TransformChange {
	kind: TransformChangeKind;
	/** Grupo de dependencias (solo `kind: "dependency"`). */
	group?: DependencyGroup;
	/** Nombre de la dependencia, `"node"` (engines) o `"flexicms"` (script). */
	name: string;
	/** Valor anterior (`""` cuando se añade). */
	from: string;
	/** Valor nuevo. */
	to: string;
}

export interface TransformResult {
	/** `package.json` resultante (clon profundo; el original no se muta). */
	pkg: PackageJson;
	changes: TransformChange[];
	/** Avisos no bloqueantes (p. ej. `@astrojs/*` extra del usuario, T3). */
	warnings: string[];
	/** `true` cuando no hay cambios (segunda corrida, T5). */
	alreadyUpToDate: boolean;
}

const FLEXICMS_SCRIPT = 'flexicms';
const FLEXICMS_CLI = '@flexicms/cli';
const MANAGED_ASTRO_DEPS = new Set(['astro', '@astrojs/node', '@astrojs/svelte']);

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Calcula el `package.json` actualizado al stack de `entry`:
 *
 * - T2a: toda dependencia `@flexicms/*` (cualquier grupo) → `entry.version`.
 * - T2b: toda dependencia `@tiptap/*` (incluidas extensiones del usuario) → `entry.stack.tiptap`.
 * - T2c: `astro`, `@astrojs/node` y `@astrojs/svelte` si existen → versiones del manifiesto.
 * - T2d: `engines.node` → `entry.stack.node`.
 * - T4: el script `flexicms` se añade solo si `@flexicms/cli` está presente y falta; nunca se sobrescribe.
 * - T3: dependencias ajenas, grupos no gestionados, scripts propios y campos
 *   desconocidos se conservan; los `@astrojs/*` extra solo generan aviso.
 */
export function transformAppPackageJson(appPkg: PackageJson, entry: CompatibilityEntry): TransformResult {
	// T1: clon profundo sobre la base actual; mutar claves existentes conserva
	// el orden y las claves nuevas se añaden al final de su objeto.
	const pkg = structuredClone(appPkg) as PackageJson;
	const changes: TransformChange[] = [];
	const warnings: string[] = [];
	const stack = entry.stack;

	const hasFlexicmsCLI = DEP_GROUPS.some((group) => {
		const deps = appPkg[group];
		return isRecord(deps) && Object.prototype.hasOwnProperty.call(deps, FLEXICMS_CLI);
	});

	const extraAstroDeps = new Set<string>();
	for (const group of DEP_GROUPS) {
		const deps = pkg[group];
		if (!isRecord(deps)) continue;
		for (const name of Object.keys(deps)) {
			const current = String(deps[name]);
			let target: string | undefined;
			if (name.startsWith('@flexicms/')) target = entry.version;
			else if (name.startsWith('@tiptap/')) target = stack.tiptap;
			else if (MANAGED_ASTRO_DEPS.has(name)) {
				target = name === 'astro' ? stack.astro : (stack[name as '@astrojs/node' | '@astrojs/svelte']);
			} else if (name.startsWith('@astrojs/')) {
				// T3: otros adaptadores/integraciones del usuario no se tocan.
				extraAstroDeps.add(name);
				continue;
			}
			if (target === undefined || current === target) continue;
			deps[name] = target;
			changes.push({ kind: 'dependency', group, name, from: current, to: target });
		}
	}
	for (const name of extraAstroDeps) {
		warnings.push(
			`"${name}" no se actualiza automáticamente: revisa su compatibilidad con Astro ${stack.astro}.`,
		);
	}

	// T2d: `engines.node` al del manifiesto (se añade si falta).
	const engines = pkg.engines;
	if (isRecord(engines)) {
		const current = typeof engines.node === 'string' ? engines.node : '';
		if (current !== stack.node) {
			engines.node = stack.node;
			changes.push({ kind: 'engine', name: 'node', from: current, to: stack.node });
		}
	} else {
		pkg.engines = { node: stack.node };
		changes.push({ kind: 'engine', name: 'node', from: '', to: stack.node });
	}

	// T4: script `flexicms` solo si el CLI está presente y falta.
	if (hasFlexicmsCLI) {
		const scripts = pkg.scripts;
		if (isRecord(scripts)) {
			if (!Object.prototype.hasOwnProperty.call(scripts, FLEXICMS_SCRIPT)) {
				scripts[FLEXICMS_SCRIPT] = FLEXICMS_SCRIPT;
				changes.push({ kind: 'script', name: FLEXICMS_SCRIPT, from: '', to: FLEXICMS_SCRIPT });
			} else if (scripts[FLEXICMS_SCRIPT] !== FLEXICMS_SCRIPT) {
				warnings.push(
					`El script "flexicms" ya existe ("${String(scripts[FLEXICMS_SCRIPT])}") y no se ha modificado.`,
				);
			}
		} else if (scripts === undefined) {
			pkg.scripts = { [FLEXICMS_SCRIPT]: FLEXICMS_SCRIPT };
			changes.push({ kind: 'script', name: FLEXICMS_SCRIPT, from: '', to: FLEXICMS_SCRIPT });
		}
	}

	return { pkg, changes, warnings, alreadyUpToDate: changes.length === 0 };
}
