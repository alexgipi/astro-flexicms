import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
	MIGRATION_TEMPLATE,
	buildMigrationStatus,
	loadFlexicmsConfigFile,
	runMigrateCLI,
} from '../src/index';
import { listAppliedEntries } from '@flexicms/db/migrate';
import type { DatabaseAdapter } from '@flexicms/db';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';

/**
 * spec `specs/database/migrations/` Fase 2 — superficie de comandos del CLI
 * (`pnpm flexicms <comando>`). Los comandos corren contra un adapter fake con
 * archivos de migración reales en un directorio temporal; los tests live
 * (PostgreSQL/Mongo) viven en `test/migrations/migrate-cli.int.spec.ts`.
 */

interface FakeAdapter {
	adapter: DatabaseAdapter;
	calls: string[];
	rows: Map<string, Record<string, unknown>[]>;
}

function makeAdapter(withDropTable = true, withTransaction = true): FakeAdapter {
	const tables = new Set<string>();
	const rows = new Map<string, Record<string, unknown>[]>();
	const calls: string[] = [];
	let autoId = 0;
	const adapter: DatabaseAdapter = {
		async tableExists(name) {
			return tables.has(name);
		},
		async createTable(name) {
			tables.add(name);
			if (!rows.has(name)) rows.set(name, []);
		},
		async ensureColumns() {},
		async ensureIndexes() {},
		async list(name) {
			return [...(rows.get(name) ?? [])];
		},
		async get() {
			return null;
		},
		async count(name, where) {
			const list = rows.get(name) ?? [];
			if (!where) return list.length;
			// Solo `{ col: { exists: true } }`: lo único que usa el diff (F3).
			const column = Object.keys(where)[0];
			return list.filter((r) => r[column] !== undefined && r[column] !== null).length;
		},
		async create(name, data) {
			calls.push(`create:${name}`);
			const entry = { ...data, id: String(++autoId) };
			rows.get(name)?.push(entry);
			return entry;
		},
		async update() {
			return null;
		},
		async delete(name, id) {
			calls.push(`delete:${name}`);
			const list = rows.get(name);
			if (!list) return null;
			const index = list.findIndex((r) => String(r.id) === String(id));
			if (index === -1) return null;
			const [removed] = list.splice(index, 1);
			return removed;
		},
		async dropTable(name) {
			calls.push(`drop:${name}`);
			tables.delete(name);
			rows.delete(name);
		},
		getVersionsTableName(slug, scope) {
			return `_${scope === 'global' ? 'global_' : ''}${slug}_versions`;
		},
		async ensureVersionStore() {},
		...(withTransaction
			? {
				async transaction<T>(fn: (tx: DatabaseAdapter) => Promise<T>): Promise<T> {
					calls.push('transaction');
					return fn(adapter);
				},
			}
			: {}),
		...(withDropTable ? {} : { dropTable: undefined }),
	};
	return { adapter, calls, rows };
}

function makeConfig(adapter: DatabaseAdapter, extra: { versions?: boolean; sessions?: boolean } = {}): FlexiCmsConfig {
	return {
		collections: [{
			slug: 'posts',
			fields: [{ name: 'title', type: 'text' }],
			...(extra.versions ? { versions: true } : {}),
			...(extra.sessions ? { auth: { useSessions: true } } : {}),
		}],
		globals: [],
		db: adapter,
	} as unknown as FlexiCmsConfig;
}

function makeIO() {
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

const MIGRATION_FILE = (name: string, body: string[]) => body.join('\n');

const BASIC_UP_DOWN = [
	'export async function up() {}',
	'export async function down() {}',
	'',
];

let tmpRoot: string;

beforeEach(async () => {
	tmpRoot = await mkdtemp(path.join(tmpdir(), 'flexicms-cli-'));
});

afterEach(async () => {
	await rm(tmpRoot, { recursive: true, force: true });
});

describe('migrations F2 — flexicms migrate (R2.1)', () => {
	it('aplica las pendientes del directorio en orden y las trackea por batch', async () => {
		const { adapter } = makeAdapter();
		adapter.migrationDir = path.join(tmpRoot, 'migrations');
		await mkdir(adapter.migrationDir, { recursive: true });
		await writeFile(path.join(adapter.migrationDir, '2026_11_27_100000_a.mjs'), MIGRATION_FILE('a', BASIC_UP_DOWN));
		await writeFile(path.join(adapter.migrationDir, '2026_11_27_100001_b.mjs'), MIGRATION_FILE('b', BASIC_UP_DOWN));
		const { io, lines } = makeIO();

		const code = await runMigrateCLI(['migrate'], { cwd: tmpRoot, config: makeConfig(adapter), io });

		expect(code).toBe(0);
		expect(lines).toEqual(['Applied: 2026_11_27_100000_a', 'Applied: 2026_11_27_100001_b']);
		const entries = await listAppliedEntries(adapter);
		expect(entries.map((e) => e.batch)).toEqual([1, 1]);
	});

	it('segunda pasada sin pendientes: "No pending migrations."', async () => {
		const { adapter } = makeAdapter();
		adapter.migrationDir = path.join(tmpRoot, 'migrations');
		await mkdir(adapter.migrationDir, { recursive: true });
		await writeFile(path.join(adapter.migrationDir, '2026_11_27_100000_a.mjs'), MIGRATION_FILE('a', BASIC_UP_DOWN));
		const config = makeConfig(adapter);
		const { io, lines } = makeIO();
		await runMigrateCLI(['migrate'], { cwd: tmpRoot, config, io });
		lines.length = 0;

		const code = await runMigrateCLI(['migrate'], { cwd: tmpRoot, config, io });

		expect(code).toBe(0);
		expect(lines).toEqual(['No pending migrations.']);
	});

	it('el fallo de una migración aborta con exit 1 y nombra la migración', async () => {
		const { adapter } = makeAdapter();
		adapter.migrationDir = path.join(tmpRoot, 'migrations');
		await mkdir(adapter.migrationDir, { recursive: true });
		await writeFile(
			path.join(adapter.migrationDir, '2026_11_27_100000_boom.mjs'),
			['export async function up() { throw new Error("kaboom"); }', 'export async function down() {}', ''].join('\n'),
		);
		const { io, errors } = makeIO();

		const code = await runMigrateCLI(['migrate'], { cwd: tmpRoot, config: makeConfig(adapter), io });

		expect(code).toBe(1);
		expect(errors[0]).toContain('2026_11_27_100000_boom');
		expect(errors[0]).toContain('kaboom');
	});

	it('destructivos declarados: sin --accept-data-loss aborta (CI sin flag); con él aplica (R4.3)', async () => {
		const { adapter } = makeAdapter();
		adapter.migrationDir = path.join(tmpRoot, 'migrations');
		await mkdir(adapter.migrationDir, { recursive: true });
		// Datos reales en la columna que la migración declara dropear.
		await adapter.createTable('posts', []);
		await adapter.create('posts', { legacy: 'x' });
		await adapter.create('posts', { legacy: 'y' });
		await writeFile(
			path.join(adapter.migrationDir, '2026_11_27_100001_prune.mjs'),
			[
				'export async function up() {}',
				'export const destructive = [{ kind: "dropColumn", table: "posts", column: "legacy" }];',
				'',
			].join('\n'),
		);
		const config = makeConfig(adapter);

		const refused = makeIO();
		expect(await runMigrateCLI(['migrate'], { cwd: tmpRoot, config, io: refused.io })).toBe(1);
		expect(refused.errors.some((e) => e.includes('DATA LOSS WARNING'))).toBe(true);
		expect(refused.errors.some((e) => e.includes('"legacy"'))).toBe(true);
		expect(refused.errors.some((e) => e.includes('2 rows with data'))).toBe(true);
		expect(refused.errors.some((e) => e.includes('no fue confirmada'))).toBe(true);
		// Nada trackeado: el abort es real.
		expect((await listAppliedEntries(adapter)).map((e) => e.name)).toEqual([]);

		const forced = makeIO();
		expect(await runMigrateCLI(['migrate', '--accept-data-loss'], { cwd: tmpRoot, config, io: forced.io })).toBe(0);
		expect(forced.lines).toEqual(['Applied: 2026_11_27_100001_prune']);
		expect((await listAppliedEntries(adapter)).map((e) => e.name)).toEqual(['2026_11_27_100001_prune']);
	});
});

describe('migrations F2/F4 — flexicms migrate:create (R2.2)', () => {
	it('sin cambios detectados y sin TTY: plantilla en blanco con aviso', async () => {
		const { adapter } = makeAdapter();
		// La entidad ya existe y el fake no tiene introspección: diff vacío.
		await adapter.createTable('posts', []);
		const { io, lines } = makeIO();

		const code = await runMigrateCLI(['migrate:create', 'Add Title Field!'], { cwd: tmpRoot, config: makeConfig(adapter), io });

		expect(code).toBe(0);
		expect(lines[0]).toBe('No schema changes detected: se crea una migración en blanco (usa --skip-empty en CI para omitirla).');
		expect(lines[1]).toMatch(/^Migration created: src[\\/]migrations[\\/]\d{4}_\d{2}_\d{2}_\d{6}_add_title_field\.ts$/);
		const dir = path.join(tmpRoot, 'src', 'migrations');
		const files = await import('node:fs/promises').then((fs) => fs.readdir(dir));
		expect(files).toEqual([expect.stringMatching(/^\d{4}_\d{2}_\d{2}_\d{6}_add_title_field\.ts$/)]);
		const content = await import('node:fs/promises').then((fs) => fs.readFile(path.join(dir, files[0]), 'utf8'));
		expect(content).toBe(MIGRATION_TEMPLATE);
		expect(content).toContain('MigrateUpArgs');
		expect(content).toContain('MigrateDownArgs');
	});

	it('reutiliza un directorio de ubicación común si ya existe (migrations/)', async () => {
		const { adapter } = makeAdapter();
		const dir = path.join(tmpRoot, 'migrations');
		await mkdir(dir, { recursive: true });
		const { io, lines } = makeIO();

		const code = await runMigrateCLI(['migrate:create'], { cwd: tmpRoot, config: makeConfig(adapter), io });

		expect(code).toBe(0);
		expect(lines[0]).toMatch(/^Migration created: migrations[\\/]\d{4}_\d{2}_\d{2}_\d{6}\.ts$/);
	});

	it('un flag desconocido es exit 1 con error explícito', async () => {
		const { adapter } = makeAdapter();
		const { io, errors } = makeIO();

		const code = await runMigrateCLI(['migrate:create', 'x', '--nope'], { cwd: tmpRoot, config: makeConfig(adapter), io });

		expect(code).toBe(1);
		expect(errors[0]).toContain('Flag desconocido');
	});
});

describe('migrations F4 — migrate:create con diff config ↔ DB (R2.2)', () => {
	/**
	 * Fake con introspección real (`listColumns` + `columnTypeOf`, perfil
	 * PostgreSQL): soporta el diff DDL completo (R4.1 al generar).
	 */
	function makeDDLAdapter(existing: Record<string, Array<{ column: string; type: string }>> = {}): FakeAdapter {
		const base = makeAdapter(true, true);
		const calls = base.calls;
		const columns = new Map(Object.entries(existing).map(([table, list]) => [table, list.map((c) => ({ ...c }))]));
		const adapter: DatabaseAdapter = {
			...base.adapter,
			async listColumns(name: string) {
				return [...(columns.get(name) ?? [])];
			},
			columnTypeOf(field: { type: string }) {
				return field.type === 'text' ? 'TEXT' : 'JSONB';
			},
			async dropColumn(name: string, column: string) {
				calls.push(`dropColumn:${name}:${column}`);
				const list = columns.get(name);
				if (list) {
					const index = list.findIndex((c) => c.column === column);
					if (index !== -1) list.splice(index, 1);
				}
			},
		};
		return { adapter, calls, rows: base.rows };
	}

	async function readCreatedFile(): Promise<{ name: string; content: string }> {
		const dir = path.join(tmpRoot, 'migrations');
		const files = await import('node:fs/promises').then((fs) => fs.readdir(dir));
		expect(files).toHaveLength(1);
		const content = await import('node:fs/promises').then((fs) => fs.readFile(path.join(dir, files[0]), 'utf8'));
		return { name: files[0], content };
	}

	it('genera la snapshot para una colección nueva: createTable + índices + down con dropTable', async () => {
		const { adapter } = makeDDLAdapter();
		await mkdir(path.join(tmpRoot, 'migrations'), { recursive: true });
		const { io, lines } = makeIO();

		const code = await runMigrateCLI(['migrate:create', 'init'], { cwd: tmpRoot, config: makeConfig(adapter), io });

		expect(code).toBe(0);
		expect(lines[0]).toMatch(/^Migration created: migrations[\\/]\d{4}_\d{2}_\d{2}_\d{6}_init\.ts$/);
		expect(lines.some((l) => l.includes('colección nueva: posts'))).toBe(true);
		const { content } = await readCreatedFile();
		// Snapshot de campos efectivos + DDL vía adapter (fuente única de tipos).
		expect(content).toContain('const POSTS_FIELDS =');
		expect(content).toContain('"type": "text"');
		expect(content).toContain("await db.createTable('posts', POSTS_FIELDS);");
		expect(content).toContain("await db.ensureIndexes('posts', POSTS_FIELDS);");
		expect(content).toContain("await db.dropTable?.('posts');");
		// Sin destructivos: no hay declaración ni warning.
		expect(content).not.toContain('export const destructive');
		expect(lines.join('\n')).not.toContain('DATA LOSS WARNING');
	});

	it('declara destructive para drops y cambios de tipo detectados, con warning al generar (R4.1)', async () => {
		const { adapter, rows } = makeDDLAdapter({
			posts: [
				{ column: 'id', type: 'TEXT' },
				{ column: 'createdAt', type: 'TIMESTAMPTZ' },
				{ column: 'updatedAt', type: 'TIMESTAMPTZ' },
				{ column: 'title', type: 'JSONB' },
				{ column: 'legacy', type: 'TEXT' },
			],
		});
		await adapter.createTable('posts', []);
		await adapter.create('posts', { legacy: 'dato' });
		await mkdir(path.join(tmpRoot, 'migrations'), { recursive: true });
		void rows;
		const { io, lines, errors } = makeIO();

		const code = await runMigrateCLI(['migrate:create', 'prune'], { cwd: tmpRoot, config: makeConfig(adapter), io });

		expect(code).toBe(0);
		const { content } = await readCreatedFile();
		// `title` JSONB ↔ TEXT (config pide text): typeChange; `legacy` retirada: dropColumn.
		expect(content).toContain('export const destructive');
		expect(content).toContain('"kind": "dropColumn"');
		expect(content).toContain('"column": "legacy"');
		expect(content).toContain('"kind": "typeChange"');
		expect(content).toContain('"from": "jsonb"');
		expect(content).toContain('"to": "text"');
		expect(content).toContain("await db.dropColumn?.('posts', 'legacy');");
		expect(content).toContain("await db.dropColumn?.('posts', 'title');");
		expect(content).toContain("await db.ensureColumns('posts', POSTS_FIELDS);");
		// R4.1 al generar: warning con conteo contra la DB real.
		expect(errors.some((e) => e.includes('DATA LOSS WARNING'))).toBe(true);
		expect(errors.some((e) => e.includes('"legacy"'))).toBe(true);
		expect(errors.some((e) => e.includes('1 rows with data'))).toBe(true);
		expect(lines.some((l) => l.includes('columnas retiradas en posts: legacy'))).toBe(true);
	});

	it('un global nuevo genera createTable + doc singleton con defaults', async () => {
		const { adapter } = makeDDLAdapter();
		await mkdir(path.join(tmpRoot, 'migrations'), { recursive: true });
		const config: FlexiCmsConfig = {
			collections: [],
			globals: [{ slug: 'site-settings', fields: [{ name: 'siteName', type: 'text' }] }],
			db: adapter,
		} as unknown as FlexiCmsConfig;
		const { io } = makeIO();

		const code = await runMigrateCLI(['migrate:create', 'add_global'], { cwd: tmpRoot, config, io });

		expect(code).toBe(0);
		const { content } = await readCreatedFile();
		expect(content).toContain("await db.createTable('site-settings', SITE_SETTINGS_FIELDS);");
		expect(content).toContain("await db.create('site-settings', { id: 'site-settings'");
		expect(content).toContain('"siteName"');
	});

	it('--skip-empty sin cambios no crea el archivo (CI)', async () => {
		const { adapter } = makeDDLAdapter({
			posts: [
				{ column: 'id', type: 'TEXT' },
				{ column: 'createdAt', type: 'TIMESTAMPTZ' },
				{ column: 'updatedAt', type: 'TIMESTAMPTZ' },
				{ column: 'title', type: 'TEXT' },
			],
		});
		await adapter.createTable('posts', []);
		await mkdir(path.join(tmpRoot, 'migrations'), { recursive: true });
		const { io, lines } = makeIO();

		const code = await runMigrateCLI(['migrate:create', 'noop', '--skip-empty'], { cwd: tmpRoot, config: makeConfig(adapter), io });

		expect(code).toBe(0);
		expect(lines).toEqual(['No schema changes detected (--skip-empty): no se crea la migración.']);
		const files = await import('node:fs/promises').then((fs) => fs.readdir(path.join(tmpRoot, 'migrations')));
		expect(files).toEqual([]);
	});

	it('perfil sin introspección (MongoDB): diff vacío con la entidad existente y plantilla de transformación al crear', async () => {
		// Sin `listColumns`/`columnTypeOf` (perfil Mongo) una entidad existente
		// no genera diff: la colección nueva sí, con la plantilla de transformación.
		const { adapter } = makeAdapter();
		await adapter.createTable('posts', []);
		await mkdir(path.join(tmpRoot, 'migrations'), { recursive: true });
		const config = makeConfig(adapter);
		(config.collections as { slug: string; fields: unknown[] }[]).push({
			slug: 'comments',
			fields: [{ name: 'body', type: 'text' }],
		});
		const { io, lines } = makeIO();

		const code = await runMigrateCLI(['migrate:create', 'tpl'], { cwd: tmpRoot, config, io });

		expect(code).toBe(0);
		const { content } = await readCreatedFile();
		expect(content).toContain("await db.createTable('comments', COMMENTS_FIELDS);");
		expect(content).toContain('Plantilla de transformación');
		expect(content).toContain('for (const doc of await db.list("posts"))');
		expect(lines.some((l) => l.includes('colección nueva: comments'))).toBe(true);
	});
});

describe('migrations F4 — avisos del runner enrutados por el CLI (R3.1, R5.2)', () => {
	it('migrate con adapter sin transacciones imprime el aviso de modo degradado', async () => {
		const { adapter } = makeAdapter(true, false);
		adapter.migrationDir = path.join(tmpRoot, 'migrations');
		await mkdir(adapter.migrationDir, { recursive: true });
		await writeFile(path.join(adapter.migrationDir, '2026_12_10_100000_plain.mjs'), MIGRATION_FILE('plain', BASIC_UP_DOWN));
		const { io, errors } = makeIO();

		const code = await runMigrateCLI(['migrate'], { cwd: tmpRoot, config: makeConfig(adapter), io });

		expect(code).toBe(0);
		expect(errors.some((e) => e.includes('sin rollback automático'))).toBe(true);
		expect(errors.some((e) => e.includes('spec migrations R3.1'))).toBe(true);
	});
});

describe('migrations F2 — flexicms migrate:status (R2.3)', () => {
	it('muestra aplicadas con batch y pendientes', async () => {
		const { adapter } = makeAdapter();
		adapter.migrationDir = path.join(tmpRoot, 'migrations');
		await mkdir(adapter.migrationDir, { recursive: true });
		await writeFile(path.join(adapter.migrationDir, '2026_11_27_100000_a.mjs'), MIGRATION_FILE('a', BASIC_UP_DOWN));
		const config = makeConfig(adapter);
		const { io, lines } = makeIO();
		await runMigrateCLI(['migrate'], { cwd: tmpRoot, config, io });
		await writeFile(path.join(adapter.migrationDir, '2026_11_27_100001_b.mjs'), MIGRATION_FILE('b', BASIC_UP_DOWN));
		lines.length = 0;

		const code = await runMigrateCLI(['migrate:status'], { cwd: tmpRoot, config, io });

		expect(code).toBe(0);
		expect(lines).toEqual([
			'Migraciones (migrations)',
			'Aplicadas:',
			'  2026_11_27_100000_a  (batch 1)',
			'Pendientes:',
			'  2026_11_27_100001_b',
		]);
	});

	it('buildMigrationStatus expone el estado sin renderizar', async () => {
		const { adapter } = makeAdapter();
		adapter.migrationDir = path.join(tmpRoot, 'migrations');
		await mkdir(adapter.migrationDir, { recursive: true });
		await writeFile(path.join(adapter.migrationDir, '2026_11_27_100000_a.mjs'), MIGRATION_FILE('a', BASIC_UP_DOWN));
		await runMigrateCLI(['migrate'], { cwd: tmpRoot, config: makeConfig(adapter), io: makeIO().io });

		const status = await buildMigrationStatus({ cwd: tmpRoot, config: makeConfig(adapter) });

		expect(status.dir).toBe(path.join(tmpRoot, 'migrations'));
		expect(status.applied.map((e) => e.name)).toEqual(['2026_11_27_100000_a']);
		expect(status.pending).toEqual([]);
	});
});

describe('migrations F2 — flexicms migrate:down / reset / refresh (R2.4–R2.6)', () => {
	async function seedTwoBatches(adapter: DatabaseAdapter, config: FlexiCmsConfig) {
		adapter.migrationDir = path.join(tmpRoot, 'migrations');
		await mkdir(adapter.migrationDir, { recursive: true });
		await writeFile(path.join(adapter.migrationDir, '2026_11_27_100000_a.mjs'), MIGRATION_FILE('a', BASIC_UP_DOWN));
		await runMigrateCLI(['migrate'], { cwd: tmpRoot, config, io: makeIO().io });
		await writeFile(path.join(adapter.migrationDir, '2026_11_27_100001_b.mjs'), MIGRATION_FILE('b', BASIC_UP_DOWN));
		await runMigrateCLI(['migrate'], { cwd: tmpRoot, config, io: makeIO().io });
	}

	it('migrate:down revierte solo el último batch', async () => {
		const { adapter } = makeAdapter();
		const config = makeConfig(adapter);
		await seedTwoBatches(adapter, config);
		const { io, lines } = makeIO();

		const code = await runMigrateCLI(['migrate:down'], { cwd: tmpRoot, config, io });

		expect(code).toBe(0);
		expect(lines).toEqual(['Reverted: 2026_11_27_100001_b']);
		const entries = await listAppliedEntries(adapter);
		expect(entries.map((e) => e.name)).toEqual(['2026_11_27_100000_a']);
	});

	it('migrate:down sin nada aplicado lo comunica y devuelve 0', async () => {
		const { adapter } = makeAdapter();
		adapter.migrationDir = path.join(tmpRoot, 'migrations');
		await mkdir(adapter.migrationDir, { recursive: true });
		const { io, lines } = makeIO();

		const code = await runMigrateCLI(['migrate:down'], { cwd: tmpRoot, config: makeConfig(adapter), io });

		expect(code).toBe(0);
		expect(lines).toEqual(['No migrations to revert.']);
	});

	it('migrate:reset revierte todas en orden inverso', async () => {
		const { adapter } = makeAdapter();
		const config = makeConfig(adapter);
		await seedTwoBatches(adapter, config);
		const { io, lines } = makeIO();

		const code = await runMigrateCLI(['migrate:reset'], { cwd: tmpRoot, config, io });

		expect(code).toBe(0);
		expect(lines).toEqual(['Reverted: 2026_11_27_100001_b', 'Reverted: 2026_11_27_100000_a']);
		expect(await listAppliedEntries(adapter)).toEqual([]);
	});

	it('migrate:refresh revierte todas y las vuelve a aplicar', async () => {
		const { adapter } = makeAdapter();
		const config = makeConfig(adapter);
		await seedTwoBatches(adapter, config);
		const { io, lines } = makeIO();

		const code = await runMigrateCLI(['migrate:refresh'], { cwd: tmpRoot, config, io });

		expect(code).toBe(0);
		expect(lines).toEqual([
			'Reverted: 2026_11_27_100001_b',
			'Reverted: 2026_11_27_100000_a',
			'Applied: 2026_11_27_100000_a',
			'Applied: 2026_11_27_100001_b',
		]);
		const entries = await listAppliedEntries(adapter);
		expect(entries.map((e) => e.name)).toEqual(['2026_11_27_100000_a', '2026_11_27_100001_b']);
	});
});

describe('migrations F2 — flexicms migrate:fresh (R2.7)', () => {
	it('dropea las entidades de la config (versions, sesiones, tracking) y re-aplica', async () => {
		const { adapter } = makeAdapter();
		adapter.migrationDir = path.join(tmpRoot, 'migrations');
		await mkdir(adapter.migrationDir, { recursive: true });
		await writeFile(path.join(adapter.migrationDir, '2026_11_27_100000_a.mjs'), MIGRATION_FILE('a', BASIC_UP_DOWN));
		const config = makeConfig(adapter, { versions: true, sessions: true });
		await runMigrateCLI(['migrate'], { cwd: tmpRoot, config, io: makeIO().io });
		// Entidades pre-existentes de la config (como las crearía ensureSchema).
		await adapter.createTable('posts', []);
		await adapter.createTable('_posts_versions', []);
		await adapter.createTable('flexicms_sessions', []);
		const { io, lines } = makeIO();

		const code = await runMigrateCLI(['migrate:fresh'], { cwd: tmpRoot, config, io });

		expect(code).toBe(0);
		expect(lines).toEqual([
			'Dropped: _posts_versions',
			'Dropped: posts',
			'Dropped: flexicms_sessions',
			'Dropped: _flexicms_migrations',
			'Applied: 2026_11_27_100000_a',
		]);
	});

	it('sin dropTable es error explícito y exit 1 (adapter-interface R1.2)', async () => {
		const { adapter } = makeAdapter(false);
		const { io, errors } = makeIO();

		const code = await runMigrateCLI(['migrate:fresh'], { cwd: tmpRoot, config: makeConfig(adapter), io });

		expect(code).toBe(1);
		expect(errors[0]).toContain('dropTable');
	});
});

describe('migrations F2 — despacho y carga de config', () => {
	it('comando desconocido: exit 1 con usage', async () => {
		const { adapter } = makeAdapter();
		const { io, errors } = makeIO();

		const code = await runMigrateCLI(['migrate:nope'], { cwd: tmpRoot, config: makeConfig(adapter), io });

		expect(code).toBe(1);
		expect(errors[0]).toContain('Comando desconocido');
		expect(errors[1]).toContain('Uso: flexicms');
	});

	it('sin comando: usage y exit 1; --help: usage y exit 0', async () => {
		const { adapter } = makeAdapter();
		const noArgs = makeIO();
		expect(await runMigrateCLI([], { cwd: tmpRoot, config: makeConfig(adapter), io: noArgs.io })).toBe(1);
		expect(noArgs.lines[0]).toContain('Uso: flexicms');

		const help = makeIO();
		expect(await runMigrateCLI(['--help'], { cwd: tmpRoot, config: makeConfig(adapter), io: help.io })).toBe(0);
	});

	it('loadFlexicmsConfigFile carga flexicms.config.ts del cwd', async () => {
		await writeFile(
			path.join(tmpRoot, 'flexicms.config.ts'),
			['export default {', '  collections: [],', '  globals: [],', '  db: {},', '};', ''].join('\n'),
		);

		const config = await loadFlexicmsConfigFile(tmpRoot);

		expect(config.db).toBeDefined();
		expect(config.collections).toEqual([]);
	});

	it('loadFlexicmsConfigFile sin config es error explícito', async () => {
		await expect(loadFlexicmsConfigFile(tmpRoot)).rejects.toThrow(/No se encontró flexicms\.config/);
	});

	it('sin config en cwd, un comando falla con error claro (exit 1)', async () => {
		const { io, errors } = makeIO();

		const code = await runMigrateCLI(['migrate'], { cwd: tmpRoot, io });

		expect(code).toBe(1);
		expect(errors[0]).toMatch(/No se encontró flexicms\.config/);
	});
});
