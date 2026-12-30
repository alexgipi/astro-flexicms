/**
 * Utilidades semánticas mínimas, sin dependencias: comparación con reglas de
 * prerelease (D3), detección de canal (D2) y satisfacción del rango
 * `engines.node` del manifiesto (S1).
 */

/** Versión semántica parseada. */
export interface ParsedVersion {
	major: number;
	minor: number;
	patch: number;
	/** Identificadores de prerelease (`null` si es estable). */
	prerelease: string[] | null;
}

const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;

/** Parsea `x.y.z` o `x.y.z-pre`; devuelve `null` si no es semántica. */
export function parseVersion(version: string): ParsedVersion | null {
	const match = SEMVER_RE.exec(version.trim());
	if (!match) return null;
	return {
		major: Number(match[1]),
		minor: Number(match[2]),
		patch: Number(match[3]),
		prerelease: match[4] === undefined ? null : match[4].split('.'),
	};
}

function comparePrerelease(a: string[], b: string[]): number {
	// semver: identificador a identificador — numéricos en orden numérico,
	// alfanuméricos en orden ASCII, numérico < alfanumérico; a mayor conjunto
	// de identificadores, mayor precedencia.
	const length = Math.max(a.length, b.length);
	for (let i = 0; i < length; i++) {
		const left = a[i];
		const right = b[i];
		if (left === undefined) return -1;
		if (right === undefined) return 1;
		const leftNumeric = /^\d+$/.test(left);
		const rightNumeric = /^\d+$/.test(right);
		if (leftNumeric && rightNumeric) {
			const diff = Number(left) - Number(right);
			if (diff !== 0) return diff < 0 ? -1 : 1;
		} else if (leftNumeric !== rightNumeric) {
			return leftNumeric ? -1 : 1;
		} else if (left !== right) {
			return left < right ? -1 : 1;
		}
	}
	return 0;
}

/**
 * Compara dos versiones semánticas (`-1`/`0`/`1`). Reglas de prerelease de
 * semver: `0.1.0-beta.3 < 0.1.0-beta.10 < 0.1.0`.
 */
export function compareVersions(a: string, b: string): number {
	const left = parseVersion(a);
	const right = parseVersion(b);
	if (!left) throw new Error(`Versión no semántica: "${a}"`);
	if (!right) throw new Error(`Versión no semántica: "${b}"`);
	for (const key of ['major', 'minor', 'patch'] as const) {
		if (left[key] !== right[key]) return left[key] < right[key] ? -1 : 1;
	}
	if (left.prerelease === null && right.prerelease === null) return 0;
	if (left.prerelease === null) return 1;
	if (right.prerelease === null) return -1;
	return comparePrerelease(left.prerelease, right.prerelease);
}

/** ¿Es una versión prerelease (canal `beta` por defecto, D2)? */
export function isPrerelease(version: string): boolean {
	const parsed = parseVersion(version);
	return parsed !== null && parsed.prerelease !== null;
}

/**
 * Extrae la versión exacta de un specifier de dependencia (`1.2.3`,
 * `^1.2.3`, `~1.2.3-beta.1`…). Devuelve `null` para specs no informativos
 * (`workspace:*`, `file:`, `link:`, `github:`, `latest`…) — usada por la
 * detección de la versión actual (D3).
 */
export function extractExactVersion(spec: string): string | null {
	const cleaned = spec.trim().replace(/^[\^~><=]*\s*/, '');
	const match = /^(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/.exec(cleaned);
	return match ? (match[1] as string) : null;
}

/** La mayor de una lista de versiones semánticas. */
export function maxVersion(versions: readonly string[]): string {
	if (versions.length === 0) throw new Error('maxVersion requiere al menos una versión');
	return versions.reduce((max, version) => (compareVersions(version, max) > 0 ? version : max));
}

/** Rango de `engines.node` soportado (solo `>=` y `>`, como el manifiesto). */
export interface NodeRange {
	operator: '>=' | '>';
	major: number;
	minor: number;
	patch: number;
}

const NODE_RANGE_RE = /^(>=|>)\s*(\d+)\.(\d+)\.(\d+)$/;

/** Parsea un rango `>=22.23.4` / `>22.12.0`; `null` si no está soportado. */
export function parseNodeRange(range: string): NodeRange | null {
	const match = NODE_RANGE_RE.exec(range.trim());
	if (!match) return null;
	return {
		operator: match[1] as NodeRange['operator'],
		major: Number(match[2]),
		minor: Number(match[3]),
		patch: Number(match[4]),
	};
}

/**
 * S1 — ¿la versión actual de Node cumple el rango del manifiesto? Tolerante
 * con sufijos de build de Node (`24.0.0-nightly...`, `v` inicial).
 */
export function nodeSatisfies(current: string, range: string): boolean {
	const parsedRange = parseNodeRange(range);
	if (!parsedRange) throw new Error(`Rango de Node no soportado: "${range}" (solo ">=" o ">")`);
	const currentCore = /^v?(\d+)\.(\d+)\.(\d+)/.exec(current.trim());
	if (!currentCore) throw new Error(`Versión de Node no reconocida: "${current}"`);
	const currentNumbers = {
		major: Number(currentCore[1]),
		minor: Number(currentCore[2]),
		patch: Number(currentCore[3]),
	};
	for (const key of ['major', 'minor', 'patch'] as const) {
		if (currentNumbers[key] !== parsedRange[key]) {
			return currentNumbers[key] > parsedRange[key];
		}
	}
	return parsedRange.operator === '>=';
}
