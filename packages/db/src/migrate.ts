import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ClientSession } from 'mongodb';
import type { DatabaseAdapter } from './types';
import { adapterCapabilities } from './capabilities';
import type { FlexiCms } from '@flexicms/core/local-api/types';
import type { HookRequest } from '@flexicms/core/flexi/types';
import {
	classifySchemaChanges,
	confirmDataLoss,
	readSchemaPushMarker,
	type DataLossDecision,
	type SchemaChange,
} from './schema-diff';

/**
 * Argumentos de `up` (spec `specs/database/migrations/` R1.1–R1.2).
 * `flexicms` da acceso a la Local API y `req` es el contexto compartido de la
 * migración: las llamadas a la Local API pasando `req` quedan dentro de la
 * transacción de la migración (emparejado con `specs/database/transactions/`).
 * El acceso directo al motor llega como `db` (adapter acotado a la transacción
 * activa en Postgres) o `session` (sesión de cliente en MongoDB, disponible
 * cuando el adapter la provea).
 */
export interface MigrateUpArgs {
	flexicms: FlexiCms;
	req: HookRequest;
	/** Adapter acotado a la transacción activa (Postgres, R1.2 `db`). */
	db: DatabaseAdapter;
	/** Sesión de cliente de MongoDB cuando el motor corre en transacción (R1.2). */
	session?: ClientSession;
}

/** Argumentos de `down` (R1.1): mismo contrato que `up`. */
export type MigrateDownArgs = MigrateUpArgs;

/**
 * Una migración (R1.1): `up` se ejecuta al aplicar y `down` revierte sus
 * cambios. Revertir una migración sin `down` falla con error explícito, nunca
 * en silencio.
 */
export interface Migration {
	name: string;
	up: (args: MigrateUpArgs) => Promise<void>;
	down?: (args: MigrateDownArgs) => Promise<void>;
	/**
	 * R4.1 — declaración de cambios destructivos de la migración. El runner
	 * la **re-verifica al aplicar/revertir** contra el estado real de la DB
	 * (conteo vivo) y exige confirmación (R4.3); sin declaración no hay
	 * re-verificación (la migración es código arbitrario). Las generadas por
	 * `migrate:create` la rellenan desde el diff (F4).
	 */
	destructive?: readonly SchemaChange[];
}

/** Control de confirmación de data-loss del runner (R4.3). */
export interface DataLossControl {
	/** `--accept-data-loss` (CLI) / `FLEXICMS_ACCEPT_DATA_LOSS`. */
	acceptDataLoss?: boolean;
	/** Prompt `y/N`; su ausencia significa ejecución no interactiva. */
	prompt?: (question: string) => Promise<boolean>;
	/** Salida del warning (default `console.error`). */
	log?: (message: string) => void;
}

export interface MigrationOptions {
	adapter: DatabaseAdapter;
	/** Migraciones en memoria; se combinan (y ordenan) con las del directorio. */
	migrations?: Migration[];
	/**
	 * Directorio explícito; si no llega, se usa el del adapter
	 * (`adapter.migrationDir`) y luego las ubicaciones comunes (R1.3).
	 */
	migrationDir?: string;
	/**
	 * R1.2: instancia de la Local API expuesta a las migraciones vía args. Si
	 * no se provee, los args reciben una referencia mínima (vacía) — provee
	 * `flexicms` cuando la migración use la Local API.
	 */
	flexicms?: FlexiCms;
	/** R1.2: `req` compartido por las migraciones (default: `{ flexicms }`). */
	req?: HookRequest;
	/** R4.3: confirmación de destructivos declarados al aplicar/revertir. */
	dataLoss?: DataLossControl;
	/**
	 * Canal de avisos del runner (R3.1 modo degradado, R5.2 anti-mix);
	 * default `console.warn`. Inyectarlo permite capturarlo en tests y enrutar
	 * al `io` del CLI.
	 */
	log?: (message: string) => void;
}

/**
 * Avisos previos a una pasada de migraciones (R3.1/R5.2, F4): modo degradado
 * sin transacciones y mezcla push/migraciones sobre la misma DB.
 */
async function warnRunMode(adapter: DatabaseAdapter, log: (message: string) => void): Promise<void> {
	// R3.1/R3.2: sin capacidad de transacción (Postgres con
	// `transactionOptions: false`, MongoDB sin replica set) cada migración
	// corre sin rollback automático — se advierte antes de empezar, nunca
	// en silencio.
	if (!adapterCapabilities(adapter).transactions) {
		log(
			'[flexicms:migrate] El adapter no soporta transacciones: cada migración corre en modo degradado, sin rollback automático (spec migrations R3.1). Los cambios previos a un fallo pueden persistir.',
		);
	}
	// R5.2: el push de dev y las migraciones no son intercambiables.
	const pushedAt = await readSchemaPushMarker(adapter);
	if (pushedAt !== null) {
		log(
			`[flexicms:migrate] Esta base de datos se ha sincronizado con push (último cambio estructural: ${pushedAt}). Push y migrate no se usan de forma intercambiable (spec migrations R5.2).`,
		);
	}
}

/** Tabla de tracking de migraciones aplicadas (desviación 2 de la spec). */
export { MIGRATIONS_TABLE } from './schema-diff';
import { MIGRATIONS_TABLE } from './schema-diff';

/** Fila de tracking (F2): `batch` agrupa las migraciones aplicadas en una misma pasada. */
export interface AppliedMigration {
	name: string;
	/**
	 * Batch de aplicación (`migrate:down` revierte el último). Las filas legacy
	 * anteriores al tracking por batch cuentan como batch 0.
	 */
	batch: number;
}

/** Ubicaciones comunes de migraciones (R1.3), en orden de búsqueda. */
export const COMMON_MIGRATION_DIRS = ['src/migrations', 'migrations', 'dist/migrations'] as const;

/**
 * Resuelve el directorio de migraciones (R1.3): un `migrationDir` explícito
 * que no existe es un error de configuración (nunca en silencio); sin él se
 * buscan las ubicaciones comunes y se devuelve `null` cuando no hay ninguna.
 */
export async function resolveMigrationDir(explicit?: string, cwd = process.cwd()): Promise<string | null> {
	if (explicit) {
		const resolved = path.resolve(cwd, explicit);
		if (!existsSync(resolved)) {
			throw new Error(`migrationDir configurado pero no existe: "${explicit}" (resuelto a "${resolved}")`);
		}
		return resolved;
	}
	for (const candidate of COMMON_MIGRATION_DIRS) {
		const resolved = path.resolve(cwd, candidate);
		if (existsSync(resolved)) return resolved;
	}
	return null;
}

/**
 * Timestamp de naming de migraciones (R1.4): `YYYY_MM_DD_HHMMSS`. Prefijo
 * lexicográficamente ordenable — el orden de creación es el orden por nombre.
 */
export function migrationTimestamp(date = new Date()): string {
	const pad = (n: number) => String(n).padStart(2, '0');
	return `${date.getFullYear()}_${pad(date.getMonth() + 1)}_${pad(date.getDate())}_${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

/**
 * Nombre de migración (R1.4): timestamp por defecto, con slug opcional
 * (`2026_11_27_090500_add_title`). El slug se normaliza a `[a-z0-9_]`.
 */
export function generateMigrationName(name?: string, date = new Date()): string {
	const slug = (name ?? '')
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '_')
		.replace(/^_+|_+$/g, '');
	return slug ? `${migrationTimestamp(date)}_${slug}` : migrationTimestamp(date);
}

const MIGRATION_FILE_RE = /\.(ts|mts|cts|js|mjs|cjs)$/;

/** Claves requeridas por cada `kind` de cambio destructivo (R4.1). */
const DESTRUCTIVE_REQUIRED_KEYS: Record<SchemaChange['kind'], string[]> = {
	dropColumn: ['table', 'column'],
	dropTable: ['table'],
	typeChange: ['table', 'column', 'from', 'to'],
};

/** Valida el export `destructive` de un archivo de migración (R4.1). */
function assertValidDestructive(file: string, value: unknown): void {
	if (value === undefined) return;
	if (!Array.isArray(value)) {
		throw new Error(`Migración inválida "${file}": \`destructive\` debe ser un array de cambios (spec migrations R4.1)`);
	}
	for (const change of value) {
		const kind = (change as { kind?: unknown } | null)?.kind;
		const required = typeof kind === 'string' && kind in DESTRUCTIVE_REQUIRED_KEYS
			? DESTRUCTIVE_REQUIRED_KEYS[kind as SchemaChange['kind']]
			: null;
		if (required === null) {
			throw new Error(`Migración inválida "${file}": cambio \`destructive\` con \`kind\` desconocido (${String(kind)})`);
		}
		for (const key of required) {
			if (typeof (change as Record<string, unknown>)[key] !== 'string') {
				throw new Error(`Migración inválida "${file}": cambio \`destructive\` sin "${key}"`);
			}
		}
	}
}

/**
 * Carga las migraciones de `dir` (R1.1/R1.3): archivos `.ts`/`.js` (se omite
 * `.d.ts`), ordenados por nombre de archivo, con `up`/`down` como exports
 * nombrados. Un archivo sin `up` (o con `down` que no es función) falla con
 * error explícito nombrando el archivo.
 */
export async function loadMigrations(dir: string): Promise<Migration[]> {
	const entries = await readdir(dir, { withFileTypes: true });
	const files = entries
		.filter((e) => e.isFile() && MIGRATION_FILE_RE.test(e.name) && !e.name.endsWith('.d.ts'))
		.map((e) => e.name)
		.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

	const migrations: Migration[] = [];
	for (const file of files) {
		const mod = (await import(pathToFileURL(path.join(dir, file)).href)) as Record<string, unknown>;
		const name = file.replace(MIGRATION_FILE_RE, '');
		if (typeof mod.up !== 'function') {
			throw new Error(`Migración inválida "${file}": debe exportar una función \`up\` (spec migrations R1.1)`);
		}
		if (mod.down !== undefined && typeof mod.down !== 'function') {
			throw new Error(`Migración inválida "${file}": \`down\` debe ser una función`);
		}
		assertValidDestructive(file, mod.destructive);
		migrations.push({
			name,
			up: mod.up as Migration['up'],
			...(mod.down === undefined ? {} : { down: mod.down as Migration['down'] }),
			...(mod.destructive === undefined ? {} : { destructive: mod.destructive as SchemaChange[] }),
		});
	}
	return migrations;
}

/** Orden de aplicación (R2.1): orden de creación = orden lexicográfico del nombre. */
const compareByName = (a: { name: string }, b: { name: string }): number => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

/**
 * Lista combinada de migraciones (array en memoria + directorio resuelto),
 * ordenada por nombre, sin ejecutar nada. `migrate:status` la consume (F2).
 */
export async function collectMigrations(options: MigrationOptions): Promise<Migration[]> {
	const dir = await resolveMigrationDir(options.migrationDir ?? options.adapter.migrationDir);
	const fromDir = dir ? await loadMigrations(dir) : [];
	const merged = [...(options.migrations ?? []), ...fromDir].sort(compareByName);
	const seen = new Set<string>();
	for (const migration of merged) {
		if (seen.has(migration.name)) {
			throw new Error(`Migración duplicada "${migration.name}": el nombre debe ser único entre el array y el directorio`);
		}
		seen.add(migration.name);
	}
	return merged;
}

/** Garantiza la tabla de tracking `_flexicms_migrations` (idempotente; añade `batch` a tablas legacy). */
async function ensureMigrationsTable(adapter: DatabaseAdapter): Promise<void> {
	if (!(await adapter.tableExists(MIGRATIONS_TABLE))) {
		await adapter.createTable(MIGRATIONS_TABLE, [
			{ name: 'name', type: 'text' },
			{ name: 'batch', type: 'number' },
		]);
	} else {
		await adapter.ensureColumns(MIGRATIONS_TABLE, [
			{ name: 'name', type: 'text' },
			{ name: 'batch', type: 'number' },
		]);
	}
	await adapter.migrateTimestamps?.(MIGRATIONS_TABLE);
}

/** Args base de `up`/`down` (R1.2) con la referencia mínima cuando falta `flexicms`. */
function migrateArgs(options: MigrationOptions, db: DatabaseAdapter): MigrateUpArgs {
	const flexicms = options.flexicms ?? ({} as FlexiCms);
	return { flexicms, req: options.req ?? { flexicms }, db };
}

/**
 * R4.1 — re-verificación **al aplicar/revertir**: clasifica los destructivos
 * declarados de la migración contra el estado real de la DB y exige
 * confirmación (R4.3). Sin confirmación aborta con error explícito — nunca
 * aplica en silencio. Devuelve la decisión para logging del caller.
 */
async function verifyDestructive(
	migration: Pick<Migration, 'name' | 'destructive'>,
	options: MigrationOptions,
	action: string,
): Promise<DataLossDecision> {
	if (!migration.destructive || migration.destructive.length === 0) return { accepted: true };
	const destructive = await classifySchemaChanges(options.adapter, migration.destructive);
	const decision = await confirmDataLoss(destructive, {
		acceptDataLoss: options.dataLoss?.acceptDataLoss,
		prompt: options.dataLoss?.prompt,
		log: options.dataLoss?.log,
		action,
	});
	if (!decision.accepted) {
		throw new Error(
			`La migración "${migration.name}" declara cambios destructivos y no fue confirmada (${decision.reason}): sus cambios no se han aplicado (spec migrations R4.3)`,
		);
	}
	return decision;
}

/**
 * Ejecuta las migraciones no aplicadas, en orden de creación (R2.1); el fallo
 * de una aborta el proceso (error enriquecido con su nombre) y deja las
 * anteriores aplicadas. Cada `up` corre con el tracking dentro de una
 * transacción cuando el adapter la soporta (R3.1), y sin rollback automático
 * en modo degradado. Todas las aplicadas en esta pasada comparten el mismo
 * `batch` (F2: `migrate:down` revierte el último). Devuelve los nombres
 * aplicados.
 */
export async function runMigrations(options: MigrationOptions): Promise<string[]> {
	const { adapter } = options;
	await ensureMigrationsTable(adapter);

	const migrations = await collectMigrations(options);
	const applied = new Set(await listApplied(adapter));
	const pending = migrations.filter((m) => !applied.has(m.name));
	if (pending.length === 0) return [];

	const batch = (await lastAppliedBatch(adapter)) + 1;
	const ran: string[] = [];

	await warnRunMode(adapter, options.log ?? console.warn);

	for (const migration of pending) {
		await verifyDestructive(migration, options, 'apply the migration');
		const args = migrateArgs(options, adapter);
		try {
			// adapter-interface R1.2: capacidad resuelta una sola vez por instancia.
			if (adapterCapabilities(adapter).transactions) {
				await adapter.transaction!(async (tx) => {
					await migration.up({ ...args, db: tx });
					await tx.create(MIGRATIONS_TABLE, { name: migration.name, batch });
				});
			} else {
				await migration.up(args);
				await adapter.create(MIGRATIONS_TABLE, { name: migration.name, batch });
			}
		} catch (error) {
			throw new Error(
				`La migración "${migration.name}" falló (batch ${batch}): ${error instanceof Error ? error.message : String(error)}`,
				{ cause: error },
			);
		}
		ran.push(migration.name);
	}

	return ran;
}

/**
 * Revierte `names` en orden inverso (primitivo de `migrate:down`/`reset`/
 * `refresh`, R2.4–R2.6: la selección de batch la hace el runner). Cada `down`
 * corre con el borrado de su fila de tracking dentro de una transacción
 * (R3.1). Las migraciones no aplicadas se ignoran; revertir una sin `down` o
 * que ya no está en el directorio/array falla con error explícito. Devuelve
 * los nombres revertidos, en el orden en que se revirtieron.
 */
export async function revertMigrations(options: MigrationOptions, names: string[]): Promise<string[]> {
	const { adapter } = options;
	if (!(await adapter.tableExists(MIGRATIONS_TABLE))) return [];

	const migrations = await collectMigrations(options);
	const byName = new Map(migrations.map((m) => [m.name, m]));
	const applied = new Set(await listApplied(adapter));
	const reverted: string[] = [];

	if (names.some((name) => applied.has(name))) {
		await warnRunMode(adapter, options.log ?? console.warn);
	}

	for (const name of [...names].reverse()) {
		if (!applied.has(name)) continue;
		const migration = byName.get(name);
		if (!migration) {
			throw new Error(`Migración aplicada "${name}" no encontrada entre el array y el directorio: no se puede revertir`);
		}
		if (!migration.down) {
			throw new Error(`La migración "${name}" no define \`down\`: no se puede revertir (spec migrations R1.1)`);
		}
		await verifyDestructive({ name, destructive: migration.destructive }, options, 'revert the migration');
		const args = migrateArgs(options, adapter);
		try {
			if (adapterCapabilities(adapter).transactions) {
				await adapter.transaction!(async (tx) => {
					await migration.down!({ ...args, db: tx });
					await removeTrackingRow(tx, name);
				});
			} else {
				await migration.down!(args);
				await removeTrackingRow(adapter, name);
			}
		} catch (error) {
			throw new Error(
				`La migración "${name}" no se pudo revertir: ${error instanceof Error ? error.message : String(error)}`,
				{ cause: error },
			);
		}
		reverted.push(name);
	}

	return reverted;
}

/** Borra la fila de tracking de `name` (por `id` pública de la fila). */
async function removeTrackingRow(adapter: DatabaseAdapter, name: string): Promise<void> {
	const rows = await adapter.list(MIGRATIONS_TABLE);
	const row = rows.find((r) => String(r.name ?? r.id) === name);
	if (row) await adapter.delete(MIGRATIONS_TABLE, row.id as string | number);
}

/**
 * Filas de tracking aplicadas, en orden de aplicación (F2). Las filas legacy
 * sin `batch` cuentan como batch 0.
 */
export async function listAppliedEntries(adapter: DatabaseAdapter): Promise<AppliedMigration[]> {
	if (!(await adapter.tableExists(MIGRATIONS_TABLE))) return [];
	const rows = await adapter.list(MIGRATIONS_TABLE, {
		sort: [{ field: 'createdAt', direction: 'asc' }],
	});
	return rows
		.map((r) => ({ name: String(r.name ?? r.id), batch: Number(r.batch ?? 0) || 0 }))
		.filter((e) => e.name.length > 0 && e.name !== '');
}

/** Nombres aplicados, en orden de aplicación. */
export async function listApplied(adapter: DatabaseAdapter): Promise<string[]> {
	return (await listAppliedEntries(adapter)).map((e) => e.name);
}

/** Último batch aplicado (0 si no hay migraciones aplicadas). */
export async function lastAppliedBatch(adapter: DatabaseAdapter): Promise<number> {
	const entries = await listAppliedEntries(adapter);
	return entries.reduce((max, e) => Math.max(max, e.batch), 0);
}

/** Nombres aplicados en `batch`, en orden de aplicación (`migrate:down`, R2.4). */
export async function appliedInBatch(adapter: DatabaseAdapter, batch: number): Promise<string[]> {
	const entries = await listAppliedEntries(adapter);
	return entries.filter((e) => e.batch === batch).map((e) => e.name);
}
