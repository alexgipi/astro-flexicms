import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { tsImport } from 'tsx/esm/api';
import {
	MIGRATIONS_TABLE,
	appliedInBatch,
	collectMigrations,
	generateMigrationName,
	lastAppliedBatch,
	listAppliedEntries,
	resolveMigrationDir,
	revertMigrations,
	runMigrations,
} from '@flexicms/db/migrate';
import type { DataLossControl } from '@flexicms/db/migrate';
import { adapterCapabilities } from '@flexicms/db/capabilities';
import {
	classifySchemaChanges,
	formatDataLossWarning,
	isInteractiveTTY,
	ttyConfirm,
} from '@flexicms/db/schema-diff';
import { computeSchemaDiff, renderMigrationFile, summarizeSchemaDiff } from './generate';
import { generateTypes } from '@flexicms/core/typescript';
import { SESSIONS_TABLE } from '@flexicms/core/auth/sessions';
import { hasAuth, normalizeAuth } from '@flexicms/core/auth/fields';
import { getFlexicms } from '@flexicms/core/local-api';
import { isCronParseable, nextCronOccurrence } from '@flexicms/core/jobs/cron';
import type { FlexiCms } from '@flexicms/core/local-api';
import type { AppliedMigration } from '@flexicms/db/migrate';
import type { DatabaseAdapter } from '@flexicms/db';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';

/**
 * CLI de FlexiCMS — comandos de migración (spec `specs/database/migrations/`
 * R2). El entry de proceso es `./cli.ts`; esta superficie es programática y
 * testeable: `runMigrateCLI(argv, options)` devuelve el código de salida sin
 * tocar `process` (lo hace el entry).
 */

export interface CLIIO {
	print: (message: string) => void;
	error: (message: string) => void;
}

const defaultIO: CLIIO = {
	print: (message) => console.log(message),
	error: (message) => console.error(message),
};

/** Flags de los comandos (R2.2; R4.3 consumirá `acceptDataLoss`/`acceptWarnings`). */
export interface MigrateCommandFlags {
	/**
	 * `--skip-empty` — en CI, no crear una migración en blanco cuando el diff
	 * no detecta cambios. Su efecto completo llega con el diff de Fase 3/4;
	 * Fase 2 solo lo parsea y acepta.
	 */
	skipEmpty: boolean;
	/**
	 * `--force-accept-warning` — acepta prompts/warnings sin interacción
	 * (migración en blanco en create; warnings de data-loss en F3).
	 */
	acceptWarnings: boolean;
	/**
	 * `--accept-data-loss` (R4.3) — aplica cambios destructivos declarados sin
	 * prompt; en ejecución no interactiva sin este flag el runner aborta.
	 */
	acceptDataLoss: boolean;
}

export interface MigrateCommandOptions {
	/** Directorio del proyecto (config + migraciones). Default `process.cwd()`. */
	cwd?: string;
	/** Config ya cargada; si no llega, se lee `flexicms.config.ts|js` de `cwd`. */
	config?: FlexiCmsConfig;
	/** IO inyectable (tests); default `console`. */
	io?: CLIIO;
}

export type MigrateCommand =
	| 'migrate'
	| 'migrate:create'
	| 'migrate:status'
	| 'migrate:down'
	| 'migrate:refresh'
	| 'migrate:reset'
	| 'migrate:fresh';

export const MIGRATE_COMMANDS: readonly MigrateCommand[] = [
	'migrate',
	'migrate:create',
	'migrate:status',
	'migrate:down',
	'migrate:refresh',
	'migrate:reset',
	'migrate:fresh',
];

/** Generación de tipos desde la config efectiva (typescript/generating-types R1). */
export type GenerateTypesCommand = 'generate:types';

export interface GenerateTypesCommandFlags {
	/** `--output <file>` — override de `typescript.outputFile`. */
	output?: string;
	/** `--no-declare` — override de `typescript.declare: false`. */
	declare: boolean;
}

/** Comandos de jobs (schedules/spec R4 vía 2 y queues/spec R2 vía 1). */
export type JobsCommand = 'jobs:handle-schedules' | 'jobs:run';

export const JOBS_COMMANDS: readonly JobsCommand[] = ['jobs:handle-schedules', 'jobs:run'];

/** Flags de los comandos de jobs (compartidos por `handle-schedules` y `run`). */
export interface JobsCommandFlags {
	/** `--cron "* * * * *"` — loop persistente con el parser compartido (D4). */
	cron?: string;
	/** `--queue <q>` — solo la cola dada; default `'default'`. */
	queue?: string;
	/** `--all-queues` — todas las colas (ignora `--queue`). */
	allQueues: boolean;
	/** `--limit <n>` — jobs por lote de `jobs:run` (default 10). */
	limit?: number;
	/** `--handle-schedules` — `jobs:run` también evalúa los schedules de la cola. */
	handleSchedules: boolean;
}

export const JOBS_USAGE = [
	'  jobs:handle-schedules        Evalúa los schedules vencidos y encola sus jobs (una vez)',
	'                                 o en loop con --cron (worker dedicado, recomendado)',
	'  jobs:run                     Ejecuta un lote de jobs (una vez) o en loop con --cron',
	'',
	'Flags de jobs:',
	'  --cron "<expr>"            Loop con el parser cron compartido (5/6 campos)',
	'  --queue <q>                Solo la cola <q> (default "default")',
	'  --all-queues               Todas las colas (ignora --queue)',
	'  --limit <n>                Jobs por lote de jobs:run (default 10)',
	'  --handle-schedules         jobs:run también encola los schedules vencidos de la cola',
].join('\n');

export const USAGE = [
	'Uso: flexicms <comando> [nombre] [flags]',
	'',
	'Comandos:',
	'  migrate                    Aplica las migraciones pendientes en orden (aborta al fallo)',
	'  migrate:create [nombre]    Crea un archivo de migración (timestamp + nombre opcional)',
	'  migrate:status             Muestra aplicadas (con batch) y pendientes',
	'  migrate:down               Revierte el último batch de migraciones',
	'  migrate:refresh            Revierte todas las aplicadas y vuelve a ejecutarlas',
	'  migrate:reset              Revierte todas las migraciones aplicadas',
	'  migrate:fresh              Elimina las entidades de la config y re-ejecuta desde cero',
	'',
	...JOBS_USAGE.split('\n'),
	'',
	'  generate:types              Genera flexicms-types.ts desde la config (sin BD)',
	'',
	'Flags de migración:',
	'  --skip-empty               (CI) No crear migración en blanco si el diff no detecta cambios',
	'  --force-accept-warning     Acepta prompts/warnings sin interacción',
	'  --accept-data-loss         Aplica cambios destructivos declarados sin confirmación (R4.3)',
	'  --output <file>            (generate:types) Fichero de salida',
	'  --no-declare               (generate:types) Emitir tipos portables sin declare module',
].join('\n');

/** Archivos de config aceptados, en orden de búsqueda. */
const CONFIG_FILES = ['flexicms.config.ts', 'flexicms.config.js'] as const;

/**
 * Carga la config del proyecto (`flexicms.config.ts`, fallback `.js`) usando el
 * loader de TypeScript incluido como dependencia (`tsx`), de modo que también
 * resuelve los imports TS del proyecto en una app instalada.
 */
export async function loadFlexicmsConfigFile(cwd = process.cwd()): Promise<FlexiCmsConfig> {
	for (const file of CONFIG_FILES) {
		const filePath = path.join(cwd, file);
		if (!existsSync(filePath)) continue;
		const mod = (await tsImport(pathToFileURL(filePath).href, {
			parentURL: import.meta.url,
		})) as { default?: unknown };
		let config = (mod.default ?? mod) as FlexiCmsConfig;
		// tsx may wrap the default export twice for configs outside a "type": "module" package.
		if (config && typeof config === 'object' && 'default' in config && config.db === undefined) {
			config = (config as { default?: unknown }).default as FlexiCmsConfig;
		}
		if (!config || typeof config !== 'object' || config.db === undefined) {
			throw new Error(`"${file}" debe exportar el objeto de defineConfig() con la clave "db"`);
		}
		return config;
	}
	throw new Error(`No se encontró flexicms.config.ts|js en "${cwd}"`);
}

/** Plantilla de `migrate:create` (R1.1): `up`/`down` con `MigrateUpArgs`. */
export const MIGRATION_TEMPLATE = `import type { MigrateDownArgs, MigrateUpArgs } from '@flexicms/db';

export async function up({ flexicms, req, db }: MigrateUpArgs): Promise<void> {
\t// Cambios de esquema y datos de la migración (spec migrations R1.1).
}

export async function down({ flexicms, req, db }: MigrateDownArgs): Promise<void> {
\t// Revertir los cambios de \`up\`.
}
`;

/** Estado combinado para `migrate:status` (F2). */
export interface MigrationStatus {
	/** Aplicadas en orden de aplicación, con su batch. */
	applied: AppliedMigration[];
	/** Pendientes en orden de creación. */
	pending: string[];
	/** Directorio de migraciones resuelto (`null` si solo hay array en memoria). */
	dir: string | null;
}

interface ResolvedContext {
	cwd: string;
	config: FlexiCmsConfig;
	adapter: DatabaseAdapter;
	io: CLIIO;
	/** Instancia de la Local API para los args de las migraciones (R1.2). */
	flexicms: FlexiCms;
}

async function resolveContext(options: MigrateCommandOptions, io: CLIIO): Promise<ResolvedContext> {
	const cwd = options.cwd ?? process.cwd();
	const config = options.config ?? (await loadFlexicmsConfigFile(cwd));
	const adapter = config.db;
	if (!adapter || typeof adapter !== 'object') {
		throw new Error('La config debe traer el adapter de base de datos en la clave "db"');
	}
	return { cwd, config, adapter, io, flexicms: getFlexicms({ config }) };
}

/**
 * R4.3 — control de confirmación para los comandos que aplican/reverten:
 * `--accept-data-loss`, prompt `y/N` solo con TTY interactiva, y el warning
 * enrutado por el `io` del CLI (canal único, capturable en tests).
 */
function dataLossControl(ctx: ResolvedContext, flags: MigrateCommandFlags): DataLossControl {
	return {
		acceptDataLoss: flags.acceptDataLoss,
		prompt: isInteractiveTTY() ? ttyConfirm : undefined,
		log: (message) => ctx.io.error(message),
	};
}

/** ————— Comandos ————— */

/** R2.1 `migrate` — aplica las pendientes en orden; el fallo aborta con constancia. */
async function migrateCommand(ctx: ResolvedContext, flags: MigrateCommandFlags): Promise<number> {
	const ran = await runMigrations({
		adapter: ctx.adapter,
		flexicms: ctx.flexicms,
		dataLoss: dataLossControl(ctx, flags),
		// R3.1/R5.2: avisos del runner (modo degradado, anti-mix) por el canal del CLI.
		log: (message) => ctx.io.error(message),
	});
	if (ran.length === 0) {
		ctx.io.print('No pending migrations.');
	} else {
		for (const name of ran) ctx.io.print(`Applied: ${name}`);
	}
	return 0;
}

/**
 * R2.2 `migrate:create [nombre]` — diff config ↔ DB (R4.1 al generar) y
 * archivo con la snapshot del esquema: creaciones, columnas nuevas, drops y
 * cambios de tipo con su declaración `destructive` (re-verificada al aplicar,
 * F3). Sin cambios: `--skip-empty` omite el archivo (CI), prompt `y/N` con
 * TTY, o plantilla en blanco. Directorio: explícito del adapter → ubicaciones
 * comunes → default `src/migrations` (R1.3), creada si no existe.
 */
async function migrateCreateCommand(
	ctx: ResolvedContext,
	name: string | undefined,
	flags: MigrateCommandFlags,
): Promise<number> {
	const resolved = await resolveMigrationDir(ctx.adapter.migrationDir, ctx.cwd);
	const dir = resolved ?? path.resolve(ctx.cwd, 'src/migrations');
	if (!resolved) await mkdir(dir, { recursive: true });

	const fileName = `${generateMigrationName(name)}.ts`;
	const filePath = path.join(dir, fileName);
	if (existsSync(filePath)) {
		ctx.io.error(`Ya existe la migración "${fileName}"`);
		return 1;
	}

	const diff = await computeSchemaDiff(ctx.config, ctx.adapter);
	if (diff.empty) {
		if (flags.skipEmpty) {
			ctx.io.print('No schema changes detected (--skip-empty): no se crea la migración.');
			return 0;
		}
		if (isInteractiveTTY() && !flags.acceptWarnings) {
			const create = await ttyConfirm('No changes detected. ¿Crear una migración en blanco? (y/N)');
			if (!create) {
				ctx.io.print('No migration created.');
				return 0;
			}
		} else if (!isInteractiveTTY()) {
			ctx.io.print('No schema changes detected: se crea una migración en blanco (usa --skip-empty en CI para omitirla).');
		}
		await writeFile(filePath, MIGRATION_TEMPLATE, 'utf8');
		ctx.io.print(`Migration created: ${path.relative(ctx.cwd, filePath)}`);
		return 0;
	}

	await writeFile(filePath, renderMigrationFile(diff), 'utf8');
	ctx.io.print(`Migration created: ${path.relative(ctx.cwd, filePath)}`);
	for (const line of summarizeSchemaDiff(diff)) ctx.io.print(line);
	// R4.1 al generar: warning con conteo contra la DB real antes de que el
	// archivo exista — el runner lo re-verifica al aplicar.
	if (diff.destructive.length > 0) {
		ctx.io.error(formatDataLossWarning(await classifySchemaChanges(ctx.adapter, diff.destructive)));
		ctx.io.error(
			'La migración declara cambios destructivos: se re-verificarán al aplicar (R4.1). Confirma el prompt en una TTY o usa --accept-data-loss.',
		);
	}
	return 0;
}

/** R2.3 `migrate:status` — aplicadas (con batch) y pendientes. */
export async function buildMigrationStatus(options: MigrateCommandOptions): Promise<MigrationStatus> {
	const io = options.io ?? defaultIO;
	const ctx = await resolveContext(options, io);
	const migrations = await collectMigrations({ adapter: ctx.adapter });
	const applied = await listAppliedEntries(ctx.adapter);
	const appliedNames = new Set(applied.map((e) => e.name));
	return {
		applied,
		pending: migrations.filter((m) => !appliedNames.has(m.name)).map((m) => m.name),
		dir: await resolveMigrationDir(ctx.adapter.migrationDir, ctx.cwd),
	};
}

async function migrateStatusCommand(ctx: ResolvedContext): Promise<number> {
	const migrations = await collectMigrations({ adapter: ctx.adapter });
	const applied = await listAppliedEntries(ctx.adapter);
	const appliedNames = new Set(applied.map((e) => e.name));
	const dir = await resolveMigrationDir(ctx.adapter.migrationDir, ctx.cwd);

	ctx.io.print(dir
		? `Migraciones (${path.relative(ctx.cwd, dir)})`
		: 'Migraciones (solo array en memoria)');
	if (applied.length === 0 && migrations.length === 0) {
		ctx.io.print('  No hay migraciones.');
		return 0;
	}
	if (applied.length > 0) {
		ctx.io.print('Aplicadas:');
		for (const entry of applied) ctx.io.print(`  ${entry.name}  (batch ${entry.batch})`);
	}
	const pending = migrations.filter((m) => !appliedNames.has(m.name));
	if (pending.length > 0) {
		ctx.io.print('Pendientes:');
		for (const migration of pending) ctx.io.print(`  ${migration.name}`);
	}
	return 0;
}

/** R2.4 `migrate:down` — revierte el último batch. */
async function migrateDownCommand(ctx: ResolvedContext, flags: MigrateCommandFlags): Promise<number> {
	const batch = await lastAppliedBatch(ctx.adapter);
	const names = await appliedInBatch(ctx.adapter, batch);
	if (names.length === 0) {
		ctx.io.print('No migrations to revert.');
		return 0;
	}
	const reverted = await revertMigrations(
		{
			adapter: ctx.adapter,
			flexicms: ctx.flexicms,
			dataLoss: dataLossControl(ctx, flags),
			log: (message) => ctx.io.error(message),
		},
		names,
	);
	for (const name of reverted) ctx.io.print(`Reverted: ${name}`);
	return 0;
}

/** R2.6 `migrate:reset` — revierte todas las aplicadas (orden inverso). */
async function migrateResetCommand(ctx: ResolvedContext, flags: MigrateCommandFlags): Promise<number> {
	const names = (await listAppliedEntries(ctx.adapter)).map((e) => e.name);
	if (names.length === 0) {
		ctx.io.print('No migrations to revert.');
		return 0;
	}
	const reverted = await revertMigrations(
		{
			adapter: ctx.adapter,
			flexicms: ctx.flexicms,
			dataLoss: dataLossControl(ctx, flags),
			log: (message) => ctx.io.error(message),
		},
		names,
	);
	for (const name of reverted) ctx.io.print(`Reverted: ${name}`);
	return 0;
}

/** R2.5 `migrate:refresh` — reset + migrate. */
async function migrateRefreshCommand(ctx: ResolvedContext, flags: MigrateCommandFlags): Promise<number> {
	const reset = await migrateResetCommand(ctx, flags);
	if (reset !== 0) return reset;
	return migrateCommand(ctx, flags);
}

/**
 * R2.7 `migrate:fresh` — elimina las entidades de la base de datos y re-ejecuta
 * todas las migraciones desde cero. Dropea las entidades de la config dada
 * (colecciones/globals, sus stores de versions, sesiones si la config las
 * usa, tracking) — no entidades ajenas a la config.
 */
async function migrateFreshCommand(ctx: ResolvedContext, flags: MigrateCommandFlags): Promise<number> {
	const caps = adapterCapabilities(ctx.adapter);
	if (!caps.dropTable) {
		ctx.io.error('migrate:fresh requiere que el adapter implemente "dropTable" (adapter-interface R1.2)');
		return 1;
	}
	const withVersions = [...ctx.config.collections, ...(ctx.config.globals ?? [])]
		.some((c) => c.versions !== undefined);
	if (withVersions && !caps.versions) {
		ctx.io.error('migrate:fresh requiere "ensureVersionStore"/"getVersionsTableName" cuando la config declara versions');
		return 1;
	}

	const entities: string[] = [];
	for (const collection of ctx.config.collections) {
		if (collection.versions !== undefined) {
			entities.push(ctx.adapter.getVersionsTableName!(collection.slug, 'collection'));
		}
		entities.push(collection.slug);
	}
	for (const global of ctx.config.globals ?? []) {
		if (global.versions !== undefined) {
			entities.push(ctx.adapter.getVersionsTableName!(global.slug, 'global'));
		}
		entities.push(global.slug);
	}
	const sessionsUsed = ctx.config.collections.some((c) => hasAuth(c) && normalizeAuth(c.auth).useSessions);
	if (sessionsUsed) entities.push(SESSIONS_TABLE);
	entities.push(MIGRATIONS_TABLE);

	for (const entity of entities) {
		if (await ctx.adapter.tableExists(entity)) {
			await ctx.adapter.dropTable!(entity);
			ctx.io.print(`Dropped: ${entity}`);
		}
	}
	return migrateCommand(ctx, flags);
}

/** ————— Despacho ————— */

/** Opciones del comando `jobs:handle-schedules` (además de las comunes). */
export interface JobsCommandOptions extends MigrateCommandOptions {
	/**
	 * Sleep inyectable del loop `--cron` (tests): recibe los ms hasta la
	 * próxima ocurrencia y devuelve `false` para parar el loop limpio.
	 * Default: espera real con `setTimeout`.
	 */
	sleep?: (ms: number) => Promise<boolean> | boolean;
	/** Reloj inyectable (tests). */
	now?: () => Date;
}

const defaultCronSleep = (ms: number): Promise<boolean> =>
	new Promise((resolve) => setTimeout(() => resolve(true), ms));

/**
 * Loop `--cron` compartido por los dos comandos de jobs: valida la expresión
 * con el parser único (D4) y espera a la próxima ocurrencia con el sleep
 * inyectable (tests) o `setTimeout` real.
 */
async function runJobsCLIWithCron(
	ctx: ResolvedContext,
	cron: string | undefined,
	runOnce: () => Promise<number>,
	options: JobsCommandOptions,
): Promise<number> {
	if (cron === undefined) return runOnce();
	if (!isCronParseable(cron)) {
		ctx.io.error(`Cron inválido: "${cron}" (5 campos, o 6 con segundos)`);
		return 1;
	}

	const sleep = options.sleep ?? defaultCronSleep;
	const now = options.now ?? (() => new Date());
	for (;;) {
		try {
			const code = await runOnce();
			if (code !== 0) return code;
		} catch (error) {
			// Worker persistente: un fallo transitorio del tick (p. ej. DB caída
			// momentáneamente) se reporta y el loop sigue con la próxima ocurrencia.
			ctx.io.error(`Error en el tick de jobs: ${error instanceof Error ? error.message : String(error)}`);
		}
		const next = nextCronOccurrence(cron, now());
		if (next === null) {
			ctx.io.print('La expresión cron no vuelve a ocurrir; se sale del loop.');
			return 0;
		}
		const ms = Math.max(0, next.getTime() - now().getTime());
		const keepGoing = await sleep(ms);
		if (keepGoing === false) return 0;
	}
}

/** Reporte de `handleSchedules` compartido con el doble propósito de `jobs:run`. */
async function handleSchedulesOnce(ctx: ResolvedContext, flags: JobsCommandFlags): Promise<number> {
	const result = await ctx.flexicms.jobs.handleSchedules({
		...(flags.allQueues ? { allQueues: true } : { queue: flags.queue ?? 'default' }),
		// El CLI no evalúa `jobs.access` (decisión D3, paridad `migrate`).
		overrideAccess: true,
	});
	if (result.results.length === 0) {
		ctx.io.print('No schedules due.');
		return 0;
	}
	for (const r of result.results) {
		if (r.status === 'scheduled') ctx.io.print(`Scheduled: ${r.key} → job ${String(r.jobId)}`);
		else ctx.io.print(`Skipped: ${r.key} (${r.reason})`);
	}
	return 0;
}

/**
 * schedules/spec R4 (vía 2, bin script recomendado) — `flexicms jobs:handle-schedules`:
 * evalúa los schedules vencidos y encola sus jobs vía la Local API **sin
 * evaluar `jobs.access`** (decisión D3 de `../queues/`). Sin `--cron` corre una
 * vez; con `--cron` entra en loop esperando cada próxima ocurrencia.
 */
async function jobsHandleSchedulesCommand(
	ctx: ResolvedContext,
	flags: JobsCommandFlags,
	options: JobsCommandOptions = {},
): Promise<number> {
	return runJobsCLIWithCron(ctx, flags.cron, () => handleSchedulesOnce(ctx, flags), options);
}

/**
 * queues/spec R2 vía 1 — `flexicms jobs:run`: ejecuta un lote de la cola (o de
 * todas) vía la Local API, sin evaluar `jobs.access` (D3). Con
 * `--handle-schedules` encola antes los schedules vencidos de esa cola (mismo
 * doble propósito del endpoint `/api/flexicms-jobs/run`); con `--cron` entra en
 * loop. Los fallos de jobs se reportan por `io` y no cambian el código de
 * salida: el proceso es un worker, no una validación.
 */
async function jobsRunCommand(
	ctx: ResolvedContext,
	flags: JobsCommandFlags,
	options: JobsCommandOptions = {},
): Promise<number> {
	const runOnce = async (): Promise<number> => {
		if (flags.handleSchedules) {
			const code = await handleSchedulesOnce(ctx, flags);
			if (code !== 0) return code;
		}
		const result = await ctx.flexicms.jobs.run({
			...(flags.allQueues ? { allQueues: true } : { queue: flags.queue ?? 'default' }),
			...(flags.limit === undefined ? {} : { limit: flags.limit }),
			// CLI = proceso de confianza (decisión D3).
			overrideAccess: true,
		});
		if (result.results.length === 0) {
			ctx.io.print('No jobs to run.');
			return 0;
		}
		for (const r of result.results) {
			if (r.status === 'succeeded') ctx.io.print(`Executed: ${String(r.id)} (succeeded)`);
			else if (r.status === 'failed') ctx.io.print(`Failed: ${String(r.id)} — ${r.error ?? 'unknown error'}`);
			else ctx.io.print(`Skipped: ${String(r.id)} (${r.status})`);
		}
		return 0;
	};
	return runJobsCLIWithCron(ctx, flags.cron, runOnce, options);
}

export interface ParsedCLIArgs {
	command: string | undefined;
	/** Posicional (nombre de `migrate:create`). */
	name?: string;
	flags: MigrateCommandFlags;
	/** Flags de los comandos de jobs (schedules R4 y queues R2 vía 1). */
	jobsFlags: JobsCommandFlags;
	/** Flags de `generate:types` (typescript/generating-types R1/R7). */
	generateFlags: GenerateTypesCommandFlags;
}

export function parseCLIArgs(argv: readonly string[]): ParsedCLIArgs {
	const flags: MigrateCommandFlags = { skipEmpty: false, acceptWarnings: false, acceptDataLoss: false };
	const jobsFlags: JobsCommandFlags = { allQueues: false, handleSchedules: false };
	const generateFlags: GenerateTypesCommandFlags = { declare: true };
	const [command, ...rest] = argv;
	let name: string | undefined;
	for (let i = 0; i < rest.length; i++) {
		const arg = rest[i];
		if (arg === '--skip-empty') flags.skipEmpty = true;
		else if (arg === '--force-accept-warning') flags.acceptWarnings = true;
		else if (arg === '--accept-data-loss') flags.acceptDataLoss = true;
		else if (arg === '--all-queues') jobsFlags.allQueues = true;
		else if (arg === '--handle-schedules') jobsFlags.handleSchedules = true;
		else if (arg === '--no-declare') generateFlags.declare = false;
		else if (arg === '--cron' || arg === '--queue' || arg === '--limit' || arg === '--output') {
			const value = rest[i + 1];
			if (value === undefined || value.startsWith('--')) {
				throw new Error(`El flag "${arg}" requiere un valor`);
			}
			if (arg === '--cron') jobsFlags.cron = value;
			else if (arg === '--queue') jobsFlags.queue = value;
			else if (arg === '--output') generateFlags.output = value;
			else {
				const limit = Number(value);
				if (!Number.isInteger(limit) || limit <= 0) {
					throw new Error(`El flag "${arg}" requiere un número entero positivo`);
				}
				jobsFlags.limit = limit;
			}
			i++;
		}
		else if (arg.startsWith('--')) throw new Error(`Flag desconocido: "${arg}"`);
		else if (name === undefined) name = arg;
		else throw new Error(`Argumento inesperado: "${arg}"`);
	}
	return { command, name, flags, jobsFlags, generateFlags };
}

/** Ejecuta un comando concreto (sin parsear argv ni capturar errores). */
export async function runMigrateCommand(
	command: MigrateCommand,
	options: MigrateCommandOptions & { name?: string; flags?: Partial<MigrateCommandFlags> },
): Promise<number> {
	const io = options.io ?? defaultIO;
	const ctx = await resolveContext(options, io);
	const flags: MigrateCommandFlags = { skipEmpty: false, acceptWarnings: false, acceptDataLoss: false, ...options.flags };
	switch (command) {
		case 'migrate':
			return migrateCommand(ctx, flags);
		case 'migrate:create':
			return migrateCreateCommand(ctx, options.name, flags);
		case 'migrate:status':
			return migrateStatusCommand(ctx);
		case 'migrate:down':
			return migrateDownCommand(ctx, flags);
		case 'migrate:refresh':
			return migrateRefreshCommand(ctx, flags);
		case 'migrate:reset':
			return migrateResetCommand(ctx, flags);
		case 'migrate:fresh':
			return migrateFreshCommand(ctx, flags);
	}
}

/**
 * `flexicms generate:types` (typescript/generating-types R1): corre sobre la
 * config efectiva (el default export ya pasó por `defineConfig`, por lo que
 * incluye colecciones/globals de plugins) y **no conecta a BD** — no llama a
 * `resolveContext`, así que no hay `ensureSchema` ni adapter live.
 */
export async function runGenerateTypesCommand(
	options: MigrateCommandOptions & { generateFlags?: GenerateTypesCommandFlags } = {},
): Promise<number> {
	const io = options.io ?? defaultIO;
	const cwd = options.cwd ?? process.cwd();
	const config = options.config ?? (await loadFlexicmsConfigFile(cwd));
	const result = await generateTypes(config, {
		cwd,
		outputFile: options.generateFlags?.output ?? config.typescript?.outputFile,
		declare: options.generateFlags?.declare ?? config.typescript?.declare,
		warn: (message) => io.print(`Warning: ${message}`),
	});
	io.print(`Tipos generados en ${path.relative(cwd, result.outputFile) || result.outputFile}`);
	return 0;
}

/**
 * Pipeline completo del CLI (programático y testeable): parsea `argv`,
 * valida el comando, carga la config, ejecuta y captura errores. Devuelve el
 * código de salida; nunca lanza ni toca `process`.
 */
export async function runMigrateCLI(
	argv: readonly string[],
	options: MigrateCommandOptions & JobsCommandOptions & { generateFlags?: GenerateTypesCommandFlags } = {},
): Promise<number> {
	const io = options.io ?? defaultIO;
	try {
		const parsed = parseCLIArgs(argv);
		if (parsed.command === undefined || parsed.command === '--help' || parsed.command === 'help') {
			io.print(USAGE);
			return parsed.command === undefined ? 1 : 0;
		}
		if (parsed.command === ('generate:types' satisfies GenerateTypesCommand)) {
			return await runGenerateTypesCommand({ ...options, generateFlags: parsed.generateFlags });
		}
		if (JOBS_COMMANDS.includes(parsed.command as JobsCommand)) {
			const jobsCtx = await resolveContext(options, io);
			if (parsed.command === 'jobs:run') return jobsRunCommand(jobsCtx, parsed.jobsFlags, options);
			return jobsHandleSchedulesCommand(jobsCtx, parsed.jobsFlags, options);
		}
		if (!MIGRATE_COMMANDS.includes(parsed.command as MigrateCommand)) {
			io.error(`Comando desconocido: "${parsed.command}"`);
			io.error(USAGE);
			return 1;
		}
		return await runMigrateCommand(parsed.command as MigrateCommand, {
			...options,
			name: parsed.name,
			flags: parsed.flags,
		});
	} catch (error) {
		io.error(error instanceof Error ? error.message : String(error));
		return 1;
	}
}
