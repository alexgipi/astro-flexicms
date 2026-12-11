import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
	COMMON_MIGRATION_DIRS,
	MIGRATIONS_TABLE,
	appliedInBatch,
	generateMigrationName,
	lastAppliedBatch,
	listApplied,
	listAppliedEntries,
	loadMigrations,
	migrationTimestamp,
	resolveMigrationDir,
	revertMigrations,
	runMigrations,
} from '../src/migrate';
import {
	META_TABLE,
	migrationsApplied,
	readSchemaPushMarker,
	recordSchemaPushMarker,
} from '../src/schema-diff';
import type { MigrateUpArgs, Migration } from '../src/migrate';
import { postgresAdapter } from '../src/postgres';
import { mongoAdapter } from '../src/mongo';
import type { DatabaseAdapter } from '../src/types';
import type { FlexiCms } from '@flexicms/core/local-api/types';

/**
 * spec `specs/database/migrations/` Fases 1–2 — formato (`up`/`down` +
 * `MigrateUpArgs`), carga desde `migrationDir`, cableado en ambos adapters,
 * naming por timestamp y tracking por batch. La transaccionalidad por
 * migración ya estaba cubierta por `migrate.test.ts` (adapter-interface F2);
 * aquí se verifica sobre el formato nuevo.
 */

interface FakeAdapter {
	adapter: DatabaseAdapter;
	calls: string[];
	rows: Map<string, Record<string, unknown>[]>;
}

function makeAdapter(withTransaction = true): FakeAdapter {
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
		...(withTransaction
			? {
				async transaction<T>(fn: (tx: DatabaseAdapter) => Promise<T>): Promise<T> {
					calls.push('transaction');
					return fn(adapter);
				},
			}
			: {}),
	};
	return { adapter, calls, rows };
}

let tmpRoot: string;

beforeEach(async () => {
	tmpRoot = await mkdtemp(path.join(tmpdir(), 'flexicms-migrations-'));
});

afterEach(async () => {
	await rm(tmpRoot, { recursive: true, force: true });
});

describe('migrations F1 — formato (R1.1–R1.2)', () => {
	it('up recibe { flexicms, req, db, session }; db es el adapter acotado a la transacción', async () => {
		const { adapter, calls } = makeAdapter(true);
		const flexicms = { config: {} } as unknown as FlexiCms;
		let captured: MigrateUpArgs | undefined;
		const migration: Migration = {
			name: '2026_11_27_000000_args',
			up: async (args) => {
				captured = args;
				calls.push('up:ran');
			},
		};

		await runMigrations({ adapter, flexicms, migrations: [migration] });

		expect(captured).toBeDefined();
		expect(captured!.flexicms).toBe(flexicms);
		expect(captured!.req.flexicms).toBe(flexicms);
		// El fake entrega el mismo adapter como tx: prueba el handoff `db: tx`.
		expect(captured!.db).toBe(adapter);
		expect(captured!.session).toBeUndefined();
		// `up` corre dentro de la transacción, junto con el tracking.
		expect(calls).toEqual(['transaction', 'up:ran', 'create:_flexicms_migrations']);
	});

	it('sin options.flexicms, req.flexicms es la referencia mínima', async () => {
		const { adapter } = makeAdapter(true);
		let captured: MigrateUpArgs | undefined;
		await runMigrations({
			adapter,
			migrations: [{ name: '2026_11_27_000000_min', up: async (args) => { captured = args; } }],
		});
		expect(captured!.flexicms).toEqual({});
		expect(captured!.req.flexicms).toBe(captured!.flexicms);
	});

	it('el fallo de una migración aborta sin trackearla', async () => {
		const { adapter } = makeAdapter(true);
		const failing: Migration = {
			name: '2026_11_27_000002_fail',
			up: async () => {
				throw new Error('boom');
			},
		};
		await expect(runMigrations({ adapter, migrations: [failing] })).rejects.toThrow('boom');
		expect(await listApplied(adapter)).toEqual([]);
	});
});

describe('migrations F1 — naming por timestamp (R1.4)', () => {
	it('migrationTimestamp produce YYYY_MM_DD_HHMMSS (orden lexicográfico = cronológico)', () => {
		expect(migrationTimestamp(new Date(2026, 10, 27, 9, 5, 3))).toBe('2026_11_27_090503');
	});

	it('generateMigrationName normaliza el slug opcional', () => {
		const date = new Date(2026, 10, 27, 9, 5, 3);
		expect(generateMigrationName('Add Title Field!', date)).toBe('2026_11_27_090503_add_title_field');
	});

	it('generateMigrationName sin nombre (o vacío) produce solo el timestamp', () => {
		const date = new Date(2026, 10, 27, 9, 5, 3);
		expect(generateMigrationName(undefined, date)).toBe('2026_11_27_090503');
		expect(generateMigrationName('   ', date)).toBe('2026_11_27_090503');
	});
});

describe('migrations F1 — resolveMigrationDir (R1.3)', () => {
	it('usa el directorio explícito (resuelto contra cwd)', async () => {
		const explicit = path.join(tmpRoot, 'custom-migrations');
		await mkdir(explicit, { recursive: true });
		expect(await resolveMigrationDir('custom-migrations', tmpRoot)).toBe(explicit);
	});

	it('un migrationDir explícito inexistente es error explícito, nunca silencio', async () => {
		await expect(resolveMigrationDir('missing-dir', tmpRoot)).rejects.toThrow(/missing-dir/);
	});

	it('busca ubicaciones comunes en orden: src/migrations > migrations > dist/migrations', async () => {
		expect(COMMON_MIGRATION_DIRS).toEqual(['src/migrations', 'migrations', 'dist/migrations']);

		await mkdir(path.join(tmpRoot, 'src', 'migrations'), { recursive: true });
		await mkdir(path.join(tmpRoot, 'migrations'), { recursive: true });
		expect(await resolveMigrationDir(undefined, tmpRoot)).toBe(path.join(tmpRoot, 'src', 'migrations'));

		await rm(path.join(tmpRoot, 'src'), { recursive: true });
		expect(await resolveMigrationDir(undefined, tmpRoot)).toBe(path.join(tmpRoot, 'migrations'));

		await mkdir(path.join(tmpRoot, 'dist', 'migrations'), { recursive: true });
		await rm(path.join(tmpRoot, 'migrations'), { recursive: true });
		expect(await resolveMigrationDir(undefined, tmpRoot)).toBe(path.join(tmpRoot, 'dist', 'migrations'));

		await rm(path.join(tmpRoot, 'dist'), { recursive: true });
		expect(await resolveMigrationDir(undefined, tmpRoot)).toBeNull();
	});
});

describe('migrations F1 — loadMigrations (R1.3)', () => {
	it('carga archivos ordenados por nombre, con el nombre derivado del archivo', async () => {
		const dir = path.join(tmpRoot, 'migrations');
		await mkdir(dir, { recursive: true });
		await writeFile(path.join(dir, '2026_11_27_100001_second.mjs'), 'export async function up() {}\nexport async function down() {}\n');
		await writeFile(path.join(dir, '2026_11_27_100000_first.mjs'), 'export async function up() {}\n');

		const migrations = await loadMigrations(dir);

		expect(migrations.map((m) => m.name)).toEqual(['2026_11_27_100000_first', '2026_11_27_100001_second']);
		expect(typeof migrations[0].up).toBe('function');
		expect(migrations[0].down).toBeUndefined();
		expect(typeof migrations[1].down).toBe('function');
	});

	it('omite .d.ts y archivos que no son de migración', async () => {
		const dir = path.join(tmpRoot, 'migrations');
		await mkdir(dir, { recursive: true });
		await writeFile(path.join(dir, '2026_11_27_100000_real.mjs'), 'export async function up() {}\n');
		await writeFile(path.join(dir, '2026_11_27_100002_types.d.ts'), 'export declare const x: number;\n');
		await writeFile(path.join(dir, 'notes.txt'), 'not a migration\n');

		const migrations = await loadMigrations(dir);
		expect(migrations.map((m) => m.name)).toEqual(['2026_11_27_100000_real']);
	});

	it('falla con error explícito si un archivo no exporta up', async () => {
		const dir = path.join(tmpRoot, 'migrations');
		await mkdir(dir, { recursive: true });
		await writeFile(path.join(dir, '2026_11_27_100003_bad.mjs'), 'export const up = 42;\n');
		await expect(loadMigrations(dir)).rejects.toThrow('2026_11_27_100003_bad.mjs');
	});

	it('falla con error explícito si down no es función', async () => {
		const dir = path.join(tmpRoot, 'migrations');
		await mkdir(dir, { recursive: true });
		await writeFile(path.join(dir, '2026_11_27_100004_weird.mjs'), 'export async function up() {}\nexport const down = "no";\n');
		await expect(loadMigrations(dir)).rejects.toThrow(/`down` debe ser una función/);
	});
});

describe('migrations F1 — cableado de migrationDir en adapters (R1.3)', () => {
	it('postgresAdapter propaga migrationDir de sus opciones', () => {
		const adapter = postgresAdapter({
			pool: { connectionString: 'postgres://localhost:5432/flexicms_test' },
			migrationDir: 'db/migrations',
		});
		expect(adapter.migrationDir).toBe('db/migrations');
	});

	it('postgresAdapter sin migrationDir no fija el atributo', () => {
		const adapter = postgresAdapter({ pool: { connectionString: 'postgres://localhost:5432/flexicms_test' } });
		expect(adapter.migrationDir).toBeUndefined();
	});

	it('mongoAdapter propaga migrationDir de sus opciones', () => {
		const adapter = mongoAdapter({ url: 'mongodb://127.0.0.1:27017', migrationDir: 'mongo/migrations' });
		expect(adapter.migrationDir).toBe('mongo/migrations');
	});

	it('runMigrations lee migrationDir del adapter cuando options no lo trae', async () => {
		const { adapter } = makeAdapter();
		const dir = path.join(tmpRoot, 'migrations');
		await mkdir(dir, { recursive: true });
		await writeFile(path.join(dir, '2026_11_27_100000_file.mjs'), 'export async function up() {}\n');
		adapter.migrationDir = dir;

		const ran = await runMigrations({ adapter, migrations: [] });

		expect(ran).toEqual(['2026_11_27_100000_file']);
	});
});

describe('migrations F1 — orden y mezcla array + directorio (R2.1)', () => {
	it('ordena por nombre mezclando array en memoria y directorio', async () => {
		const { adapter } = makeAdapter();
		const dir = path.join(tmpRoot, 'migrations');
		await mkdir(dir, { recursive: true });
		await writeFile(path.join(dir, '2026_11_27_000001_file.mjs'), 'export async function up() {}\n');

		const ran = await runMigrations({
			adapter,
			migrationDir: dir,
			migrations: [{ name: '2026_11_27_000000_mem', up: async () => {} }],
		});

		expect(ran).toEqual(['2026_11_27_000000_mem', '2026_11_27_000001_file']);
		// Tracking: la segunda pasada no reaplica nada.
		expect(await runMigrations({
			adapter,
			migrationDir: dir,
			migrations: [{ name: '2026_11_27_000000_mem', up: async () => {} }],
		})).toEqual([]);
		expect(await listApplied(adapter)).toEqual(['2026_11_27_000000_mem', '2026_11_27_000001_file']);
	});

	it('nombre duplicado entre array y directorio es error explícito', async () => {
		const { adapter } = makeAdapter();
		const dir = path.join(tmpRoot, 'migrations');
		await mkdir(dir, { recursive: true });
		await writeFile(path.join(dir, '2026_11_27_000001_file.mjs'), 'export async function up() {}\n');

		await expect(runMigrations({
			adapter,
			migrationDir: dir,
			migrations: [{ name: '2026_11_27_000001_file', up: async () => {} }],
		})).rejects.toThrow(/duplicada/);
	});
});

describe('migrations F2 — batches y errores con nombre (R2.1, R2.4)', () => {
	it('cada pasada de runMigrations asigna un batch nuevo y correlativo', async () => {
		const { adapter } = makeAdapter(true);
		const a: Migration = { name: '2026_11_27_100000_a', up: async () => {} };
		await runMigrations({ adapter, migrations: [a] });
		const b: Migration = { name: '2026_11_27_100001_b', up: async () => {} };
		await runMigrations({ adapter, migrations: [a, b] });

		const entries = await listAppliedEntries(adapter);
		expect(entries).toEqual([
			{ name: '2026_11_27_100000_a', batch: 1 },
			{ name: '2026_11_27_100001_b', batch: 2 },
		]);
		expect(await lastAppliedBatch(adapter)).toBe(2);
		expect(await appliedInBatch(adapter, 2)).toEqual(['2026_11_27_100001_b']);
		expect(await appliedInBatch(adapter, 1)).toEqual(['2026_11_27_100000_a']);
	});

	it('sin pendientes no consume batch (idempotente de pasada vacía)', async () => {
		const { adapter } = makeAdapter(true);
		const a: Migration = { name: '2026_11_27_100000_a', up: async () => {} };
		await runMigrations({ adapter, migrations: [a] });
		await runMigrations({ adapter, migrations: [a] });

		expect(await lastAppliedBatch(adapter)).toBe(1);
	});

	it('el error de up queda enriquecido con el nombre de la migración', async () => {
		const { adapter } = makeAdapter(true);
		const failing: Migration = {
			name: '2026_11_27_100000_fail',
			up: async () => {
				throw new Error('kaboom');
			},
		};

		await expect(runMigrations({ adapter, migrations: [failing] }))
			.rejects.toThrow(/La migración "2026_11_27_100000_fail" falló .*kaboom/);
	});

	it('el error de down queda enriquecido con el nombre de la migración', async () => {
		const { adapter } = makeAdapter(true);
		const a: Migration = {
			name: '2026_11_27_100000_a',
			up: async () => {},
			down: async () => {
				throw new Error('undo-kaboom');
			},
		};
		await runMigrations({ adapter, migrations: [a] });

		await expect(revertMigrations({ adapter, migrations: [a] }, ['2026_11_27_100000_a']))
			.rejects.toThrow(/La migración "2026_11_27_100000_a" no se pudo revertir.*undo-kaboom/);
	});
});

describe('migrations F3 — re-verificación de destructivos al aplicar/revertir (R4.1, R4.3)', () => {
	/** Tabla `posts` con 2 filas con datos en `legacy` y 1 sin. */
	async function seedPosts(adapter: DatabaseAdapter): Promise<void> {
		await adapter.createTable('posts', []);
		await adapter.create('posts', { title: 'a', legacy: 'x' });
		await adapter.create('posts', { title: 'b', legacy: 'y' });
		await adapter.create('posts', { title: 'c' });
	}

	it('columna con datos, CI sin TTY ni flag: aborta con error explícito y no aplica', async () => {
		const { adapter } = makeAdapter(true);
		await seedPosts(adapter);
		const migration: Migration = {
			name: '2026_11_27_100000_prune',
			up: async () => {},
			destructive: [{ kind: 'dropColumn', table: 'posts', column: 'legacy' }],
		};

		await expect(runMigrations({ adapter, migrations: [migration] }))
			.rejects.toThrow(/"2026_11_27_100000_prune".*no fue confirmada \(non-interactive\)/);
		// Re-verificación real: nada trackeado, nada aplicado.
		expect(await listApplied(adapter)).toEqual([]);
	});

	it('columna con datos, prompt y/N: "y" aplica tras el warning; "n" aborta', async () => {
		const { adapter } = makeAdapter(true);
		await seedPosts(adapter);
		const logs: string[] = [];
		const questions: string[] = [];
		const migration: Migration = {
			name: '2026_11_27_100000_prune',
			up: async () => {},
			destructive: [{ kind: 'dropColumn', table: 'posts', column: 'legacy' }],
		};

		const accepted = await runMigrations({
			adapter,
			migrations: [migration],
			dataLoss: {
				prompt: async (question) => {
					questions.push(question);
					return true;
				},
				log: (message) => void logs.push(message),
			},
		});

		expect(accepted).toEqual(['2026_11_27_100000_prune']);
		expect(logs[0]).toContain('DATA LOSS WARNING');
		expect(logs[0]).toContain('"legacy"');
		expect(logs[0]).toContain('2 rows with data');
		expect(questions).toEqual(['Accept warnings and apply the migration? (y/N)']);

		// "n" en el prompt: declined, nada aplicado.
		const { adapter: second } = makeAdapter(true);
		await seedPosts(second);
		await expect(runMigrations({
			adapter: second,
			migrations: [migration],
			dataLoss: { prompt: async () => false },
		})).rejects.toThrow(/no fue confirmada \(declined\)/);
		expect(await listApplied(second)).toEqual([]);
	});

	it('columna sin datos (R4.5): aplica sin prompt ni warning', async () => {
		const { adapter } = makeAdapter(true);
		await adapter.createTable('posts', []);
		await adapter.create('posts', { title: 'a', legacy: null });
		const prompt = async () => {
			throw new Error('no debía promptear');
		};
		const logs: string[] = [];
		const migration: Migration = {
			name: '2026_11_27_100000_prune',
			up: async () => {},
			destructive: [{ kind: 'dropColumn', table: 'posts', column: 'legacy' }],
		};

		const ran = await runMigrations({
			adapter,
			migrations: [migration],
			dataLoss: { prompt, log: (message) => void logs.push(message) },
		});

		expect(ran).toEqual(['2026_11_27_100000_prune']);
		expect(logs).toEqual([]);
	});

	it('borrado de colección con documentos (R4.5): warning con el conteo total', async () => {
		const { adapter } = makeAdapter(true);
		await adapter.createTable('old_posts', []);
		await adapter.create('old_posts', { title: 'a' });
		await adapter.create('old_posts', { title: 'b' });
		const logs: string[] = [];
		const migration: Migration = {
			name: '2026_11_27_100001_drop_table',
			up: async () => {},
			destructive: [{ kind: 'dropTable', table: 'old_posts' }],
		};

		await runMigrations({
			adapter,
			migrations: [migration],
			dataLoss: { acceptDataLoss: true, log: (message) => void logs.push(message) },
		});

		expect(logs[0]).toContain('DATA LOSS WARNING');
		expect(logs[0]).toContain('"old_posts"');
		expect(logs[0]).toContain('2 documents');
	});

	it('conversión localized ↔ simple (R4.5): typeChange con conteo, ida y vuelta', async () => {
		const { adapter } = makeAdapter(true);
		await adapter.createTable('posts', []);
		await adapter.create('posts', { title: { en: 'hello', es: 'hola' } });
		await adapter.create('posts', { title: { en: 'bye', es: 'adios' } });
		const logs: string[] = [];
		const toSimple: Migration = {
			name: '2026_11_27_100002_to_simple',
			up: async () => {},
			destructive: [{
				kind: 'typeChange', table: 'posts', column: 'title',
				from: 'localized object', to: 'text', reason: 'conversión localized → simple',
			}],
		};
		const toLocalized: Migration = {
			name: '2026_11_27_100003_to_localized',
			up: async () => {},
			destructive: [{
				kind: 'typeChange', table: 'posts', column: 'title',
				from: 'text', to: 'localized object', reason: 'conversión simple → localized',
			}],
		};

		await runMigrations({
			adapter,
			migrations: [toSimple, toLocalized],
			dataLoss: { acceptDataLoss: true, log: (message) => void logs.push(message) },
		});

		expect(logs[0]).toContain('Incompatible type change on "title"');
		expect(logs[0]).toContain('localized → simple');
		expect(logs[0]).toContain('2 rows with data');
		expect(logs[1]).toContain('simple → localized');
	});

	it('acceptDataLoss aplica sin prompt (CI con flag, R4.5)', async () => {
		const { adapter } = makeAdapter(true);
		await seedPosts(adapter);
		const migration: Migration = {
			name: '2026_11_27_100000_prune',
			up: async () => {},
			destructive: [{ kind: 'dropColumn', table: 'posts', column: 'legacy' }],
		};

		const ran = await runMigrations({ adapter, migrations: [migration], dataLoss: { acceptDataLoss: true } });

		expect(ran).toEqual(['2026_11_27_100000_prune']);
	});

	it('revertMigrations re-verifica igual (down con destructivos declarados)', async () => {
		const { adapter } = makeAdapter(true);
		await seedPosts(adapter);
		const migration: Migration = {
			name: '2026_11_27_100000_prune',
			up: async () => {},
			down: async () => {},
			destructive: [{ kind: 'dropColumn', table: 'posts', column: 'legacy' }],
		};
		await runMigrations({ adapter, migrations: [migration], dataLoss: { acceptDataLoss: true } });

		await expect(revertMigrations({ adapter, migrations: [migration] }, ['2026_11_27_100000_prune']))
			.rejects.toThrow(/no fue confirmada \(non-interactive\)/);
		expect(await listApplied(adapter)).toEqual(['2026_11_27_100000_prune']);

		const reverted = await revertMigrations(
			{ adapter, migrations: [migration], dataLoss: { acceptDataLoss: true } },
			['2026_11_27_100000_prune'],
		);
		expect(reverted).toEqual(['2026_11_27_100000_prune']);
	});

	it('loadMigrations lee y valida el export `destructive`', async () => {
		const validDir = path.join(tmpRoot, 'valid');
		await mkdir(validDir, { recursive: true });
		await writeFile(
			path.join(validDir, '2026_11_27_100000_declared.mjs'),
			[
				'export async function up() {}',
				'export const destructive = [{ kind: "dropColumn", table: "posts", column: "legacy" }];',
				'',
			].join('\n'),
		);
		const [valid] = await loadMigrations(validDir);
		expect(valid.destructive).toEqual([{ kind: 'dropColumn', table: 'posts', column: 'legacy' }]);

		const badKindDir = path.join(tmpRoot, 'bad-kind');
		await mkdir(badKindDir, { recursive: true });
		await writeFile(
			path.join(badKindDir, '2026_11_27_100001_bad.mjs'),
			['export async function up() {}', 'export const destructive = [{ kind: "explode" }];', ''].join('\n'),
		);
		await expect(loadMigrations(badKindDir)).rejects.toThrow(/kind.*desconocido/);

		const missingKeyDir = path.join(tmpRoot, 'missing-key');
		await mkdir(missingKeyDir, { recursive: true });
		await writeFile(
			path.join(missingKeyDir, '2026_11_27_100002_missing.mjs'),
			['export async function up() {}', 'export const destructive = [{ kind: "dropColumn", table: "posts" }];', ''].join('\n'),
		);
		await expect(loadMigrations(missingKeyDir)).rejects.toThrow(/sin "column"/);
	});
});

describe('migrations F1 — revertMigrations (down + tracking)', () => {
	it('revierte en orden inverso dentro de la transacción y borra el tracking', async () => {
		const { adapter, calls } = makeAdapter(true);
		const ranDown: string[] = [];
		const a: Migration = {
			name: '2026_11_27_000000_a',
			up: async () => {},
			down: async () => { ranDown.push('a'); },
		};
		const b: Migration = {
			name: '2026_11_27_000001_b',
			up: async () => {},
			down: async () => { ranDown.push('b'); },
		};
		await runMigrations({ adapter, migrations: [a, b] });
		calls.length = 0;

		const reverted = await revertMigrations({ adapter, migrations: [a, b] }, ['2026_11_27_000000_a', '2026_11_27_000001_b']);

		expect(reverted).toEqual(['2026_11_27_000001_b', '2026_11_27_000000_a']);
		expect(ranDown).toEqual(['b', 'a']);
		expect(await listApplied(adapter)).toEqual([]);
		// down + borrado de tracking dentro de la transacción (R3.1).
		expect(calls).toEqual([
			'transaction', 'delete:_flexicms_migrations',
			'transaction', 'delete:_flexicms_migrations',
		]);
	});

	it('revertir una migración sin down es error explícito', async () => {
		const { adapter } = makeAdapter(true);
		const a: Migration = { name: '2026_11_27_000000_a', up: async () => {}, down: async () => {} };
		const b: Migration = { name: '2026_11_27_000001_b', up: async () => {} };
		await runMigrations({ adapter, migrations: [a, b] });

		await expect(revertMigrations({ adapter, migrations: [a, b] }, ['2026_11_27_000000_a', '2026_11_27_000001_b']))
			.rejects.toThrow(/no define `down`/);
	});

	it('ignora nombres no aplicados y permite re-aplicar tras revertir', async () => {
		const { adapter } = makeAdapter(true);
		const a: Migration = { name: '2026_11_27_000000_a', up: async () => {}, down: async () => {} };
		await runMigrations({ adapter, migrations: [a] });

		const reverted = await revertMigrations({ adapter, migrations: [a] }, ['2026_11_27_000000_a', 'ghost']);
		expect(reverted).toEqual(['2026_11_27_000000_a']);

		const ran = await runMigrations({ adapter, migrations: [a] });
		expect(ran).toEqual(['2026_11_27_000000_a']);
	});

	it('aplica y revierte una migración cargada del directorio (end-to-end con archivos)', async () => {
		const { adapter, rows } = makeAdapter();
		const dir = path.join(tmpRoot, 'migrations');
		await mkdir(dir, { recursive: true });
		await writeFile(
			path.join(dir, '2026_11_27_100000_from_file.mjs'),
			[
				'export async function up({ db }) {',
				'  await db.createTable("migration_log", []);',
				'  await db.create("migration_log", { note: "from-file" });',
				'}',
				'export async function down({ db }) {',
				'  await db.create("migration_log", { note: "reverted" });',
				'}',
				'',
			].join('\n'),
		);

		const ran = await runMigrations({ adapter, migrationDir: dir });
		expect(ran).toEqual(['2026_11_27_100000_from_file']);
		expect(await listApplied(adapter)).toEqual(['2026_11_27_100000_from_file']);
		expect(rows.get('migration_log')).toEqual([expect.objectContaining({ note: 'from-file' })]);

		const reverted = await revertMigrations({ adapter, migrationDir: dir }, ['2026_11_27_100000_from_file']);
		expect(reverted).toEqual(['2026_11_27_100000_from_file']);
		expect(await listApplied(adapter)).toEqual([]);
		expect(rows.get('migration_log')).toEqual([
			expect.objectContaining({ note: 'from-file' }),
			expect.objectContaining({ note: 'reverted' }),
		]);
	});
});

describe('migrations F4 — marker anti-mix push/migraciones (R5.2)', () => {
	it('recordSchemaPushMarker crea la tabla de metadata y upserta la fecha', async () => {
		const { adapter, rows } = makeAdapter(true);
		// El fake base no implementa `update`: el upsert del marker lo necesita.
		(adapter as DatabaseAdapter).update = async (name, id, data) => {
			const list = rows.get(name) ?? [];
			const index = list.findIndex((r) => String(r.id) === String(id));
			if (index === -1) return null;
			list[index] = { ...list[index], ...data };
			return list[index];
		};
		const first = new Date('2026-12-10T10:00:00.000Z');

		await recordSchemaPushMarker(adapter, first);
		expect(await readSchemaPushMarker(adapter)).toBe(first.toISOString());

		const second = new Date('2026-12-10T11:30:00.000Z');
		await recordSchemaPushMarker(adapter, second);
		expect(await readSchemaPushMarker(adapter)).toBe(second.toISOString());
	});

	it('readSchemaPushMarker devuelve null sin tabla de metadata ni marker', async () => {
		const { adapter } = makeAdapter(true);
		expect(await readSchemaPushMarker(adapter)).toBeNull();

		await adapter.createTable(META_TABLE, []);
		expect(await readSchemaPushMarker(adapter)).toBeNull();
	});

	it('migrationsApplied refleja el tracking de migraciones', async () => {
		const { adapter } = makeAdapter(true);
		expect(await migrationsApplied(adapter)).toBe(false);

		await runMigrations({ adapter, migrations: [{ name: '2026_12_10_000000_a', up: async () => {} }] });
		expect(await migrationsApplied(adapter)).toBe(true);
	});
});

describe('migrations F4 — avisos del runner al iniciar (R3.1, R5.2)', () => {
	const passing: Migration = { name: '2026_12_10_000000_pass', up: async () => {} };

	it('sin transacciones (R3.1 degradado): avisa antes de aplicar, una vez por pasada', async () => {
		const { adapter } = makeAdapter(false);
		const warnings: string[] = [];

		const ran = await runMigrations({ adapter, migrations: [passing], log: (m) => warnings.push(m) });

		expect(ran).toEqual([passing.name]);
		expect(warnings.filter((m) => m.includes('sin rollback automático'))).toHaveLength(1);
		expect(warnings.some((m) => m.includes('spec migrations R3.1'))).toBe(true);
	});

	it('con transacciones: no hay aviso de modo degradado', async () => {
		const { adapter } = makeAdapter(true);
		const warnings: string[] = [];

		await runMigrations({ adapter, migrations: [passing], log: (m) => warnings.push(m) });

		expect(warnings.filter((m) => m.includes('sin rollback automático'))).toHaveLength(0);
	});

	it('con marker de push (R5.2): migrate avisa que no son intercambiables', async () => {
		const { adapter } = makeAdapter(true);
		await recordSchemaPushMarker(adapter);
		const warnings: string[] = [];

		await runMigrations({ adapter, migrations: [passing], log: (m) => warnings.push(m) });

		expect(warnings.some((m) => m.includes('sincronizado con push'))).toBe(true);
		expect(warnings.some((m) => m.includes('spec migrations R5.2'))).toBe(true);
	});

	it('sin pendientes no se emiten avisos (no hay pasada que avisar)', async () => {
		const { adapter } = makeAdapter(false);
		const warnings: string[] = [];

		await runMigrations({ adapter, migrations: [], log: (m) => warnings.push(m) });

		expect(warnings).toEqual([]);
	});

	it('revertir migraciones aplicadas también avisa del modo degradado', async () => {
		const { adapter } = makeAdapter(false);
		const withDown: Migration = { name: '2026_12_10_000000_down', up: async () => {}, down: async () => {} };
		await runMigrations({ adapter, migrations: [withDown] });
		const warnings: string[] = [];

		await revertMigrations({ adapter, migrations: [withDown], log: (m) => warnings.push(m) }, [withDown.name]);

		expect(warnings.some((m) => m.includes('sin rollback automático'))).toBe(true);
	});
});

describe('migrations F4 — transacción por migración (R3.1)', () => {
	it('el fallo dentro de la transacción aborta sin trackear la migración (rollback real: suite live)', async () => {
		const { adapter, calls, rows } = makeAdapter(true);
		const failing: Migration = {
			name: '2026_12_10_000000_fail_mid',
			up: async ({ db }) => {
				await db.createTable('partial_table', []);
				await db.create('partial_table', { note: 'dentro-de-la-transaccion' });
				throw new Error('boom a mitad');
			},
		};

		await expect(runMigrations({ adapter, migrations: [failing] })).rejects.toThrow('boom a mitad');
		// El runner no trackea la migración fallida y el error lleva su nombre;
		// el rollback físico (nada persistido) se verifica contra PostgreSQL
		// live en `test/migrations/migrate-cli.int.spec.ts`.
		expect(await listApplied(adapter)).toEqual([]);
		expect(calls).toContain('transaction');
		expect(rows.has('partial_table')).toBe(true);
	});
});
