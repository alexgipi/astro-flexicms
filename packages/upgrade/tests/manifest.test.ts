import { describe, expect, it } from 'vitest';
import {
	getCompatibilityEntry,
	latestCompatibilityEntry,
	loadCompatibilityManifest,
	parseCompatibilityManifest,
	supportedVersions,
} from '../src/manifest';

/**
 * Q1 (parte) — manifiesto de compatibilidad embebido (M1–M4, spec
 * `specs/distribution/upgrade/`). El seed se corresponde con los stacks de
 * los tags `v0.1.0-beta.3/4/5` del repo.
 */

const FULL_STACK = {
	node: '>=22.23.4',
	astro: '7.5.4',
	'@astrojs/node': '11.2.3',
	'@astrojs/svelte': '9.1.7',
	tiptap: '3.35.3',
};

describe('manifiesto de compatibilidad (M1–M4)', () => {
	it('M2: carga el manifiesto embebido con el seed beta.3–beta.5 (y entradas posteriores)', () => {
		const manifest = loadCompatibilityManifest();
		const versions = supportedVersions(manifest);
		expect(versions.slice(0, 3)).toEqual([
			'0.1.0-beta.3',
			'0.1.0-beta.4',
			'0.1.0-beta.5',
		]);
		const beta3 = getCompatibilityEntry(manifest, '0.1.0-beta.3');
		expect(beta3.stack).toEqual({
			node: '>=22.12.0',
			astro: '7.3.1',
			'@astrojs/node': '11.1.5',
			'@astrojs/svelte': '9.0.1',
			tiptap: '3.31.3',
		});
		const beta5 = getCompatibilityEntry(manifest, '0.1.0-beta.5');
		expect(beta5.stack.node).toBe('>=22.23.4');
		expect(beta5.stack.astro).toBe('7.5.4');
		expect(beta5.stack.tiptap).toBe('3.35.3');
		expect(latestCompatibilityEntry(manifest).version).toBe(versions.at(-1));
	});

	it('M4: un target sin entrada falla con la lista de versiones soportadas', () => {
		const manifest = loadCompatibilityManifest();
		expect(() => getCompatibilityEntry(manifest, '0.1.0-beta.99')).toThrow(
			/0\.1\.0-beta\.3, 0\.1\.0-beta\.4, 0\.1\.0-beta\.5/,
		);
	});

	it('M3: admite notes/manualSteps opcionales por versión', () => {
		const manifest = parseCompatibilityManifest({
			versions: [
				{
					version: '1.0.0',
					stack: FULL_STACK,
					notes: ['Nota informativa'],
					manualSteps: ['Paso manual'],
				},
			],
		});
		const entry = getCompatibilityEntry(manifest, '1.0.0');
		expect(entry.notes).toEqual(['Nota informativa']);
		expect(entry.manualSteps).toEqual(['Paso manual']);
		expect(latestCompatibilityEntry(manifest).version).toBe('1.0.0');
	});

	it('M1: rechaza manifiestos inválidos con errores explícitos', () => {
		expect(() => parseCompatibilityManifest({})).toThrow(/versions/);
		expect(() => parseCompatibilityManifest({ versions: [] })).toThrow(/al menos una entrada/);
		expect(() => parseCompatibilityManifest({ versions: [{ version: '1.0.0' }] })).toThrow(/stack/);
		expect(() =>
			parseCompatibilityManifest({
				versions: [{ version: 'no-semver', stack: FULL_STACK }],
			}),
		).toThrow(/semántica/);
		expect(() =>
			parseCompatibilityManifest({
				versions: [{ version: '1.0.0', stack: { ...FULL_STACK, tiptap: '' } }],
			}),
		).toThrow(/tiptap/);
		expect(() =>
			parseCompatibilityManifest({
				versions: [
					{ version: '1.0.0', stack: FULL_STACK },
					{ version: '1.0.0', stack: FULL_STACK },
				],
			}),
		).toThrow(/duplicada/);
		expect(() =>
			parseCompatibilityManifest({
				versions: [{ version: '1.0.0', stack: FULL_STACK, notes: 'no-array' }],
			}),
		).toThrow(/notes/);
	});
});
