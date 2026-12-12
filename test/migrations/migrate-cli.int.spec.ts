import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Pool } from 'pg';
import { MongoClient } from 'mongodb';
import { postgresAdapter } from '@flexicms/db/postgres';
import { mongoAdapter } from '@flexicms/db/mongo';
import { listAppliedEntries } from '@flexicms/db/migrate';
import { ensureSchema } from '@flexicms/core/collections';
import { createFlexicms } from '@flexicms/core/local-api/instance';
import { runMigrateCLI } from '@flexicms/cli';
import type { CLIIO } from '@flexicms/cli';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';

/**
 * spec `specs/database/migrations/` Fase 2 — comandos del CLI contra motores
 * reales. Postgres corre con `DATABASE_URL`; Mongo es condicional (`MONGO_URI`),
 * como el resto de las suites live del repo.
 *
 * Aislamiento: cada bloque crea una base de datos desechable (el tracking
 * `_flexicms_migrations` tiene nombre fijo, así que la tabla de la DB de dev
 * no puede reutilizarse) y la elimina al terminar. Las migraciones viven en
 * un directorio temporal.
 */

const DATABASE_URL = process.env.DATABASE_URL;
const MONGO_URI = process.env.MONGO_URI;

interface IOCapture {
	io: CLIIO;
	lines: string[];
	errors: string[];
}

function makeIO(): IOCapture {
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

function makeConfig(db: unknown, slug: string): FlexiCmsConfig {
	return {
		collections: [{ slug, fields: [{ name: 'title', type: 'text' }] }],
		globals: [],
		db,
	} as unknown as FlexiCmsConfig;
}

describe.skipIf(!DATABASE_URL)('migrations CLI contra PostgreSQL (live)', () => {
	it('migrate, status, down y fresh operan sobre una base de datos desechable', async () => {
		const admin = new Pool({ connectionString: DATABASE_URL });
		const dbName = `flexicms_cli_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
		const base = new URL(DATABASE_URL as string);
		base.pathname = `/${dbName}`;
		const migrationDir = await mkdtemp(path.join(tmpdir(), 'flexicms-migrate-live-'));

		await admin.query(`CREATE DATABASE "${dbName}"`);
		try {
			// `allowExitOnIdle` + idle timeout corto: el pool del adapter cierra sus
			// conexiones solo al quedar inactivo, y el DROP DATABASE final no tiene
			// que terminar backends (matar una conexión pg viva dispara un 'error'
			// no manejado en el worker).
			const adapter = postgresAdapter({
				pool: {
					connectionString: base.toString(),
					max: 2,
					idleTimeoutMillis: 300,
					allowExitOnIdle: true,
				},
			});
			adapter.migrationDir = migrationDir;
			await writeFile(
				path.join(migrationDir, '2026_11_27_100000_live_init.mjs'),
				[
					'export async function up({ db }) {',
					'  await db.createTable("cli_live_posts", [{ name: "title", type: "text" }]);',
					'  await db.create("cli_live_posts", { title: "one" });',
					'}',
					'export async function down({ db }) {',
					'  await db.dropTable("cli_live_posts");',
					'}',
					'',
				].join('\n'),
			);

			// R2.1 migrate — aplica la pendiente en una transacción real.
			const migrateIO = makeIO();
			expect(await runMigrateCLI(['migrate'], { config: makeConfig(adapter, 'cli_live_posts'), io: migrateIO.io }))
				.toBe(0);
			expect(migrateIO.lines).toEqual(['Applied: 2026_11_27_100000_live_init']);
			expect(await adapter.tableExists('cli_live_posts')).toBe(true);
			expect(await adapter.count('cli_live_posts')).toBe(1);

			// R2.3 status — aplicadas con batch.
			const statusIO = makeIO();
			expect(await runMigrateCLI(['migrate:status'], { config: makeConfig(adapter, 'cli_live_posts'), io: statusIO.io }))
				.toBe(0);
			expect(statusIO.lines).toContain('Aplicadas:');
			expect(statusIO.lines).toContain('  2026_11_27_100000_live_init  (batch 1)');

			// Segunda migración → segundo batch (con datos en la columna que la
			// tercera declara dropear).
			await writeFile(
				path.join(migrationDir, '2026_11_27_100001_live_extra.mjs'),
				[
					'export async function up({ db }) {',
					'  await db.createTable("cli_live_extra", [{ name: "note", type: "text" }]);',
					'  await db.create("cli_live_extra", { note: "keep-me" });',
					'}',
					'export async function down({ db }) {',
					'  await db.dropTable("cli_live_extra");',
					'}',
					'',
				].join('\n'),
			);
			const secondIO = makeIO();
			expect(await runMigrateCLI(['migrate'], { config: makeConfig(adapter, 'cli_live_posts'), io: secondIO.io }))
				.toBe(0);
			expect(await adapter.tableExists('cli_live_extra')).toBe(true);

			// R2.4 down — revierte solo el último batch.
			const downIO = makeIO();
			expect(await runMigrateCLI(['migrate:down'], { config: makeConfig(adapter, 'cli_live_posts'), io: downIO.io }))
				.toBe(0);
			expect(downIO.lines).toEqual(['Reverted: 2026_11_27_100001_live_extra']);
			expect(await adapter.tableExists('cli_live_extra')).toBe(false);
			expect(await adapter.tableExists('cli_live_posts')).toBe(true);

			// R2.7 fresh — dropea las entidades de la config (y el tracking) y re-aplica todo.
			const freshIO = makeIO();
			expect(await runMigrateCLI(['migrate:fresh'], { config: makeConfig(adapter, 'cli_live_posts'), io: freshIO.io }))
				.toBe(0);
			expect(freshIO.lines[0]).toBe('Dropped: cli_live_posts');
			expect(freshIO.lines).toContain('Dropped: _flexicms_migrations');
			expect(freshIO.lines).toContain('Applied: 2026_11_27_100000_live_init');
			expect(freshIO.lines).toContain('Applied: 2026_11_27_100001_live_extra');
			expect(await adapter.tableExists('cli_live_posts')).toBe(true);
			expect(await adapter.tableExists('cli_live_extra')).toBe(true);
			expect(await adapter.count('cli_live_posts')).toBe(1);

			// R4.1/R4.3 — re-verificación destructiva al aplicar, contra Postgres real:
			// la migración declara dropear `note` (1 fila con datos).
			await writeFile(
				path.join(migrationDir, '2026_11_27_100002_live_prune.mjs'),
				[
					'export async function up({ db }) {',
					'  await db.dropColumn("cli_live_extra", "note");',
					'}',
					'export async function down({ db }) {}',
					'export const destructive = [{ kind: "dropColumn", table: "cli_live_extra", column: "note" }];',
					'',
				].join('\n'),
			);

			// Sin flag y sin TTY: aborta con warning + error, la columna queda intacta.
			const refusedIO = makeIO();
			expect(await runMigrateCLI(['migrate'], { config: makeConfig(adapter, 'cli_live_posts'), io: refusedIO.io }))
				.toBe(1);
			expect(refusedIO.errors.some((e) => e.includes('DATA LOSS WARNING'))).toBe(true);
			expect(refusedIO.errors.some((e) => e.includes('"note"'))).toBe(true);
			expect(refusedIO.errors.some((e) => e.includes('1 rows with data'))).toBe(true);
			expect(refusedIO.errors.some((e) => e.includes('no fue confirmada'))).toBe(true);
			expect((await adapter.listColumns!('cli_live_extra')).some((c) => c.column === 'note')).toBe(true);

			// Con --accept-data-loss: aplica y la columna desaparece de verdad.
			const forcedIO = makeIO();
			expect(await runMigrateCLI(['migrate', '--accept-data-loss'], { config: makeConfig(adapter, 'cli_live_posts'), io: forcedIO.io }))
				.toBe(0);
			expect(forcedIO.lines).toEqual(['Applied: 2026_11_27_100002_live_prune']);
			expect((await adapter.listColumns!('cli_live_extra')).some((c) => c.column === 'note')).toBe(false);
			expect(await adapter.tableExists('cli_live_extra')).toBe(true);
		} finally {
			await rm(migrationDir, { recursive: true, force: true });
			// Margen para el idle-close del pool del adapter antes del DROP.
			await new Promise((resolve) => setTimeout(resolve, 600));
			await admin.query(
				`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${dbName}' AND pid <> pg_backend_pid()`,
			);
			await admin.query(`DROP DATABASE "${dbName}"`);
			await admin.end();
		}
	}, 120000);
});

describe.skipIf(!DATABASE_URL)('migrations F4 — flujo push/migrate y prod (live PostgreSQL)', () => {
	/**
	 * Base de datos desechable por test (mismo aislamiento que el bloque F2):
	 * `allowExitOnIdle` + idle corto para que el DROP final no tenga que
	 * matar backends vivos.
	 */
	async function withDisposable(
		fn: (adapter: ReturnType<typeof postgresAdapter>, migrationDir: string) => Promise<void>,
		extra: { transactionOptions?: false; prodMigrations?: boolean } = {},
	): Promise<void> {
		const admin = new Pool({ connectionString: DATABASE_URL });
		const dbName = `flexicms_f4_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
		const base = new URL(DATABASE_URL as string);
		base.pathname = `/${dbName}`;
		const migrationDir = await mkdtemp(path.join(tmpdir(), 'flexicms-migrate-f4-'));
		await admin.query(`CREATE DATABASE "${dbName}"`);
		try {
			const adapter = postgresAdapter({
				pool: { connectionString: base.toString(), max: 2, idleTimeoutMillis: 300, allowExitOnIdle: true },
				...(extra.transactionOptions !== undefined ? { transactionOptions: extra.transactionOptions } : {}),
				...(extra.prodMigrations !== undefined ? { prodMigrations: extra.prodMigrations } : {}),
			});
			adapter.migrationDir = migrationDir;
			await fn(adapter, migrationDir);
		} finally {
			await rm(migrationDir, { recursive: true, force: true });
			await new Promise((resolve) => setTimeout(resolve, 600));
			await admin.query(
				`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${dbName}' AND pid <> pg_backend_pid()`,
			);
			await admin.query(`DROP DATABASE "${dbName}"`);
			await admin.end();
		}
	}

	function labeledConfig(adapter: ReturnType<typeof postgresAdapter>, slug: string): FlexiCmsConfig {
		return {
			collections: [{
				slug,
				labels: { singular: 'Page', plural: 'Pages' },
				fields: [{ name: 'title', type: 'text' }],
			}],
			globals: [],
			db: adapter,
		} as unknown as FlexiCmsConfig;
	}

	it('migrate:create genera la migración DDL de una colección nueva y migrate la aplica (R2.2)', async () => {
		await withDisposable(async (adapter, migrationDir) => {
			const config = labeledConfig(adapter, 'pages');

			const created = makeIO();
			expect(await runMigrateCLI(['migrate:create', 'init_pages'], { config, io: created.io })).toBe(0);
			expect(created.lines.some((l) => l.includes('colección nueva: pages'))).toBe(true);
			const files = (await readdir(migrationDir)).filter((f) => f.endsWith('.ts'));
			expect(files).toHaveLength(1);
			const content = await readFile(path.join(migrationDir, files[0]), 'utf8');
			expect(content).toContain('const PAGES_FIELDS =');
			expect(content).toContain("await db.createTable('pages', PAGES_FIELDS);");
			expect(content).toContain("await db.ensureIndexes('pages', PAGES_FIELDS);");
			expect(content).toContain("await db.dropTable?.('pages');");

			// El archivo generado (.ts, imports solo de tipos) aplica de verdad.
			const migrateIO = makeIO();
			expect(await runMigrateCLI(['migrate'], { config, io: migrateIO.io })).toBe(0);
			expect(await adapter.tableExists('pages')).toBe(true);
			expect((await adapter.listColumns!('pages')).map((c) => c.column)).toContain('title');

			// Sin cambios tras aplicar: --skip-empty no crea archivo (CI).
			const skipIO = makeIO();
			expect(await runMigrateCLI(['migrate:create', 'noop', '--skip-empty'], { config, io: skipIO.io })).toBe(0);
			expect(skipIO.lines).toEqual(['No schema changes detected (--skip-empty): no se crea la migración.']);
			expect((await readdir(migrationDir)).filter((f) => f.endsWith('.ts'))).toHaveLength(1);
		});
	}, 120000);

	it('el fallo a mitad de una migración hace rollback total: ni tabla ni tracking (R3.1)', async () => {
		await withDisposable(async (adapter, migrationDir) => {
			await writeFile(
				path.join(migrationDir, '2026_12_10_100000_rollback_probe.mjs'),
				[
					'export async function up({ db }) {',
					'  await db.createTable("rollback_probe", [{ name: "note", type: "text" }]);',
					'  throw new Error("fallo deliberado a mitad");',
					'}',
					'export async function down({ db }) {}',
					'',
				].join('\n'),
			);

			const io = makeIO();
			expect(await runMigrateCLI(['migrate'], { config: labeledConfig(adapter, 'pages'), io: io.io })).toBe(1);
			expect(io.errors.some((e) => e.includes('fallo deliberado'))).toBe(true);
			// Rollback real de Postgres: la tabla no existe y nada quedó trackeado.
			expect(await adapter.tableExists('rollback_probe')).toBe(false);
			expect(await listAppliedEntries(adapter)).toEqual([]);
		});
	}, 120000);

	it('adapter sin transacciones (transactionOptions: false): migrate avisa el modo degradado (R3.1)', async () => {
		await withDisposable(async (adapter, migrationDir) => {
			await writeFile(
				path.join(migrationDir, '2026_12_10_100000_plain.mjs'),
				['export async function up() {}', 'export async function down() {}', ''].join('\n'),
			);

			const io = makeIO();
			expect(await runMigrateCLI(['migrate'], { config: labeledConfig(adapter, 'pages'), io: io.io })).toBe(0);
			expect(io.errors.some((e) => e.includes('sin rollback automático'))).toBe(true);
			expect(io.errors.some((e) => e.includes('spec migrations R3.1'))).toBe(true);
		}, { transactionOptions: false });
	}, 120000);

	it('migrate sobre una DB con push previo avisa del anti-mix (R5.2)', async () => {
		await withDisposable(async (adapter, migrationDir) => {
			await writeFile(
				path.join(migrationDir, '2026_12_10_100001_after_push.mjs'),
				[
					'export async function up({ db }) {',
					'  await db.createTable("pushed_probe", [{ name: "note", type: "text" }]);',
					'}',
					'export async function down({ db }) { await db.dropTable("pushed_probe"); }',
					'',
				].join('\n'),
			);
			// El push de dev creó el esquema de la config → marker registrado.
			await ensureSchema(labeledConfig(adapter, 'pages'));
			expect(await adapter.tableExists('pages')).toBe(true);

			const io = makeIO();
			expect(await runMigrateCLI(['migrate'], { config: labeledConfig(adapter, 'pages'), io: io.io })).toBe(0);
			expect(io.errors.some((e) => e.includes('sincronizado con push'))).toBe(true);
			expect(io.errors.some((e) => e.includes('spec migrations R5.2'))).toBe(true);
		});
	}, 120000);

	it('prodMigrations aplica las pendientes al inicializar, solo en producción (R5.4)', async () => {
		await withDisposable(async (adapter, migrationDir) => {
			await writeFile(
				path.join(migrationDir, '2026_12_10_100000_prod_seed.mjs'),
				[
					'export async function up({ db }) {',
					'  await db.createTable("prod_probe", [{ name: "note", type: "text" }]);',
					'}',
					'export async function down({ db }) { await db.dropTable("prod_probe"); }',
					'',
				].join('\n'),
			);
			const previous = process.env.NODE_ENV;
			process.env.NODE_ENV = 'production';
			try {
				const flexicms = createFlexicms(labeledConfig(adapter, 'pages'));

				// La primera operación completa la inicialización → migraciones.
				await flexicms.find({ collection: 'pages' });
				expect(await adapter.tableExists('prod_probe')).toBe(true);
				expect((await listAppliedEntries(adapter)).map((e) => e.name))
					.toEqual(['2026_12_10_100000_prod_seed']);

				// Memoizada: la segunda operación no re-corre nada.
				await flexicms.find({ collection: 'pages' });
				expect((await listAppliedEntries(adapter)).map((e) => e.name))
					.toEqual(['2026_12_10_100000_prod_seed']);
			} finally {
				process.env.NODE_ENV = previous;
			}
		}, { prodMigrations: true });
	}, 120000);
});

describe.skipIf(!MONGO_URI)('migrations CLI contra MongoDB (condicional MONGO_URI)', () => {
	it('migrate, status y fresh operan sobre una base de datos desechable', async () => {
		const dbName = `flexicms_cli_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
		const migrationDir = await mkdtemp(path.join(tmpdir(), 'flexicms-migrate-live-'));
		const client = new MongoClient(MONGO_URI as string, { serverSelectionTimeoutMS: 5_000 });

		try {
			const adapter = mongoAdapter({ url: MONGO_URI, dbName, migrationDir });
			await writeFile(
				path.join(migrationDir, '2026_11_27_100000_live_doc.mjs'),
				[
					'export async function up({ db }) {',
					'  await db.create("cli_live_log", { note: "up" });',
					'}',
					'export async function down({ db }) {',
					'  await db.create("cli_live_log", { note: "down" });',
					'}',
					'',
				].join('\n'),
			);

			const migrateIO = makeIO();
			expect(await runMigrateCLI(['migrate'], { config: makeConfig(adapter, 'cli_live_log'), io: migrateIO.io }))
				.toBe(0);
			expect(migrateIO.lines).toEqual(['Applied: 2026_11_27_100000_live_doc']);
			expect(await adapter.count('cli_live_log')).toBe(1);

			const statusIO = makeIO();
			expect(await runMigrateCLI(['migrate:status'], { config: makeConfig(adapter, 'cli_live_log'), io: statusIO.io }))
				.toBe(0);
			expect(statusIO.lines).toContain('  2026_11_27_100000_live_doc  (batch 1)');

			// R2.7 fresh — dropea la colección de la config + tracking y re-aplica.
			const freshIO = makeIO();
			expect(await runMigrateCLI(['migrate:fresh'], { config: makeConfig(adapter, 'cli_live_log'), io: freshIO.io }))
				.toBe(0);
			expect(freshIO.lines).toContain('Dropped: cli_live_log');
			expect(freshIO.lines).toContain('Dropped: _flexicms_migrations');
			expect(freshIO.lines).toContain('Applied: 2026_11_27_100000_live_doc');
			expect(await adapter.count('cli_live_log')).toBe(1);
		} finally {
			await rm(migrationDir, { recursive: true, force: true });
			await client.db(dbName).dropDatabase();
			await client.close();
		}
	}, 120000);
});
