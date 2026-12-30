import type { DependencyGroup } from './detect';
import type { TransformChange } from './transform';

/**
 * S2 — diff legible de los cambios propuestos sobre el `package.json`,
 * agrupado por sección (grupos de dependencias, `engines`, `scripts`).
 */

const SECTION_ORDER: ReadonlyArray<DependencyGroup | 'engines' | 'scripts'> = [
	'dependencies',
	'devDependencies',
	'peerDependencies',
	'optionalDependencies',
	'engines',
	'scripts',
];

function sectionOf(change: TransformChange): DependencyGroup | 'engines' | 'scripts' {
	if (change.kind === 'dependency') return change.group ?? 'dependencies';
	return change.kind === 'engine' ? 'engines' : 'scripts';
}

/** Líneas del diff (vacío cuando no hay cambios). */
export function renderDiff(changes: readonly TransformChange[]): string[] {
	if (changes.length === 0) return [];
	const bySection = new Map<DependencyGroup | 'engines' | 'scripts', TransformChange[]>();
	for (const change of changes) {
		const section = sectionOf(change);
		const list = bySection.get(section);
		if (list) list.push(change);
		else bySection.set(section, [change]);
	}
	const nameWidth = Math.max(...changes.map((change) => change.name.length)) + 2;
	const lines: string[] = [];
	for (const section of SECTION_ORDER) {
		const list = bySection.get(section);
		if (!list) continue;
		lines.push(`${section}:`);
		for (const change of list) {
			const name = change.name.padEnd(nameWidth);
			lines.push(
				change.from === ''
					? `  ${name}→ ${change.to}  (añadido)`
					: `  ${name}${change.from} → ${change.to}`,
			);
		}
	}
	return lines;
}
