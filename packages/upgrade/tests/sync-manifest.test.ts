import { describe, expect, it } from 'vitest';
import {
	appendEntry,
	computeStack,
	serializeManifest,
} from '../../../scripts/sync-compatibility-manifest.mjs';

/**
 * Q1 (parte) — sincronización automática del manifiesto en el versionado
 * (`scripts/sync-compatibility-manifest.mjs`, I3 de
 * `specs/distribution/upgrade/`): el stack se deriva del root `package.json` y
 * la entrada se appendea de forma idempotente.
 */

const ROOT_PKG = {
	engines: { node: '>=22.23.4' },
	dependencies: {
		astro: '7.5.4',
		'@astrojs/node': '11.2.3',
		'@astrojs/svelte': '9.1.7',
		'@tiptap/core': '3.35.3',
		'@tiptap/extension-heading': '3.35.3',
		'@tiptap/pm': '3.35.3',
		'@tiptap/starter-kit': '3.35.3',
	},
};

const EXPECTED_STACK = {
	node: '>=22.23.4',
	astro: '7.5.4',
	'@astrojs/node': '11.2.3',
	'@astrojs/svelte': '9.1.7',
	tiptap: '3.35.3',
};

describe('sync-compatibility-manifest (I3)', () => {
	it('deriva el stack desde el root package.json (node, astro, adaptadores y pin común de tiptap)', () => {
		expect(computeStack(ROOT_PKG)).toEqual(EXPECTED_STACK);
	});

	it('acepta los @tiptap/* repartidos entre dependencies y devDependencies si comparten pin', () => {
		const pkg = {
			engines: { node: '>=22.23.4' },
			dependencies: {
				astro: '7.5.4',
				'@astrojs/node': '11.2.3',
				'@astrojs/svelte': '9.1.7',
				'@tiptap/core': '3.35.3',
			},
			devDependencies: { '@tiptap/pm': '3.35.3' },
		};
		expect(computeStack(pkg).tiptap).toBe('3.35.3');
	});

	it('falla con mensajes explícitos ante un root package.json inválido', () => {
		expect(() => computeStack({ dependencies: ROOT_PKG.dependencies })).toThrow(/engines\.node/);
		expect(() =>
			computeStack({ ...ROOT_PKG, dependencies: { ...ROOT_PKG.dependencies, astro: '^7.5.4' } }),
		).toThrow(/exact version/);
		expect(() =>
			computeStack({
				...ROOT_PKG,
				dependencies: { ...ROOT_PKG.dependencies, '@astrojs/node': undefined },
			}),
		).toThrow(/@astrojs\/node/);
		expect(() =>
			computeStack({ ...ROOT_PKG, dependencies: { astro: '7.5.4' } }),
		).toThrow(/@tiptap/);
	});

	it('falla si los @tiptap/* del root no comparten pin (drift)', () => {
		expect(() =>
			computeStack({
				...ROOT_PKG,
				dependencies: { ...ROOT_PKG.dependencies, '@tiptap/pm': '3.31.3' },
			}),
		).toThrow(/share one exact version.*@tiptap\/core@3\.35\.3.*@tiptap\/pm@3\.31\.3/);
	});

	it('appendea la entrada preservando las previas (append-only)', () => {
		const existing = {
			versions: [
				{ version: '0.1.0-beta.5', stack: EXPECTED_STACK },
				{ version: '0.1.0-beta.6', stack: EXPECTED_STACK, notes: ['nota'] },
			],
		};
		const { manifest, changed } = appendEntry(existing, '0.1.0-beta.7', EXPECTED_STACK);
		expect(changed).toBe(true);
		expect(manifest.versions).toHaveLength(3);
		expect(manifest.versions.slice(0, 2)).toEqual(existing.versions);
		expect(manifest.versions.at(-1)).toEqual({ version: '0.1.0-beta.7', stack: EXPECTED_STACK });
	});

	it('es idempotente: si la versión ya tiene entrada no duplica ni modifica nada', () => {
		const existing = { versions: [{ version: '0.1.0-beta.6', stack: EXPECTED_STACK }] };
		const { manifest, changed } = appendEntry(existing, '0.1.0-beta.6', {
			...EXPECTED_STACK,
			astro: '9.9.9',
		});
		expect(changed).toBe(false);
		expect(manifest).toBe(existing);
	});

	it('rechaza manifiestos sin versions y versiones no semver', () => {
		expect(() => appendEntry({}, '0.1.0-beta.6', EXPECTED_STACK)).toThrow(/versions/);
		expect(() => appendEntry({ versions: [] }, 'no-semver', EXPECTED_STACK)).toThrow(/Invalid version/);
	});

	it('serializa con indentación de tabs y newline final (roundtrip JSON)', () => {
		const manifest = { versions: [{ version: '0.1.0-beta.6', stack: EXPECTED_STACK }] };
		const serialized = serializeManifest(manifest);
		expect(serialized).toBe(JSON.stringify(manifest, null, '\t') + '\n');
		expect(serialized).toContain('\n\t"versions": [\n\t\t{');
		expect(JSON.parse(serialized)).toEqual(manifest);
	});
});
