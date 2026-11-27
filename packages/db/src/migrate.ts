import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ClientSession } from 'mongodb';
import type { DatabaseAdapter } from './types';
import { adapterCapabilities } from './capabilities';
import type { FlexiCms } from '@flexicms/core/local-api/types';
import type { HookRequest } from '@flexicms/core/flexi/types';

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
}

/** Tabla de tracking de migraciones aplicadas (desviación 2 de la spec). */
const MIGRATIONS_TABLE = '_flexicms_migrations';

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
		migrations.push({
			name,
			up: mod.up as Migration['up'],
			...(mod.down === undefined ? {} : { down: mod.down as Migration['down'] }),
		});
	}
	return migrations;
}

/** Orden de aplicación (R2.1): orden de creación = orden lexicográfico del nombre. */
const compareByName = (a: { name: string }, b: { name: string }): number => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

async function collectMigrations(options: MigrationOptions): Promise<Migration[]> {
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

/** Garantiza la tabla de tracking `_flexicms_migrations` (idempotente). */
async function ensureMigrationsTable(adapter: DatabaseAdapter): Promise<void> {
	if (!(await adapter.tableExists(MIGRATIONS_TABLE))) {
		await adapter.createTable(MIGRATIONS_TABLE, [{ name: 'name', type: 'text' }]);
	} else {
		await adapter.ensureColumns(MIGRATIONS_TABLE, [{ name: 'name', type: 'text' }]);
	}
	await adapter.migrateTimestamps?.(MIGRATIONS_TABLE);
}

/** Args base de `up`/`down` (R1.2) con la referencia mínima cuando falta `flexicms`. */
function migrateArgs(options: MigrationOptions, db: DatabaseAdapter): MigrateUpArgs {
	const flexicms = options.flexicms ?? ({} as FlexiCms);
	return { flexicms, req: options.req ?? { flexicms }, db };
}

/**
 * Ejecuta las migraciones no aplicadas, en orden de creación (R2.1); el fallo
 * de una aborta el proceso. Cada `up` corre con el tracking dentro de una
 * transacción cuando el adapter la soporta (R3.1), y sin rollback automático
 * en modo degradado. Devuelve los nombres aplicados.
 */
export async function runMigrations(options: MigrationOptions): Promise<string[]> {
	const { adapter } = options;
	await ensureMigrationsTable(adapter);

	const migrations = await collectMigrations(options);
	const applied = new Set(await listApplied(adapter));
	const ran: string[] = [];

	for (const migration of migrations) {
		if (applied.has(migration.name)) continue;
		const args = migrateArgs(options, adapter);
		// adapter-interface R1.2: capacidad resuelta una sola vez por instancia.
		if (adapterCapabilities(adapter).transactions) {
			await adapter.transaction!(async (tx) => {
				await migration.up({ ...args, db: tx });
				await tx.create(MIGRATIONS_TABLE, { name: migration.name });
			});
		} else {
			await migration.up(args);
			await adapter.create(MIGRATIONS_TABLE, { name: migration.name });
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

	for (const name of [...names].reverse()) {
		if (!applied.has(name)) continue;
		const migration = byName.get(name);
		if (!migration) {
			throw new Error(`Migración aplicada "${name}" no encontrada entre el array y el directorio: no se puede revertir`);
		}
		if (!migration.down) {
			throw new Error(`La migración "${name}" no define \`down\`: no se puede revertir (spec migrations R1.1)`);
		}
		const args = migrateArgs(options, adapter);
		if (adapterCapabilities(adapter).transactions) {
			await adapter.transaction!(async (tx) => {
				await migration.down!({ ...args, db: tx });
				await removeTrackingRow(tx, name);
			});
		} else {
			await migration.down!(args);
			await removeTrackingRow(adapter, name);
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

export async function listApplied(adapter: DatabaseAdapter): Promise<string[]> {
	if (!(await adapter.tableExists(MIGRATIONS_TABLE))) return [];
	const rows = await adapter.list(MIGRATIONS_TABLE, {
		sort: [{ field: 'createdAt', direction: 'asc' }],
	});
	return rows.map((r) => String(r.name ?? r.id)).filter((r) => r.length > 0 && r !== '');
}
