import { describe, expect, it } from 'vitest';
import { parseCLIArgs, runMigrateCLI } from '../src/index';
import type { DatabaseAdapter, Where } from '@flexicms/db';
import type { FlexiCmsConfig, JobsConfig } from '@flexicms/core/flexi/types';

/**
 * spec `specs/jobs-queue/schedules/` Fase 3 (R4 vía 2) — comando CLI
 * `flexicms jobs:handle-schedules` con IO inyectable, flags parseados y loop
 * `--cron` con sleep inyectable (nunca espera real en tests).
 */

interface FakeJobsAdapter {
	adapter: DatabaseAdapter;
	jobsRows: Record<string, unknown>[];
	statsRow: Record<string, unknown> | null;
	printed: string[];
}

/** Where mínimo (solo `equals`/`and`/`or`) — lo único que usa el scheduler. */
function matches(row: Record<string, unknown>, where?: Where): boolean {
	if (!where) return true;
	return Object.entries(where).every(([key, expected]) => {
		if (key === 'and' && Array.isArray(expected)) {
			return (expected as Where[]).every((part) => matches(row, part));
		}
		if (key === 'or' && Array.isArray(expected)) {
			return (expected as Where[]).some((part) => matches(row, part));
		}
		const filter = expected && typeof expected === 'object' && !Array.isArray(expected)
			? (expected as { equals?: unknown })
			: { equals: expected };
		if (!('equals' in filter)) return row[key] !== undefined;
		const value = filter.equals;
		if (value === null) return row[key] == null;
		return row[key] === value;
	});
}

function makeAdapter(): FakeJobsAdapter {
	const tables = new Set<string>();
	const collectionRows = new Map<string, Record<string, unknown>[]>();
	let autoId = 0;
	const state: FakeJobsAdapter = {
		adapter: {} as DatabaseAdapter,
		jobsRows: [],
		statsRow: null,
		printed: [],
	};
	const adapter = {
		async tableExists(name: string) {
			return tables.has(name);
		},
		async createTable(name: string) {
			tables.add(name);
			if (!collectionRows.has(name)) collectionRows.set(name, []);
		},
		async ensureColumns() {},
		async ensureIndexes() {},
		async ensureCompoundIndexes() {},
		async list(name: string, options?: { where?: Where }) {
			const where = options?.where;
			if (name === 'flexicms_jobs') {
				return state.jobsRows.filter((row) => matches(row, where)) as never;
			}
			if (name === 'flexicms_jobs_stats') {
				return (state.statsRow ? [state.statsRow] : []).filter((row) => matches(row, where)) as never;
			}
			return [...(collectionRows.get(name) ?? [])].filter((row) => matches(row, where)) as never;
		},
		async get(name: string, id: string | number) {
			if (name === 'flexicms_jobs_stats') return state.statsRow as never;
			if (name === 'flexicms_jobs') {
				return state.jobsRows.find((row) => String(row.id) === String(id)) as never;
			}
			return (collectionRows.get(name) ?? []).find((row) => String(row.id) === String(id)) as never;
		},
		async create(name: string, data: Record<string, unknown>) {
			const entry = { ...data, id: data && typeof data === 'object' && 'id' in data ? (data as { id: unknown }).id : String(++autoId) };
			if (name === 'flexicms_jobs') state.jobsRows.push(entry);
			else if (name === 'flexicms_jobs_stats') state.statsRow = entry;
			else collectionRows.get(name)?.push(entry);
			return entry as never;
		},
		async update(name: string, id: string | number, data: Record<string, unknown>) {
			if (name === 'flexicms_jobs_stats' && state.statsRow) {
				state.statsRow = { ...state.statsRow, ...data };
				return state.statsRow as never;
			}
			if (name === 'flexicms_jobs') {
				const index = state.jobsRows.findIndex((row) => String(row.id) === String(id));
				if (index === -1) return null as never;
				state.jobsRows[index] = { ...state.jobsRows[index], ...data };
				return state.jobsRows[index] as never;
			}
			const rows = collectionRows.get(name) ?? [];
			const index = rows.findIndex((row) => String(row.id) === String(id));
			if (index === -1) return null as never;
			rows[index] = { ...rows[index], ...data };
			return rows[index] as never;
		},
		async delete(name: string, id: string | number) {
			if (name === 'flexicms_jobs') {
				state.jobsRows = state.jobsRows.filter((row) => String(row.id) !== String(id));
				return null as never;
			}
			return null as never;
		},
		async count(name: string, where?: Where) {
			const rows = name === 'flexicms_jobs'
				? state.jobsRows
				: (collectionRows.get(name) ?? []);
			return rows.filter((row) => matches(row, where)).length;
		},
	} as unknown as DatabaseAdapter;
	state.adapter = adapter;
	return state;
}

function makeConfig(adapter: DatabaseAdapter, jobs: JobsConfig): FlexiCmsConfig {
	return {
		name: 'cli-jobs-test',
		db: adapter,
		collections: [{ slug: 'posts', fields: [{ name: 'title', type: 'text' }] }],
		jobs,
	};
}

const scheduledTasks: JobsConfig['tasks'] = [
	{
		slug: 'digest',
		handler: () => ({ output: {} }),
		schedule: [{ cron: '0 3 1 1 *', queue: 'nightly' }],
	},
	{
		slug: 'other',
		handler: () => ({ output: {} }),
		schedule: [{ cron: '0 3 1 1 *', queue: 'other-queue' }],
	},
];

describe('parseCLIArgs — flags de jobs:handle-schedules (schedules F3)', () => {
	it('parsea --cron, --queue y --all-queues', () => {
		const parsed = parseCLIArgs(['jobs:handle-schedules', '--cron', '* * * * *', '--queue', 'nightly']);
		expect(parsed.command).toBe('jobs:handle-schedules');
		expect(parsed.jobsFlags.cron).toBe('* * * * *');
		expect(parsed.jobsFlags.queue).toBe('nightly');
		expect(parsed.jobsFlags.allQueues).toBe(false);

		const all = parseCLIArgs(['jobs:handle-schedules', '--all-queues']);
		expect(all.jobsFlags.allQueues).toBe(true);
	});

	it('flag con valor ausente y flag desconocido lanzan error descriptivo', () => {
		expect(() => parseCLIArgs(['jobs:handle-schedules', '--queue'])).toThrow('requiere un valor');
		expect(() => parseCLIArgs(['jobs:handle-schedules', '--nope'])).toThrow('Flag desconocido');
	});
});

describe('runMigrateCLI jobs:handle-schedules (schedules F3, R4 vía 2)', () => {
	it('una sola pasada sin --cron: encola el schedule vencido y reporta', async () => {
		const fake = makeAdapter();
		const printed: string[] = [];
		const code = await runMigrateCLI(['jobs:handle-schedules', '--queue', 'nightly'], {
			config: makeConfig(fake.adapter, { tasks: scheduledTasks }),
			io: { print: (m) => printed.push(m), error: (m) => printed.push(m) },
		});
		expect(code).toBe(0);
		expect(fake.jobsRows).toHaveLength(1);
		expect(fake.jobsRows[0].taskSlug).toBe('digest');
		expect(printed.some((line) => line.startsWith('Scheduled: task:digest:0'))).toBe(true);
	});

	it('--all-queues evalúa los schedules de todas las colas', async () => {
		const fake = makeAdapter();
		const code = await runMigrateCLI(['jobs:handle-schedules', '--all-queues'], {
			config: makeConfig(fake.adapter, { tasks: scheduledTasks }),
			io: { print: () => {}, error: () => {} },
		});
		expect(code).toBe(0);
		expect(fake.jobsRows).toHaveLength(2);
	});

	it('--cron entra en loop con sleep inyectable y sale limpio al parar', async () => {
		const fake = makeAdapter();
		const sleeps: number[] = [];
		let ticks = 0;
		const code = await runMigrateCLI(['jobs:handle-schedules', '--cron', '* * * * *', '--queue', 'nightly'], {
			config: makeConfig(fake.adapter, { tasks: scheduledTasks }),
			io: { print: () => {}, error: () => {} },
			// Dos ticks: el segundo devuelve false → el loop termina con 0.
			sleep: (ms) => {
				sleeps.push(ms);
				ticks++;
				return ticks < 2;
			},
		});
		expect(code).toBe(0);
		expect(ticks).toBe(2);
		// Cada-fer-minuto: la espera hasta la próxima ocurrencia es < 60s.
		for (const ms of sleeps) {
			expect(ms).toBeGreaterThan(0);
			expect(ms).toBeLessThanOrEqual(60_000);
		}
	});

	it('cron inválido: error y código 1 sin encolar', async () => {
		const fake = makeAdapter();
		const errors: string[] = [];
		const code = await runMigrateCLI(['jobs:handle-schedules', '--cron', 'nope'], {
			config: makeConfig(fake.adapter, { tasks: scheduledTasks }),
			io: { print: () => {}, error: (m) => errors.push(m) },
		});
		expect(code).toBe(1);
		expect(errors.some((m) => m.includes('Cron inválido'))).toBe(true);
		expect(fake.jobsRows).toHaveLength(0);
	});
});
