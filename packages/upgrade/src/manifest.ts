import { readFileSync } from 'node:fs';

/**
 * Manifiesto de compatibilidad embebido (M1–M4, spec
 * `specs/distribution/upgrade/`): versión de FlexiCMS → stack coordinado
 * (`node`, `astro`, `@astrojs/node`, `@astrojs/svelte`, `tiptap`).
 *
 * El manifiesto vive en `src/compatibility.json` (copiado a `dist/` por el
 * build) y se mantiene **append-only**: cada release añade su entrada en el
 * mismo commit de versionado (I3, verificado por `validate:packages`). Nunca
 * se descarga de GitHub ni se infiere de un template: el proyecto puede venir
 * de cualquier template o ser manual.
 */

/** Stack coordinado que define cada entrada del manifiesto. */
export interface CompatibilityStack {
	/** Rango de `engines.node` (p. ej. `>=22.23.4`). */
	node: string;
	/** Versión exacta de `astro`. */
	astro: string;
	/** Versión exacta de `@astrojs/node`. */
	'@astrojs/node': string;
	/** Versión exacta de `@astrojs/svelte`. */
	'@astrojs/svelte': string;
	/** Versión común de **todas** las dependencias `@tiptap/*`. */
	tiptap: string;
}

/** Entrada del manifiesto: versión + stack (+ notas opcionales, M3). */
export interface CompatibilityEntry {
	version: string;
	stack: CompatibilityStack;
	/** Notas informativas de la versión (M3, opcional). */
	notes?: string[];
	/** Cambios de config/código que el bump de versiones no cubre (M3, opcional). */
	manualSteps?: string[];
}

/** Manifiesto completo (`compatibility.json`). */
export interface CompatibilityManifest {
	versions: CompatibilityEntry[];
}

const STACK_KEYS = ['node', 'astro', '@astrojs/node', '@astrojs/svelte', 'tiptap'] as const;

const OPTIONAL_STRING_LISTS = ['notes', 'manualSteps'] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Valida la forma del manifiesto y devuelve las entradas tipadas. Falla con
 * mensajes explícitos (entrada sin `stack`, claves de stack vacías, entradas
 * duplicadas, `notes`/`manualSteps` que no son arrays de strings).
 */
export function parseCompatibilityManifest(data: unknown): CompatibilityManifest {
	if (!isRecord(data) || !Array.isArray(data.versions) || data.versions.length === 0) {
		throw new Error('Manifiesto de compatibilidad inválido: se espera { versions: [...] } con al menos una entrada');
	}
	const seen = new Set<string>();
	const versions: CompatibilityEntry[] = data.versions.map((raw, index) => {
		if (!isRecord(raw)) {
			throw new Error(`Manifiesto de compatibilidad: la entrada #${index + 1} no es un objeto`);
		}
		const { version, stack, notes, manualSteps } = raw;
		if (typeof version !== 'string' || !/^\d+\.\d+\.\d+/.test(version)) {
			throw new Error(`Manifiesto de compatibilidad: la entrada #${index + 1} no declara una "version" semántica`);
		}
		if (seen.has(version)) {
			throw new Error(`Manifiesto de compatibilidad: entrada duplicada "${version}"`);
		}
		seen.add(version);
		if (!isRecord(stack)) {
			throw new Error(`Manifiesto de compatibilidad: "${version}" no declara el objeto "stack"`);
		}
		for (const key of STACK_KEYS) {
			if (typeof stack[key] !== 'string' || (stack[key] as string).length === 0) {
				throw new Error(`Manifiesto de compatibilidad: "${version}".stack."${key}" debe ser un string no vacío`);
			}
		}
		for (const key of OPTIONAL_STRING_LISTS) {
			const value = raw[key];
			if (value === undefined) continue;
			if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
				throw new Error(`Manifiesto de compatibilidad: "${version}"."${key}" debe ser un array de strings`);
			}
		}
		return {
			version,
			stack: {
				node: stack.node as string,
				astro: stack.astro as string,
				'@astrojs/node': stack['@astrojs/node'] as string,
				'@astrojs/svelte': stack['@astrojs/svelte'] as string,
				tiptap: stack.tiptap as string,
			},
			...(Array.isArray(notes) ? { notes: notes as string[] } : {}),
			...(Array.isArray(manualSteps) ? { manualSteps: manualSteps as string[] } : {}),
		};
	});
	return { versions };
}

/**
 * Carga el manifiesto embebido. El JSON vive junto a este módulo (`src/` en
 * desarrollo, `dist/` en el paquete publicado), de modo que la herramienta
 * funciona sin red y desacoplada de cualquier template (M1).
 */
export function loadCompatibilityManifest(): CompatibilityManifest {
	const url = new URL('./compatibility.json', import.meta.url);
	return parseCompatibilityManifest(JSON.parse(readFileSync(url, 'utf8')));
}

/** Versiones con entrada en el manifiesto, en orden de release (append-only). */
export function supportedVersions(manifest: CompatibilityManifest): string[] {
	return manifest.versions.map((entry) => entry.version);
}

/**
 * M4 — entrada de un target concreto. Si la versión no existe, falla con la
 * lista de versiones soportadas para que el usuario elija una válida.
 */
export function getCompatibilityEntry(manifest: CompatibilityManifest, version: string): CompatibilityEntry {
	const entry = manifest.versions.find((candidate) => candidate.version === version);
	if (!entry) {
		throw new Error(
			`La versión "${version}" no tiene entrada en el manifiesto de compatibilidad de @flexicms/upgrade. Versiones soportadas: ${supportedVersions(manifest).join(', ')}`,
		);
	}
	return entry;
}

/** Entrada más reciente del manifiesto (append-only ⇒ la última añadida). */
export function latestCompatibilityEntry(manifest: CompatibilityManifest): CompatibilityEntry {
	const latest = manifest.versions.at(-1);
	if (!latest) throw new Error('Manifiesto de compatibilidad vacío');
	return latest;
}
