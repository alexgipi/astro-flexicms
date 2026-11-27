import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Pool } from 'pg';
import { MongoClient } from 'mongodb';
import { postgresAdapter } from '@flexicms/db/postgres';
import { mongoAdapter } from '@flexicms/db/mongo';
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

describe.skipIf(!MONGO_URI)('migrations CLI contra MongoDB (condicional MONGO_URI)', () => {
	it('migrate, status y fresh operan sobre una base de datos desechable', async () => {
		const dbName = `flexicms_cli_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
		const migrationDir = await mkdtemp(path.join(tmpdir(), 'flexicms-migrate-live-'));
		const client = new MongoClient(MONGO_URI as string);

		try {
			const adapter = mongoAdapter({ uri: MONGO_URI, dbName, migrationDir });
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
