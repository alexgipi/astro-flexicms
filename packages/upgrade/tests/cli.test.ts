import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
	parseUpgradeArgs,
	runUpgradeCLI,
	USAGE,
	type UpgradeIO,
	type UpgradeOptions,
} from '../src/index';
import {
	parseCompatibilityManifest,
	type CompatibilityManifest,
	type DistTagsFetcher,
} from '../src/index';

/**
 * Q2 — CLI con fixtures reales en directorios temporales y runner/IO/fetcher
 * inyectables (spec `specs/distribution/upgrade/`): --dry-run, --yes, error
 * sin proyecto FlexiCMS, app manual sin script flexicms, target inexistente
 * y preflight de Node fallido.
 */

interface RecorderIO {
	io: UpgradeIO;
	lines: string[];
	errors: string[];
}

function makeIO(): RecorderIO {
	const lines: string[] = [];
	const errors: string[] = [];
	return {
		io: {
			print: (message: string) => void lines.push(message),
			error: (message: string) => void errors.push(message),
		},
		lines,
		errors,
	};
}

const DIST_TAGS_BETA5: DistTagsFetcher = async (packageName) => {
	if (packageName !== '@flexicms/core') throw new Error(`Fetcher inesperado: ${packageName}`);
	return { beta: '0.1.0-beta.5', latest: '0.1.0-beta.0' };
};

interface InstallCall {
	command: readonly string[];
	cwd: string;
}

function makeRunner() {
	const calls: InstallCall[] = [];
	const runInstall = async (command: readonly string[], options: { cwd: string }): Promise<void> => {
		calls.push({ command, cwd: options.cwd });
	};
	return { calls, runInstall };
}

/** App beta.3 estilo template con extras del usuario. */
const BETA3_APP = {
	name: 'my-app',
	version: '0.0.1',
	private: true,
	type: 'module',
	packageManager: 'pnpm@11.1.3',
	engines: { node: '>=22.12.0' },
	scripts: { dev: 'astro dev', build: 'astro build', 'custom:foo': 'echo foo' },
	dependencies: {
		'@astrojs/node': '11.1.5',
		'@astrojs/svelte': '9.0.1',
		'@flexicms/astro': '0.1.0-beta.3',
		'@flexicms/cli': '0.1.0-beta.3',
		'@flexicms/core': '0.1.0-beta.3',
		'@tiptap/core': '3.31.3',
		'@tiptap/extension-underline': '3.31.3',
		astro: '7.3.1',
		lodash: '^4.17.21',
	},
	devDependencies: { '@types/node': '^26.4.1' },
	optionalDependencies: { sharp: '^0.35.4' },
};

async function makeAppDir(
	pkg: Record<string, unknown>,
	files: Record<string, string> = {},
): Promise<string> {
	const dir = await mkdtemp(path.join(tmpdir(), 'flexicms-upgrade-cli-'));
	await writeFile(path.join(dir, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`);
	await writeFile(path.join(dir, 'pnpm-lock.yaml'), '');
	for (const [name, contents] of Object.entries(files)) {
		await mkdir(path.dirname(path.join(dir, name)), { recursive: true });
		await writeFile(path.join(dir, name), contents);
	}
	return dir;
}

async function readPkg(dir: string): Promise<Record<string, unknown>> {
	return JSON.parse(await readFile(path.join(dir, 'package.json'), 'utf8')) as Record<string, unknown>;
}

const MANIFEST = parseCompatibilityManifest({
	versions: [
		{
			version: '0.1.0-beta.3',
			stack: { node: '>=22.12.0', astro: '7.3.1', '@astrojs/node': '11.1.5', '@astrojs/svelte': '9.0.1', tiptap: '3.31.3' },
		},
		{
			version: '0.1.0-beta.4',
			stack: { node: '>=22.23.4', astro: '7.5.4', '@astrojs/node': '11.2.3', '@astrojs/svelte': '9.1.7', tiptap: '3.31.3' },
		},
		{
			version: '0.1.0-beta.5',
			stack: { node: '>=22.23.4', astro: '7.5.4', '@astrojs/node': '11.2.3', '@astrojs/svelte': '9.1.7', tiptap: '3.35.3' },
			notes: ['Stack coordinado beta.5.'],
		},
	],
});

function baseOptions(cwd: string, overrides: Partial<UpgradeOptions> = {}): UpgradeOptions {
	return {
		cwd,
		io: overrides.io,
		confirm: overrides.confirm,
		fetchDistTags: overrides.fetchDistTags ?? DIST_TAGS_BETA5,
		runInstall: overrides.runInstall,
		nodeVersion: overrides.nodeVersion ?? '22.23.4',
		interactive: overrides.interactive ?? false,
		manifest: overrides.manifest ?? MANIFEST,
	};
}

const dirs: string[] = [];

afterEach(async () => {
	while (dirs.length > 0) {
		const dir = dirs.pop();
		if (dir) await rm(dir, { recursive: true, force: true });
	}
});

describe('parseUpgradeArgs', () => {
	it('parsea los flags documentados', () => {
		expect(parseUpgradeArgs(['--tag', 'beta'])).toMatchObject({ tag: 'beta' });
		expect(parseUpgradeArgs(['--version', '0.1.0-beta.5'])).toMatchObject({ version: '0.1.0-beta.5' });
		expect(parseUpgradeArgs(['--dry-run', '-y', '-h'])).toMatchObject({
			dryRun: true,
			yes: true,
			help: true,
		});
	});

	it('rechaza flags desconocidos, valores ausentes y combinaciones inválidas', () => {
		expect(() => parseUpgradeArgs(['--wat'])).toThrow(/desconocido/);
		expect(() => parseUpgradeArgs(['--tag'])).toThrow(/requiere un valor/);
		expect(() => parseUpgradeArgs(['--tag', '--dry-run'])).toThrow(/requiere un valor/);
		expect(() => parseUpgradeArgs(['--tag', 'beta', '--version', '1.0.0'])).toThrow(/excluyentes/);
		expect(() => parseUpgradeArgs(['extra'])).toThrow(/inesperado/);
	});
});

describe('runUpgradeCLI (Q2)', () => {
	it('--help muestra el uso y sale 0', async () => {
		const { io, lines } = makeIO();
		const code = await runUpgradeCLI(['--help'], { io });
		expect(code).toBe(0);
		expect(lines.join('\n')).toContain('--dry-run');
		expect(lines.join('\n')).toBe(USAGE);
	});

	it('--yes aplica el stack beta.5, escribe con formato preservado e instala con el gestor detectado', async () => {
		const dir = await makeAppDir(BETA3_APP);
		dirs.push(dir);
		const { io, lines } = makeIO();
		const runner = makeRunner();
		const code = await runUpgradeCLI(['--yes'], baseOptions(dir, { io, runInstall: runner.runInstall }));
		expect(code).toBe(0);

		const pkg = await readPkg(dir);
		expect(pkg.dependencies).toMatchObject({
			'@flexicms/astro': '0.1.0-beta.5',
			'@flexicms/cli': '0.1.0-beta.5',
			'@flexicms/core': '0.1.0-beta.5',
			'@tiptap/core': '3.35.3',
			'@tiptap/extension-underline': '3.35.3',
			astro: '7.5.4',
			'@astrojs/node': '11.2.3',
			'@astrojs/svelte': '9.1.7',
			lodash: '^4.17.21',
		});
		expect((pkg.engines as Record<string, string>).node).toBe('>=22.23.4');
		expect((pkg.scripts as Record<string, string>).flexicms).toBe('flexicms');
		expect((pkg.scripts as Record<string, string>)['custom:foo']).toBe('echo foo');
		expect(pkg.packageManager).toBe('pnpm@11.1.3');

		const raw = await readFile(path.join(dir, 'package.json'), 'utf8');
		expect(raw).toBe(`${JSON.stringify(pkg, null, 2)}\n`);

		expect(runner.calls).toEqual([{ command: ['pnpm', 'install'], cwd: dir }]);
		const output = lines.join('\n');
		expect(output).toContain('migrate:status');
		expect(output).toContain('Stack coordinado beta.5.');
	});

	it('--dry-run muestra el diff sin escribir ni instalar', async () => {
		const dir = await makeAppDir(BETA3_APP);
		dirs.push(dir);
		const before = await readFile(path.join(dir, 'package.json'), 'utf8');
		const { io, lines } = makeIO();
		const runner = makeRunner();
		const code = await runUpgradeCLI(
			['--dry-run'],
			baseOptions(dir, { io: io, runInstall: runner.runInstall }),
		);
		expect(code).toBe(0);
		expect(await readFile(path.join(dir, 'package.json'), 'utf8')).toBe(before);
		expect(runner.calls).toEqual([]);
		const output = lines.join('\n');
		expect(output).toContain('@flexicms/astro');
		expect(output).toContain('7.3.1 → 7.5.4');
		expect(output).toContain('(dry-run)');
	});

	it('falla con error claro cuando el directorio no es un proyecto FlexiCMS (D1)', async () => {
		const dir = await makeAppDir({ name: 'plain-app', private: true });
		dirs.push(dir);
		const { io, errors } = makeIO();
		const code = await runUpgradeCLI(['--yes'], baseOptions(dir, { io }));
		expect(code).toBe(1);
		expect(errors.join('\n')).toContain('no parece un proyecto FlexiCMS');
	});

	it('detecta el proyecto por flexicms.config.ts aunque no haya dependencias @flexicms/*', async () => {
		const dir = await makeAppDir(
			{ name: 'cfg-app', private: true },
			{ 'flexicms.config.ts': 'export default {};\n' },
		);
		dirs.push(dir);
		const { io } = makeIO();
		const runner = makeRunner();
		const code = await runUpgradeCLI(['--yes'], baseOptions(dir, { io, runInstall: runner.runInstall }));
		expect(code).toBe(0);
		const pkg = await readPkg(dir);
		expect(pkg.engines).toEqual({ node: '>=22.23.4' });
	});

	it('M4: un --version sin entrada en el manifiesto falla con las versiones soportadas y sin tocar nada', async () => {
		const dir = await makeAppDir(BETA3_APP);
		dirs.push(dir);
		const before = await readFile(path.join(dir, 'package.json'), 'utf8');
		const { io, errors } = makeIO();
		const code = await runUpgradeCLI(['--version', '0.1.0-beta.99'], baseOptions(dir, { io }));
		expect(code).toBe(1);
		expect(errors.join('\n')).toContain('0.1.0-beta.3, 0.1.0-beta.4, 0.1.0-beta.5');
		expect(await readFile(path.join(dir, 'package.json'), 'utf8')).toBe(before);
	});

	it('S1: aborta por preflight de Node sin modificar nada', async () => {
		const dir = await makeAppDir(BETA3_APP);
		dirs.push(dir);
		const before = await readFile(path.join(dir, 'package.json'), 'utf8');
		const { io, errors } = makeIO();
		const runner = makeRunner();
		const code = await runUpgradeCLI(
			['--yes'],
			baseOptions(dir, { io, nodeVersion: '22.12.0', runInstall: runner.runInstall }),
		);
		expect(code).toBe(1);
		expect(errors.join('\n')).toContain('22.12.0');
		expect(errors.join('\n')).toContain('>=22.23.4');
		expect(await readFile(path.join(dir, 'package.json'), 'utf8')).toBe(before);
		expect(runner.calls).toEqual([]);
	});

	it('app manual con @flexicms/cli pero sin script flexicms: se añade el script (T4)', async () => {
		const dir = await makeAppDir({
			name: 'manual-app',
			private: true,
			dependencies: { '@flexicms/core': '0.1.0-beta.3', '@flexicms/cli': '0.1.0-beta.3' },
		});
		dirs.push(dir);
		const { io } = makeIO();
		const runner = makeRunner();
		const code = await runUpgradeCLI(['--yes'], baseOptions(dir, { io, runInstall: runner.runInstall }));
		expect(code).toBe(0);
		const pkg = await readPkg(dir);
		expect((pkg.scripts as Record<string, string>).flexicms).toBe('flexicms');
		expect((pkg.dependencies as Record<string, string>)['@flexicms/core']).toBe('0.1.0-beta.5');
	});

	it('D3: avisa cuando hay versiones @flexicms/* mezcladas y usa la mayor como actual', async () => {
		const dir = await makeAppDir({
			...BETA3_APP,
			dependencies: { ...BETA3_APP.dependencies, '@flexicms/astro': '0.1.0-beta.4' },
		});
		dirs.push(dir);
		const { io, errors } = makeIO();
		const code = await runUpgradeCLI(['--dry-run'], baseOptions(dir, { io }));
		expect(code).toBe(0);
		expect(errors.join('\n')).toContain('mezcladas');
		expect(errors.join('\n')).toContain('0.1.0-beta.3, 0.1.0-beta.4');
	});

	it('D2: la versión actual prerelease resuelve el canal beta por defecto', async () => {
		const dir = await makeAppDir(BETA3_APP);
		dirs.push(dir);
		const requested: string[] = [];
		const fetcher: DistTagsFetcher = async (packageName) => {
			requested.push(packageName);
			return { beta: '0.1.0-beta.5' };
		};
		const { io, lines } = makeIO();
		const code = await runUpgradeCLI(['--dry-run'], baseOptions(dir, { io, fetchDistTags: fetcher }));
		expect(code).toBe(0);
		expect(requested).toEqual(['@flexicms/core']);
		expect(lines.join('\n')).toContain('canal "beta"');
	});

	it('D2: la versión actual estable resuelve el canal latest', async () => {
		const manifest: CompatibilityManifest = parseCompatibilityManifest({
			versions: [
				...MANIFEST.versions,
				{
					version: '1.0.0',
					stack: { node: '>=22.23.4', astro: '8.0.0', '@astrojs/node': '12.0.0', '@astrojs/svelte': '10.0.0', tiptap: '3.40.0' },
				},
				{
					version: '1.0.1',
					stack: { node: '>=22.23.4', astro: '8.0.1', '@astrojs/node': '12.0.0', '@astrojs/svelte': '10.0.0', tiptap: '3.40.0' },
				},
			],
		});
		const dir = await makeAppDir({
			...BETA3_APP,
			dependencies: { ...BETA3_APP.dependencies, '@flexicms/core': '1.0.0', '@flexicms/astro': '1.0.0', '@flexicms/cli': '1.0.0' },
		});
		dirs.push(dir);
		const fetcher: DistTagsFetcher = async () => ({ beta: '0.1.0-beta.5', latest: '1.0.1' });
		const { io, lines } = makeIO();
		const code = await runUpgradeCLI(['--dry-run'], baseOptions(dir, { io, fetchDistTags: fetcher, manifest }));
		expect(code).toBe(0);
		expect(lines.join('\n')).toContain('canal "latest"');
		expect(lines.join('\n')).toContain('FlexiCMS 1.0.1');
	});

	it('M4: un canal que resuelve a una versión sin entrada en el manifiesto falla', async () => {
		const dir = await makeAppDir(BETA3_APP);
		dirs.push(dir);
		const fetcher: DistTagsFetcher = async () => ({ beta: '0.1.0-beta.5', next: '9.9.9' });
		const { io, errors } = makeIO();
		const code = await runUpgradeCLI(['--tag', 'next'], baseOptions(dir, { io, fetchDistTags: fetcher }));
		expect(code).toBe(1);
		expect(errors.join('\n')).toContain('no tiene entrada');
		expect(errors.join('\n')).toContain('0.1.0-beta.3, 0.1.0-beta.4, 0.1.0-beta.5');
	});

	it('sin registry sugiere --version con la última versión del manifiesto', async () => {
		const dir = await makeAppDir(BETA3_APP);
		dirs.push(dir);
		const fetcher: DistTagsFetcher = async () => {
			throw new Error('sin red');
		};
		const { io, errors } = makeIO();
		const code = await runUpgradeCLI(['--dry-run'], baseOptions(dir, { io, fetchDistTags: fetcher }));
		expect(code).toBe(1);
		expect(errors.join('\n')).toContain('sin red');
		expect(errors.join('\n')).toContain('--version 0.1.0-beta.5');
	});

	it('D3: dependencias workspace:* no determinan versión actual y avisa (canal beta)', async () => {
		const dir = await makeAppDir({
			...BETA3_APP,
			dependencies: {
				...BETA3_APP.dependencies,
				'@flexicms/core': 'workspace:*',
				'@flexicms/astro': 'workspace:*',
				'@flexicms/cli': 'workspace:*',
			},
		});
		dirs.push(dir);
		const { io, errors } = makeIO();
		const code = await runUpgradeCLI(['--dry-run'], baseOptions(dir, { io }));
		expect(code).toBe(0);
		expect(errors.join('\n')).toContain('No se pudo determinar la versión actual');
	});

	it('S2: confirmación declinada no escribe ni instala', async () => {
		const dir = await makeAppDir(BETA3_APP);
		dirs.push(dir);
		const before = await readFile(path.join(dir, 'package.json'), 'utf8');
		const { io, lines } = makeIO();
		const runner = makeRunner();
		const code = await runUpgradeCLI(
			[],
			baseOptions(dir, {
				io,
				runInstall: runner.runInstall,
				interactive: true,
				confirm: async () => false,
			}),
		);
		expect(code).toBe(0);
		expect(lines.join('\n')).toContain('Cancelado');
		expect(await readFile(path.join(dir, 'package.json'), 'utf8')).toBe(before);
		expect(runner.calls).toEqual([]);
	});

	it('S2: sin TTY y sin --yes aborta antes de escribir', async () => {
		const dir = await makeAppDir(BETA3_APP);
		dirs.push(dir);
		const before = await readFile(path.join(dir, 'package.json'), 'utf8');
		const { io, errors } = makeIO();
		const code = await runUpgradeCLI([], baseOptions(dir, { io, interactive: false }));
		expect(code).toBe(1);
		expect(errors.join('\n')).toContain('--yes');
		expect(await readFile(path.join(dir, 'package.json'), 'utf8')).toBe(before);
	});

	it('S3: si la instalación falla, package.json queda actualizado y se sugiere el comando manual', async () => {
		const dir = await makeAppDir(BETA3_APP);
		dirs.push(dir);
		const { io, errors } = makeIO();
		const runInstall = async (): Promise<void> => {
			throw new Error('ENOTFOUND registry');
		};
		const code = await runUpgradeCLI(['--yes'], baseOptions(dir, { io, runInstall }));
		expect(code).toBe(1);
		expect(errors.join('\n')).toContain('ENOTFOUND');
		expect(errors.join('\n')).toContain('"pnpm install" manualmente');
		const pkg = await readPkg(dir);
		expect((pkg.dependencies as Record<string, string>)['@flexicms/core']).toBe('0.1.0-beta.5');
	});

	it('T5: segunda corrida sobre el proyecto actualizado no hace nada', async () => {
		const dir = await makeAppDir(BETA3_APP);
		dirs.push(dir);
		const runner = makeRunner();
		const first = await runUpgradeCLI(['--yes'], baseOptions(dir, { runInstall: runner.runInstall }));
		expect(first).toBe(0);
		const afterFirst = await readFile(path.join(dir, 'package.json'), 'utf8');
		const installsAfterFirst = runner.calls.length;

		const { io, lines } = makeIO();
		const second = await runUpgradeCLI(
			['--yes'],
			baseOptions(dir, { io, runInstall: runner.runInstall }),
		);
		expect(second).toBe(0);
		expect(lines.join('\n')).toContain('nada que hacer');
		expect(await readFile(path.join(dir, 'package.json'), 'utf8')).toBe(afterFirst);
		expect(runner.calls.length).toBe(installsAfterFirst);
	});

	it('usa la allowlist del gestor detectado por lockfile (yarn)', async () => {
		const dir = await makeAppDir(BETA3_APP);
		dirs.push(dir);
		await rm(path.join(dir, 'pnpm-lock.yaml'));
		await writeFile(path.join(dir, 'yarn.lock'), '');
		const runner = makeRunner();
		const code = await runUpgradeCLI(['--yes'], baseOptions(dir, { runInstall: runner.runInstall }));
		expect(code).toBe(0);
		expect(runner.calls).toEqual([{ command: ['yarn'], cwd: dir }]);
	});
});
