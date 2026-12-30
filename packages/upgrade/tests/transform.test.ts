import { describe, expect, it } from 'vitest';
import type { CompatibilityEntry } from '../src/manifest';
import { transformAppPackageJson, type PackageJson, type TransformChange } from '../src/transform';
import { detectFormat, serializePackageJson } from '../src/format';

/**
 * Q1 — tests de la función pura `appPackageJson + manifiesto → nuevoPackageJson`
 * (T1–T5, spec `specs/distribution/upgrade/`): conservación de deps/scripts
 * extra del usuario, actualización solo de claves gestionadas, Tiptap de
 * usuario alineado, `engines.node`, script `flexicms` solo si falta el CLI,
 * idempotencia y formato preservado.
 */

const BETA5: CompatibilityEntry = {
	version: '0.1.0-beta.5',
	stack: {
		node: '>=22.23.4',
		astro: '7.5.4',
		'@astrojs/node': '11.2.3',
		'@astrojs/svelte': '9.1.7',
		tiptap: '3.35.3',
	},
};

/** App beta.3 con dependencias, scripts y campos extra del usuario. */
const APP: PackageJson = {
	name: 'my-app',
	version: '0.0.1',
	private: true,
	type: 'module',
	packageManager: 'pnpm@11.1.3',
	engines: { node: '>=22.12.0' },
	scripts: { dev: 'astro dev', build: 'astro build', 'custom:foo': 'echo foo' },
	dependencies: {
		'@astrojs/mdx': '4.0.0',
		'@astrojs/node': '11.1.5',
		'@astrojs/svelte': '9.0.1',
		'@flexicms/astro': '0.1.0-beta.3',
		'@flexicms/core': '0.1.0-beta.3',
		'@tiptap/core': '3.31.3',
		'@tiptap/extension-underline': '3.31.3',
		'@tiptap/pm': '3.31.3',
		astro: '7.3.1',
		lodash: '^4.17.21',
	},
	devDependencies: {
		'@flexicms/cli': '0.1.0-beta.3',
		'@types/node': '^26.4.1',
	},
	optionalDependencies: { sharp: '^0.35.4' },
	allowScripts: { esbuild: true },
};

function changesOf(changes: readonly TransformChange[], name: string): TransformChange | undefined {
	return changes.find((change) => change.name === name);
}

describe('transformAppPackageJson (T1–T5)', () => {
	it('T2: actualiza solo las claves gestionadas (@flexicms/*, @tiptap/*, astro, adaptadores, engines.node)', () => {
		const { pkg, changes } = transformAppPackageJson(APP, BETA5);
		expect(pkg.dependencies).toEqual({
			'@astrojs/mdx': '4.0.0',
			'@astrojs/node': '11.2.3',
			'@astrojs/svelte': '9.1.7',
			'@flexicms/astro': '0.1.0-beta.5',
			'@flexicms/core': '0.1.0-beta.5',
			'@tiptap/core': '3.35.3',
			'@tiptap/extension-underline': '3.35.3',
			'@tiptap/pm': '3.35.3',
			astro: '7.5.4',
			lodash: '^4.17.21',
		});
		expect(pkg.devDependencies).toEqual({
			'@flexicms/cli': '0.1.0-beta.5',
			'@types/node': '^26.4.1',
		});
		expect(pkg.optionalDependencies).toEqual({ sharp: '^0.35.4' });
		expect((pkg.engines as Record<string, string>).node).toBe('>=22.23.4');
		expect(changesOf(changes, 'astro')).toMatchObject({ from: '7.3.1', to: '7.5.4', group: 'dependencies' });
		expect(changesOf(changes, '@flexicms/cli')).toMatchObject({ group: 'devDependencies' });
		expect(changesOf(changes, '@tiptap/extension-underline')).toMatchObject({ from: '3.31.3', to: '3.35.3' });
		expect(changesOf(changes, 'node')).toMatchObject({ kind: 'engine', from: '>=22.12.0', to: '>=22.23.4' });
	});

	it('T1/T3: conserva deps ajenas, scripts propios, campos desconocidos y el orden de las claves', () => {
		const { pkg } = transformAppPackageJson(APP, BETA5);
		expect(Object.keys(pkg)).toEqual(Object.keys(APP));
		expect(Object.keys(pkg.dependencies as Record<string, unknown>)).toEqual(
			Object.keys(APP.dependencies as Record<string, unknown>),
		);
		expect(pkg.packageManager).toBe('pnpm@11.1.3');
		expect(pkg.allowScripts).toEqual({ esbuild: true });
		expect(pkg.name).toBe('my-app');
		expect(pkg.version).toBe('0.0.1');
		expect(pkg.private).toBe(true);
		// T4: el script flexicms se añade al final del objeto scripts.
		expect(Object.keys(pkg.scripts as Record<string, unknown>)).toEqual([
			'dev',
			'build',
			'custom:foo',
			'flexicms',
		]);
		expect(pkg.scripts).toEqual({
			dev: 'astro dev',
			build: 'astro build',
			'custom:foo': 'echo foo',
			flexicms: 'flexicms',
		});
	});

	it('T3: avisa de los @astrojs/* extra del usuario sin tocarlos', () => {
		const { pkg, warnings } = transformAppPackageJson(APP, BETA5);
		expect((pkg.dependencies as Record<string, string>)['@astrojs/mdx']).toBe('4.0.0');
		expect(warnings.some((warning) => warning.includes('@astrojs/mdx'))).toBe(true);
		expect(warnings.some((warning) => warning.includes('Astro 7.5.4'))).toBe(true);
	});

	it('T4: nunca sobrescribe un script flexicms existente', () => {
		const app = structuredClone(APP);
		(app.scripts as Record<string, string>).flexicms = 'tsx packages/cli/src/cli.ts';
		const { pkg, changes, warnings } = transformAppPackageJson(app, BETA5);
		expect((pkg.scripts as Record<string, string>).flexicms).toBe('tsx packages/cli/src/cli.ts');
		expect(changesOf(changes, 'flexicms')).toBeUndefined();
		expect(warnings.some((warning) => warning.includes('no se ha modificado'))).toBe(true);
	});

	it('T4: no añade el script flexicms si @flexicms/cli no está presente', () => {
		const app = structuredClone(APP);
		delete (app.devDependencies as Record<string, string>)['@flexicms/cli'];
		const { pkg, changes } = transformAppPackageJson(app, BETA5);
		expect(pkg.scripts).toEqual({ dev: 'astro dev', build: 'astro build', 'custom:foo': 'echo foo' });
		expect(changesOf(changes, 'flexicms')).toBeUndefined();
	});

	it('T2d: añade engines.node cuando falta (app manual sin engines)', () => {
		const app: PackageJson = {
			name: 'manual-app',
			private: true,
			dependencies: { '@flexicms/core': '0.1.0-beta.4' },
		};
		const { pkg, changes } = transformAppPackageJson(app, BETA5);
		expect((pkg.dependencies as Record<string, string>)['@flexicms/core']).toBe('0.1.0-beta.5');
		expect(pkg.engines).toEqual({ node: '>=22.23.4' });
		expect(Object.keys(pkg).at(-1)).toBe('engines');
		expect(changesOf(changes, 'node')).toMatchObject({ kind: 'engine', from: '' });
	});

	it('T5: es idempotente — la segunda pasada no produce cambios', () => {
		const first = transformAppPackageJson(APP, BETA5);
		const second = transformAppPackageJson(first.pkg, BETA5);
		expect(second.changes).toEqual([]);
		expect(second.alreadyUpToDate).toBe(true);
		expect(second.pkg).toEqual(first.pkg);
		expect(second.warnings).toEqual(first.warnings);
	});

	it('una app ya actualizada reporta alreadyUpToDate', () => {
		const app = transformAppPackageJson(APP, BETA5).pkg;
		expect(transformAppPackageJson(app, BETA5).alreadyUpToDate).toBe(true);
	});
});

describe('formato del package.json (S4)', () => {
	it('detecta indentación, EOL y newline final, y serializa idéntico', () => {
		const raw = `${JSON.stringify(APP, null, 2)}\n`;
		const format = detectFormat(raw);
		expect(format).toEqual({ indent: 2, eol: '\n', trailingNewline: true });
		expect(serializePackageJson(APP, format)).toBe(raw);
	});

	it('soporta 4 espacios sin newline final', () => {
		const raw = JSON.stringify(APP, null, 4);
		const format = detectFormat(raw);
		expect(format.indent).toBe(4);
		expect(format.trailingNewline).toBe(false);
		expect(serializePackageJson(APP, format)).toBe(raw);
	});

	it('soporta tabs y CRLF', () => {
		const rawTab = JSON.stringify(APP, null, '\t');
		expect(detectFormat(rawTab).indent).toBe('\t');
		expect(serializePackageJson(APP, detectFormat(rawTab))).toBe(rawTab);

		const rawCrlf = `${JSON.stringify(APP, null, 2)}\n`.replaceAll('\n', '\r\n');
		const formatCrlf = detectFormat(rawCrlf);
		expect(formatCrlf.eol).toBe('\r\n');
		expect(serializePackageJson(APP, formatCrlf)).toBe(rawCrlf);
	});

	it('cae al formato por defecto con ficheros sin pistas (minificados)', () => {
		const format = detectFormat(JSON.stringify(APP));
		expect(format.indent).toBe(2);
		expect(format.eol).toBe('\n');
	});
});
