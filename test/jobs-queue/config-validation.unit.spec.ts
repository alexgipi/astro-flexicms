import { describe, expect, it } from 'vitest';
import { validateConfig } from '@flexicms/core/flexi/config-helpers';
import { resolveAutoRunEntries } from '@flexicms/core/jobs/auto-run';
import type { FlexiCmsConfig, JobsConfig, TaskConfig, WorkflowConfig } from '@flexicms/core/flexi/types';
import type { FlexiCms } from '@flexicms/core/local-api/types';

/**
 * spec `specs/jobs-queue/tasks/` F1 — validación de `jobs` en `validateConfig`
 * (slugs de tasks/workflows, retries, schemas, schedule, access,
 * processingOrder). Evidencia compartida con F1 de `workflows/` (slugs ∪).
 */

const BASE_FIELDS = [{ name: 'title', type: 'text' as const }];function config(jobs?: JobsConfig): FlexiCmsConfig {
	return {
		name: 'jobs-config-test',
		db: {} as FlexiCmsConfig['db'],
		collections: [{ slug: 'posts', fields: BASE_FIELDS }],
		...(jobs === undefined ? {} : { jobs }),
	};
}

const validTask: TaskConfig = {
	slug: 'say-hello',
	handler: () => ({ output: { ok: true } }),
	inputSchema: [{ name: 'title', type: 'text' }],
	retries: 2,
	schedule: [{ cron: '*/5 * * * *', queue: 'default' }],
};

const validWorkflow: WorkflowConfig = {
	slug: 'publish-flow',
	handler: () => {},
	inputSchema: [{ name: 'postId', type: 'text' }],
	queue: 'nightly',
	retries: { shouldRestore: true },
};

describe('validateConfig — jobs (tasks F1 / workflows F1)', () => {
	it('acepta una config de jobs completa (task + workflow + access + processingOrder)', () => {
		const errors = validateConfig(config({
			tasks: [validTask],
			workflows: [validWorkflow],
			access: { queue: () => true, run: () => false, cancel: () => true },
			processingOrder: { default: 'createdAt', queues: { nightly: '-createdAt' } },
		}));
		expect(errors).toEqual([]);
	});

	it('rechaza jobs que no es un objeto', () => {
		expect(validateConfig(config('nope' as never))).toContain('jobs debe ser un objeto de configuracion');
	});

	it('acepta processingOrder como string y como función', () => {
		expect(validateConfig(config({ tasks: [validTask], processingOrder: 'createdAt' }))).toEqual([]);
		expect(validateConfig(config({ tasks: [validTask], processingOrder: ({ queue }) => queue }))).toEqual([]);
	});

	it('rechaza slug de task duplicado con otro task', () => {
		const errors = validateConfig(config({ tasks: [validTask, { ...validTask }] }));
		expect(errors.some((e) => e.includes("duplicado: 'say-hello'"))).toBe(true);
	});

	it('rechaza slug de workflow duplicado con un task (espacio compartido)', () => {
		const errors = validateConfig(config({
			tasks: [validTask],
			workflows: [{ ...validWorkflow, slug: 'say-hello' }],
		}));
		expect(errors.some((e) => e.includes("duplicado: 'say-hello'"))).toBe(true);
	});

	it('rechaza task sin slug, y task con handler no función', () => {
		const noSlug = validateConfig(config({
			tasks: [{ handler: () => ({ output: {} }) }] as never,
		}));
		expect(noSlug).toContain('jobs.tasks: slug requerido');

		const badHandler = validateConfig(config({
			tasks: [{ slug: 'bad-handler', handler: 'no-func' as never }],
		}));
		expect(badHandler).toContain("jobs.tasks 'bad-handler': handler requerido");
	});

	it('rechaza retries mal formado en tasks y workflows', () => {
		const errors = validateConfig(config({
			tasks: [{ ...validTask, retries: -1 }],
			workflows: [{ ...validWorkflow, retries: { shouldRestore: 'x' as never } }],
		}));
		expect(errors.some((e) => e.includes(".retries debe ser un entero >= 0 o { shouldRestore }"))).toBe(true);
		expect(errors.length).toBe(2);
	});

	it('rechaza inputSchema que no es array', () => {
		const errors = validateConfig(config({
			tasks: [{ ...validTask, inputSchema: 'nope' as never }],
		}));
		expect(errors).toContain("jobs.tasks 'say-hello'.inputSchema debe ser un array de campos");
	});

	it('rechaza schedule sin cron o sin queue', () => {
		const errors = validateConfig(config({
			tasks: [{ ...validTask, schedule: [{ queue: 'default' } as never, { cron: '* * * * *' } as never] }],
		}));
		expect(errors).toContain("jobs.tasks 'say-hello'.schedule: cron requerido");
		expect(errors).toContain("jobs.tasks 'say-hello'.schedule: queue requerido");
	});

	// ————— schedules F1 (schedules/spec R1/R2): parser cron compartido —————

	it('rechaza cron no parseable en schedule de task y workflow (5/6 campos)', () => {
		const errors = validateConfig(config({
			tasks: [{ ...validTask, schedule: [{ cron: 'not-a-cron', queue: 'default' }] }],
			workflows: [{ ...validWorkflow, schedule: [{ cron: '61 25 * * *', queue: 'default' }] }],
		}));
		expect(errors.some((e) => e.includes("jobs.tasks 'say-hello'.schedule: cron invalido: 'not-a-cron'"))).toBe(true);
		expect(errors.some((e) => e.includes("jobs.workflows 'publish-flow'.schedule: cron invalido"))).toBe(true);
	});

	it('acepta cron de 5 y de 6 campos (segundos) en schedule', () => {
		const errors = validateConfig(config({
			tasks: [
				{ ...validTask, schedule: [{ cron: '*/5 * * * *', queue: 'default' }] },
				{
					...validTask,
					slug: 'six-fields',
					schedule: [{ cron: '*/30 * * * * *', queue: 'default' }],
				},
			],
		}));
		expect(errors).toEqual([]);
	});

	it('rechaza queue de workflow vacío', () => {
		const errors = validateConfig(config({
			workflows: [{ ...validWorkflow, queue: '' }],
		}));
		expect(errors).toContain("jobs.workflows 'publish-flow'.queue debe ser un string no vacio");
	});

	it('rechaza access que no son funciones', () => {
		const errors = validateConfig(config({
			tasks: [validTask],
			access: { queue: 'nope' as never, run: 0 as never },
		}));
		expect(errors).toContain('jobs.access.queue debe ser una funcion');
		expect(errors).toContain('jobs.access.run debe ser una funcion');
	});

	it('rechaza processingOrder de tipo no soportado', () => {
		const errors = validateConfig(config({ processingOrder: 42 as never }));
		expect(errors).toContain('jobs.processingOrder debe ser string, funcion o { default, queues }');
	});

	// ————— queues F4 (queues/spec R2/R3): autoRun / shouldAutoRun —————

	it('acepta autoRun como array y como función con shouldAutoRun', () => {
		expect(validateConfig(config({
			tasks: [validTask],
			autoRun: [{ cron: '*/5 * * * *', queue: 'nightly', limit: 3, disableScheduling: true }],
			shouldAutoRun: (flexicms) => Boolean(flexicms),
		}))).toEqual([]);
		expect(validateConfig(config({ autoRun: (flexicms) => [{ cron: '*/5 * * * *', queue: flexicms.config.name }] }))).toEqual([]);
	});

	it('rechaza autoRun con cron inválido, limit no entero y shouldAutoRun no función', () => {
		const errors = validateConfig(config({
			autoRun: [
				{ cron: 'nope' } as never,
				{ cron: '* * * * *', limit: 0 } as never,
				{ cron: '* * * * *', disableScheduling: 'yes' } as never,
			],
			shouldAutoRun: 'nope' as never,
		}));
		expect(errors.some((e) => e.includes("jobs.autoRun[0].cron invalido: 'nope'"))).toBe(true);
		expect(errors).toContain('jobs.autoRun[1].limit debe ser un entero >= 1');
		expect(errors).toContain('jobs.autoRun[2].disableScheduling debe ser boolean');
		expect(errors).toContain('jobs.shouldAutoRun debe ser una funcion');
	});

	// ————— queues F5: revalidación de entradas dinámicas de autoRun —————

	it('revalida queue y limit de las entradas devueltas por la forma función de autoRun', async () => {
		const dynamic = (jobs: JobsConfig) => ({ config: config(jobs) }) as FlexiCms;
		await expect(resolveAutoRunEntries(dynamic({ autoRun: () => [{ cron: '* * * * *', queue: '   ' }] })))
			.rejects.toThrow('.queue debe ser un string no vacio');
		await expect(resolveAutoRunEntries(dynamic({ autoRun: () => [{ cron: '* * * * *', limit: 0 }] })))
			.rejects.toThrow('.limit debe ser un entero >= 1');
		expect(await resolveAutoRunEntries(dynamic({
			autoRun: () => [{ cron: '* * * * *', queue: 'nightly', limit: 3 }],
		}))).toEqual([{ cron: '* * * * *', queue: 'nightly', limit: 3 }]);
	});
});
