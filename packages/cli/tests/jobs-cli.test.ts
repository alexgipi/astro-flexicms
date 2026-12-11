import { describe, expect, it } from 'vitest';
import { parseCLIArgs, runMigrateCLI } from '../src/index';
import { getFlexicms } from '@flexicms/core/local-api';
import type { DatabaseAdapter, SortKey, Where } from '@flexicms/db';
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

/** Where mínimo (`equals`/`and`/`or`/`less_than_equal`) — lo que usan scheduler y runner. */
function matches(row: Record<string, unknown>, where?: Where): boolean {
	if (!where) return true;
	return Object.entries(where).every(([key, expected]) => {
		if (key === 'and' && Array.isArray(expected)) {
			return (expected as Where[]).every((part) => matches(row, part));
		}
		if (key === 'or' && Array.isArray(expected)) {
			return (expected as Where[]).some((part) => matches(row, part));
		}
		const filter = expected && typeof expected === 'object' && !Array.isArray(expected) && !(expected instanceof Date)
			? (expected as Record<string, unknown>)
			: { equals: expected };
		if ('equals' in filter) {
			const value = filter.equals;
			if (value === null) return row[key] == null;
			return row[key] === value;
		}
		if ('less_than_equal' in filter) {
			const actual = row[key];
			if (actual == null) return false;
			const time = (v: unknown): number =>
				v instanceof Date ? v.getTime() : new Date(String(v)).getTime();
			return time(actual) <= time(filter.less_than_equal);
		}
		return row[key] !== undefined;
	});
}

/** Orden y límite del `list` del runner (FIFO default por `createdAt`). */
function sortAndLimit(rows: Record<string, unknown>[], sort?: SortKey[], limit?: number): Record<string, unknown>[] {
	const ordered = [...rows];
	if (sort?.length) {
		ordered.sort((a, b) => {
			for (const key of sort) {
				let cmp = 0;
				const av = a[key.field];
				const bv = b[key.field];
				if (av == null && bv != null) cmp = -1;
				else if (av != null && bv == null) cmp = 1;
				else if (av instanceof Date && bv instanceof Date) cmp = av.getTime() - bv.getTime();
				else cmp = String(av ?? '') < String(bv ?? '') ? -1 : String(av ?? '') > String(bv ?? '') ? 1 : 0;
				if (cmp !== 0) return key.direction === 'desc' ? -cmp : cmp;
			}
			return 0;
		});
	}
	return limit && limit > 0 ? ordered.slice(0, limit) : ordered;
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
		async list(name: string, options?: { where?: Where; sort?: SortKey[]; limit?: number }) {
			const where = options?.where;
			if (name === 'flexicms_jobs') {
				return sortAndLimit(state.jobsRows.filter((row) => matches(row, where)), options?.sort, options?.limit) as never;
			}
			if (name === 'flexicms_jobs_stats') {
				return (state.statsRow ? [state.statsRow] : []).filter((row) => matches(row, where)) as never;
			}
			return sortAndLimit((collectionRows.get(name) ?? []).filter((row) => matches(row, where)), options?.sort, options?.limit) as never;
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

describe('parseCLIArgs — flags de jobs:run (queues F2)', () => {
	it('parsea --limit, --handle-schedules y --all-queues', () => {
		const parsed = parseCLIArgs(['jobs:run', '--queue', 'nightly', '--limit', '3', '--handle-schedules', '--all-queues']);
		expect(parsed.command).toBe('jobs:run');
		expect(parsed.jobsFlags.queue).toBe('nightly');
		expect(parsed.jobsFlags.limit).toBe(3);
		expect(parsed.jobsFlags.handleSchedules).toBe(true);
		expect(parsed.jobsFlags.allQueues).toBe(true);
	});

	it('--limit requiere un entero positivo', () => {
		expect(() => parseCLIArgs(['jobs:run', '--limit', 'cero'])).toThrow('número entero positivo');
		expect(() => parseCLIArgs(['jobs:run', '--limit', '0'])).toThrow('número entero positivo');
		expect(() => parseCLIArgs(['jobs:run', '--limit'])).toThrow('requiere un valor');
	});
});

describe('runMigrateCLI jobs:run (queues F2, R2 vía 1)', () => {
	function runConfig(adapter: DatabaseAdapter, handler: (input: Record<string, unknown>) => void): FlexiCmsConfig {
		return makeConfig(adapter, {
			tasks: [{
				slug: 'greet',
				handler: async ({ input }) => {
					handler(input);
					return { output: { ok: true } };
				},
			}],
		});
	}

	it('ejecuta un job encolado y reporta el resultado', async () => {
		const fake = makeAdapter();
		const inputs: Record<string, unknown>[] = [];
		const config = runConfig(fake.adapter, (input) => inputs.push(input));
		await getFlexicms({ config }).jobs.queue({ task: 'greet', input: { name: 'Ada' } });

		const printed: string[] = [];
		const code = await runMigrateCLI(['jobs:run'], {
			config,
			io: { print: (m) => printed.push(m), error: (m) => printed.push(m) },
		});
		expect(code).toBe(0);
		expect(inputs).toEqual([{ name: 'Ada' }]);
		expect(printed.some((line) => line.startsWith('Executed:') && line.includes('succeeded'))).toBe(true);
		expect(fake.jobsRows[0].completedAt).not.toBeNull();
	});

	it('--limit recorta el lote y deja el resto pendiente para otra pasada', async () => {
		const fake = makeAdapter();
		let calls = 0;
		const config = runConfig(fake.adapter, () => { calls++; });
		const flexicms = getFlexicms({ config });
		await flexicms.jobs.queue({ task: 'greet', input: { n: 1 } });
		await flexicms.jobs.queue({ task: 'greet', input: { n: 2 } });

		const code = await runMigrateCLI(['jobs:run', '--limit', '1'], {
			config,
			io: { print: () => {}, error: () => {} },
		});
		expect(code).toBe(0);
		expect(calls).toBe(1);
		expect(fake.jobsRows.filter((row) => row.completedAt != null)).toHaveLength(1);
	});

	it('--queue aísla la cola indicada', async () => {
		const fake = makeAdapter();
		const inputs: Record<string, unknown>[] = [];
		const config = runConfig(fake.adapter, (input) => inputs.push(input));
		const flexicms = getFlexicms({ config });
		await flexicms.jobs.queue({ task: 'greet', input: { n: 1 } }); // 'default'
		await flexicms.jobs.queue({ task: 'greet', input: { n: 2 }, queue: 'nightly' });

		const code = await runMigrateCLI(['jobs:run', '--queue', 'nightly'], {
			config,
			io: { print: () => {}, error: () => {} },
		});
		expect(code).toBe(0);
		expect(inputs).toEqual([{ n: 2 }]);
	});

	it('--handle-schedules encola los schedules vencidos antes de ejecutar la cola', async () => {
		const fake = makeAdapter();
		const config = makeConfig(fake.adapter, { tasks: scheduledTasks });
		const printed: string[] = [];
		const code = await runMigrateCLI(['jobs:run', '--queue', 'nightly', '--handle-schedules'], {
			config,
			io: { print: (m) => printed.push(m), error: (m) => printed.push(m) },
		});
		expect(code).toBe(0);
		expect(fake.jobsRows).toHaveLength(1);
		expect(fake.jobsRows[0].taskSlug).toBe('digest');
		expect(printed.some((line) => line.startsWith('Scheduled: task:digest:0'))).toBe(true);
	});

	it('--cron entra en loop con sleep inyectable y sale limpio al parar', async () => {
		const fake = makeAdapter();
		let calls = 0;
		const config = runConfig(fake.adapter, () => { calls++; });
		const sleeps: number[] = [];
		const code = await runMigrateCLI(['jobs:run', '--cron', '* * * * *'], {
			config,
			io: { print: () => {}, error: () => {} },
			sleep: (ms) => {
				sleeps.push(ms);
				return sleeps.length < 2;
			},
		});
		expect(code).toBe(0);
		expect(sleeps).toHaveLength(2);
		for (const ms of sleeps) {
			expect(ms).toBeGreaterThan(0);
			expect(ms).toBeLessThanOrEqual(60_000);
		}
		expect(calls).toBe(0); // sin jobs encolados, el loop corre pero no ejecuta nada
	});

	it('--cron sobrevive a un error transitorio del tick y continúa con el siguiente', async () => {
		const fake = makeAdapter();
		let failFirst = true;
		const config = makeConfig(fake.adapter, {
			processingOrder: () => {
				if (failFirst) {
					failFirst = false;
					throw new Error('DB caída momentánea');
				}
				return 'createdAt';
			},
		});
		const errors: string[] = [];
		const sleeps: number[] = [];
		const code = await runMigrateCLI(['jobs:run', '--cron', '* * * * *'], {
			config,
			io: { print: () => {}, error: (m) => errors.push(m) },
			sleep: (ms) => {
				sleeps.push(ms);
				return sleeps.length < 2;
			},
		});
		expect(code).toBe(0);
		expect(sleeps).toHaveLength(2); // hubo un segundo tick tras el fallo
		expect(errors).toHaveLength(1);
		expect(errors[0]).toContain('DB caída momentánea');
	});

	it('cron inválido: error y código 1 sin ejecutar jobs', async () => {
		const fake = makeAdapter();
		let calls = 0;
		const config = runConfig(fake.adapter, () => { calls++; });
		const errors: string[] = [];
		const code = await runMigrateCLI(['jobs:run', '--cron', 'nope'], {
			config,
			io: { print: () => {}, error: (m) => errors.push(m) },
		});
		expect(code).toBe(1);
		expect(errors.some((m) => m.includes('Cron inválido'))).toBe(true);
		expect(calls).toBe(0);
	});
});
