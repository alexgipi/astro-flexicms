import { spawn } from 'node:child_process';
import { renameSync, writeFileSync } from 'node:fs';
import readline from 'node:readline/promises';

export * from './detect';
export * from './diff';
export * from './format';
export * from './manifest';
export * from './package-manager';
export * from './registry';
export * from './transform';
export * from './versions';

import {
	NotAFlexicmsProjectError,
	detectFlexicmsProject,
	type ProjectDetection,
} from './detect';
import { renderDiff } from './diff';
import { detectFormat, serializePackageJson } from './format';
import {
	getCompatibilityEntry,
	latestCompatibilityEntry,
	loadCompatibilityManifest,
	type CompatibilityEntry,
	type CompatibilityManifest,
} from './manifest';
import { detectPackageManager, installCommand } from './package-manager';
import { npmDistTagsFetcher, resolveChannelVersion, type DistTagsFetcher } from './registry';
import { transformAppPackageJson } from './transform';
import { isPrerelease, nodeSatisfies } from './versions';

/**
 * `@flexicms/upgrade` — actualiza proyectos FlexiCMS existentes (creados con
 * `create-flexicms-app`, con cualquier template o a mano) al stack
 * coordinado de una versión, modificando de forma selectiva el
 * `package.json` del proyecto (spec `specs/distribution/upgrade/`).
 *
 * Toda la lógica vive en esta superficie programática y testeable (P3): el
 * bin `flexicms-upgrade` (`src/cli.ts`) solo pasa `argv` y propaga el código
 * de salida. Se ejecuta desacoplado del CLI del proyecto con
 * `pnpm dlx @flexicms/upgrade@beta` (P2).
 */

export interface UpgradeIO {
	print: (message: string) => void;
	error: (message: string) => void;
}

const defaultIO: UpgradeIO = {
	print: (message) => console.log(message),
	error: (message) => console.error(message),
};

export interface UpgradeFlags {
	/** `--tag <canal>` — dist-tag objetivo (`beta`/`latest`/custom). */
	tag?: string;
	/** `--version <v>` — versión exacta del manifiesto de compatibilidad. */
	version?: string;
	/** `--dry-run` — diff sin escribir ni instalar (S2). */
	dryRun: boolean;
	/** `--yes` — aplica sin confirmación; requerido sin TTY (S2). */
	yes: boolean;
	help: boolean;
}

export const USAGE = [
	'Uso: flexicms-upgrade [flags]   (p. ej. pnpm dlx @flexicms/upgrade@beta)',
	'',
	'Actualiza un proyecto FlexiCMS existente al stack coordinado de una',
	'versión: todas las dependencias @flexicms/*, las @tiptap/*, astro y los',
	'adaptadores @astrojs/node/@astrojs/svelte presentes, engines.node y el',
	'script "flexicms" (solo si @flexicms/cli está instalado). El resto del',
	'package.json se conserva. Nunca toca src/ ni la config; las migraciones',
	'de BD siguen siendo manuales (flexicms migrate:status).',
	'',
	'Flags:',
	'  --tag <canal>      Dist-tag objetivo de @flexicms/core (default: "beta"',
	'                     si la versión actual es prerelease, "latest" si estable)',
	'  --version <v>      Versión exacta del manifiesto de compatibilidad',
	'  --dry-run          Muestra el diff sin escribir ni instalar',
	'  --yes              Aplica sin confirmación (requerido sin TTY)',
	'  --help, -h         Muestra esta ayuda',
].join('\n');

/** Parsea los flags del comando; lanza con mensajes claros ante uso inválido. */
export function parseUpgradeArgs(argv: readonly string[]): UpgradeFlags {
	const flags: UpgradeFlags = { dryRun: false, yes: false, help: false };
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i] as string;
		if (arg === '--help' || arg === '-h') flags.help = true;
		else if (arg === '--dry-run') flags.dryRun = true;
		else if (arg === '--yes' || arg === '-y') flags.yes = true;
		else if (arg === '--tag' || arg === '--version') {
			const value = argv[i + 1];
			if (value === undefined || value.startsWith('--')) {
				throw new Error(`El flag "${arg}" requiere un valor`);
			}
			if (arg === '--tag') flags.tag = value;
			else flags.version = value;
			i++;
		} else if (arg.startsWith('--')) {
			throw new Error(`Flag desconocido: "${arg}"`);
		} else {
			throw new Error(`Argumento inesperado: "${arg}"`);
		}
	}
	if (flags.tag !== undefined && flags.version !== undefined) {
		throw new Error('"--tag" y "--version" son mutuamente excluyentes');
	}
	return flags;
}

export interface UpgradeOptions {
	/** Directorio del proyecto. Default `process.cwd()`. */
	cwd?: string;
	/** IO inyectable (tests); default `console`. */
	io?: UpgradeIO;
	/** Confirmación inyectable (tests); default prompt y/N con TTY (S2). */
	confirm?: (question: string) => Promise<boolean>;
	/** Fetcher de dist-tags inyectable (tests); default registry npm (D2). */
	fetchDistTags?: DistTagsFetcher;
	/** Runner de instalación inyectable (tests); default spawn (S3). */
	runInstall?: (command: readonly string[], options: { cwd: string }) => Promise<void>;
	/** Versión de Node del runtime (tests); default `process.versions.node` (S1). */
	nodeVersion?: string;
	/** Sesión interactiva (tests); default `process.stdin.isTTY` (S2). */
	interactive?: boolean;
	/** Manifiesto de compatibilidad (tests); default el embebido (M1). */
	manifest?: CompatibilityManifest;
}

function isInteractive(): boolean {
	return process.stdin.isTTY === true && process.stdout.isTTY === true;
}

async function ttyConfirm(question: string): Promise<boolean> {
	const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
	try {
		const answer = await rl.question(`${question} `);
		return /^(y|yes|s|si|sí)$/i.test(answer.trim());
	} finally {
		rl.close();
	}
}

/** S4 — escritura atómica: fichero temporal + rename. */
function writePackageJsonAtomically(pkgPath: string, contents: string): void {
	const tmp = `${pkgPath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
	writeFileSync(tmp, contents, 'utf8');
	renameSync(tmp, pkgPath);
}

/** S3 — runner real: spawn del único comando permitido del gestor detectado. */
async function spawnInstall(command: readonly string[], options: { cwd: string }): Promise<void> {
	const [bin, ...args] = command;
	await new Promise<void>((resolve, reject) => {
		const child = spawn(bin!, args, {
			cwd: options.cwd,
			stdio: 'inherit',
			shell: process.platform === 'win32',
		});
		child.on('error', reject);
		child.on('close', (code) => {
			if (code === 0) resolve();
			else reject(new Error(`"${command.join(' ')}" salió con código ${code}`));
		});
	});
}

/** M3 — notas y pasos manuales de la versión al terminar. */
function printReleaseNotes(io: UpgradeIO, entry: CompatibilityEntry): void {
	if (entry.notes && entry.notes.length > 0) {
		io.print('');
		io.print('Notas de la versión:');
		for (const note of entry.notes) io.print(`  - ${note}`);
	}
	if (entry.manualSteps && entry.manualSteps.length > 0) {
		io.print('');
		io.print('Pasos manuales (el upgrade no los aplica automáticamente):');
		for (const step of entry.manualSteps) io.print(`  - ${step}`);
	}
}

/**
 * Pipeline completo del upgrade (programático y testeable): parsea `argv`,
 * detecta el proyecto, resuelve el target, transforma el `package.json`,
 * comprueba Node, muestra el diff, pide confirmación, escribe atómicamente y
 * ejecuta la instalación con el gestor detectado. Devuelve el código de
 * salida; nunca lanza ni toca `process` (lo hace el entry).
 */
export async function runUpgradeCLI(argv: readonly string[], options: UpgradeOptions = {}): Promise<number> {
	const io = options.io ?? defaultIO;
	try {
		const flags = parseUpgradeArgs(argv);
		if (flags.help) {
			io.print(USAGE);
			return 0;
		}

		const manifest = options.manifest ?? loadCompatibilityManifest();
		const cwd = options.cwd ?? process.cwd();

		// D1 — detección del proyecto, sin asumir el template de origen.
		let detection: ProjectDetection;
		try {
			detection = detectFlexicmsProject(cwd);
		} catch (error) {
			if (error instanceof NotAFlexicmsProjectError) {
				io.error(error.message);
				return 1;
			}
			throw error;
		}
		if (detection.currentVersion !== null) {
			io.print(`Versión actual de FlexiCMS: ${detection.currentVersion}`);
		} else {
			io.error(
				'No se pudo determinar la versión actual de FlexiCMS (dependencias sin versión exacta, p. ej. workspace:*); se usará el canal "beta".',
			);
		}
		if (detection.distinctVersions.length > 1) {
			io.error(
				`Aviso: hay versiones @flexicms/* mezcladas (${detection.distinctVersions.join(', ')}); se toma la mayor y el upgrade las alineará.`,
			);
		}

		// D2/M4 — resolución del target.
		let entry: CompatibilityEntry;
		if (flags.version !== undefined) {
			entry = getCompatibilityEntry(manifest, flags.version);
		} else {
			const channel =
				flags.tag ??
				(detection.currentVersion !== null && !isPrerelease(detection.currentVersion) ? 'latest' : 'beta');
			const fetcher = options.fetchDistTags ?? npmDistTagsFetcher;
			io.print(`Resolviendo el canal "${channel}" de @flexicms/core en el registry npm...`);
			let version: string;
			try {
				version = await resolveChannelVersion(channel, fetcher);
			} catch (error) {
				throw new Error(
					`${error instanceof Error ? error.message : String(error)}\nSin registry puedes elegir una versión del manifiesto con --version (p. ej. --version ${latestCompatibilityEntry(manifest).version}).`,
				);
			}
			entry = getCompatibilityEntry(manifest, version);
		}
		io.print(
			`Objetivo: FlexiCMS ${entry.version} (node ${entry.stack.node}, astro ${entry.stack.astro}, @astrojs/node ${entry.stack['@astrojs/node']}, @astrojs/svelte ${entry.stack['@astrojs/svelte']}, tiptap ${entry.stack.tiptap})`,
		);

		// T1–T5 — transformación pura sobre el package.json actual.
		const transform = transformAppPackageJson(detection.pkg, entry);

		// S1 — preflight de Node antes de escribir o instalar nada.
		const nodeVersion = options.nodeVersion ?? process.versions.node;
		if (!nodeSatisfies(nodeVersion, entry.stack.node)) {
			io.error(
				`Node ${nodeVersion} no cumple el engines.node "${entry.stack.node}" del stack ${entry.version}. Actualiza Node y vuelve a ejecutar el upgrade; no se ha modificado nada.`,
			);
			return 1;
		}

		if (transform.alreadyUpToDate) {
			io.print(`El proyecto ya está en el stack de FlexiCMS ${entry.version}: nada que hacer.`);
			printReleaseNotes(io, entry);
			return 0;
		}

		// S2 — diff + confirmación.
		io.print('');
		io.print('Cambios propuestos en package.json:');
		for (const line of renderDiff(transform.changes)) io.print(line);
		for (const warning of transform.warnings) io.error(`Aviso: ${warning}`);

		if (flags.dryRun) {
			io.print('');
			io.print('(dry-run) No se ha modificado package.json ni se ha instalado nada.');
			return 0;
		}

		if (!flags.yes) {
			const interactive = options.interactive ?? isInteractive();
			if (!interactive) {
				io.error(
					'No hay una TTY interactiva disponible: usa --yes para aplicar los cambios (o revisa el diff con --dry-run). No se ha modificado nada.',
				);
				return 1;
			}
			const confirm = options.confirm ?? ttyConfirm;
			const accepted = await confirm('¿Aplicar estos cambios? (y/N)');
			if (!accepted) {
				io.print('Cancelado: no se ha modificado nada.');
				return 0;
			}
		}

		// S4 — escritura atómica conservando el formato del fichero original.
		const format = detectFormat(detection.raw);
		writePackageJsonAtomically(detection.pkgPath, serializePackageJson(transform.pkg, format));
		io.print('');
		io.print(`package.json actualizado a FlexiCMS ${entry.version}.`);

		// S3 — instalación con el gestor detectado (allowlist, sin flags propios).
		const manager = detectPackageManager(cwd);
		const command = installCommand(manager.name);
		io.print('');
		io.print(`Instalando dependencias con "${command.join(' ')}" (gestor detectado por ${manager.reason})...`);
		const runner = options.runInstall ?? spawnInstall;
		try {
			await runner(command, { cwd });
		} catch (error) {
			io.error(`La instalación falló: ${error instanceof Error ? error.message : String(error)}`);
			io.error(
				`package.json ya está actualizado; ejecuta "${command.join(' ')}" manualmente cuando lo resuelvas.`,
			);
			return 1;
		}

		// Resumen (M3 notas + próximos pasos; S5: migraciones manuales).
		io.print('');
		io.print(`FlexiCMS ${entry.version} aplicado.`);
		printReleaseNotes(io, entry);
		io.print('');
		io.print('Pasos siguientes:');
		io.print('  - pnpm dev (o el arranque de tu gestor) y verifica /api/flexicms/health');
		io.print('  - flexicms migrate:status — las migraciones de BD no se ejecutan automáticamente');
		return 0;
	} catch (error) {
		io.error(error instanceof Error ? error.message : String(error));
		return 1;
	}
}
