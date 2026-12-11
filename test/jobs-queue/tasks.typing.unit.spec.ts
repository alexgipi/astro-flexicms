import { describe, expect, it } from 'vitest';
import { defineConfig } from '@flexicms/core/flexi';
import { defineTask, defineWorkflow } from '@flexicms/core/jobs/define';
import { validateConfig } from '@flexicms/core/flexi/config-helpers';
import type { FlexiCmsConfig, JobsConfig, TaskConfig } from '@flexicms/core/flexi/types';
import { MemoryDatabase } from '../__helpers/memory-db';

/**
 * spec `specs/jobs-queue/tasks/` F2 (R9) — tipado de `input`/`output` derivado
 * de `inputSchema`/`outputSchema` en compile-time vía `defineTask`. Las
 * aserciones `@ts-expect-error` son la evidencia de rechazo en compile-time;
 * se verifican con `pnpm typecheck` (el tsconfig de la raíz incluye `test/`).
 */

const typedTask = defineTask({
	slug: 'typed-task',
	label: 'Typed Task',
	interfaceName: 'TypedTask',
	inputSchema: [
		{ name: 'title', type: 'text', required: true },
		{ name: 'count', type: 'number' },
		{ name: 'tags', type: 'select', hasMany: true, options: [{ label: 'Tag', value: 'tag' }] },
		{ name: 'published', type: 'checkbox' },
	],
	outputSchema: [{ name: 'ok', type: 'checkbox', required: true }],
	handler: ({ input }) => {
		// Derivación: title string requerido, count number opcional,
		// tags string[] opcional, published boolean opcional.
		const title: string = input.title;
		const count: number | undefined = input.count;
		const tags: string[] | undefined = input.tags;
		const published: boolean | undefined = input.published;
		// @ts-expect-error — `title` es string, no number (R9 compile-time)
		const badTitle: number = input.title;
		// @ts-expect-error — `count` es number, no string (R9 compile-time)
		const badCount: string = input.count;
		void [tags, published, badTitle, badCount];
		return { output: { ok: title.length + (count ?? 0) > 0 } };
	},
});

const groupTask = defineTask({
	slug: 'group-task',
	inputSchema: [
		{
			name: 'meta',
			type: 'group',
			fields: [
				{ name: 'source', type: 'text', required: true },
				{ name: 'attempts', type: 'number' },
			],
		},
		{ name: 'rows', type: 'array', fields: [{ name: 'value', type: 'number', required: true }] },
	],
	handler: ({ input }) => {
		// Derivación recursiva de `group`/`array` (R9).
		const source: string | undefined = input.meta?.source;
		const attempts: number | undefined = input.meta?.attempts;
		const rows: Array<{ value: number }> | undefined = input.rows;
		// @ts-expect-error — `meta.source` es string, no number
		const badSource: number = input.meta?.source;
		void [source, attempts, rows, badSource];
		return { output: {} };
	},
});

const untypedTask = defineTask({
	slug: 'untyped-task',
	handler: ({ input }) => {
		// Sin inputSchema: record abierto (degradación explícita de R9).
		const title = (input as Record<string, unknown>).title;
		return { output: { title } };
	},
});

const typedWorkflow = defineWorkflow({
	slug: 'typed-flow',
	inputSchema: [{ name: 'postId', type: 'text', required: true }],
	handler: ({ input }) => {
		// workflows/spec F1: input del handler tipado desde inputSchema.
		const postId: string = input.postId;
		// @ts-expect-error — `postId` es string, no number (workflows F1)
		const badPostId: number = input.postId;
		void [postId, badPostId];
	},
});

/**
 * workflows/spec F1 (invokers) + tasks/spec R7 (sub-tasks): el registro de
 * tasks pasado como segundo argumento tipa `tasks.<slug>` en compile-time —
 * cada invoker deriva `input`/`output` del `inputSchema`/`outputSchema` del
 * task invocado.
 */
const subStep = defineTask({
	slug: 'subStep',
	inputSchema: [{ name: 'message', type: 'text', required: true }],
	outputSchema: [{ name: 'echo', type: 'text', required: true }],
	handler: ({ input }) => ({ output: { echo: input.message } }),
});

const parentTask = defineTask(
	{
		slug: 'parent',
		inputSchema: [{ name: 'seed', type: 'text', required: true }],
		handler: async ({ input, tasks }) => {
			// Invoker tipado desde el registro: `message` es string requerido.
			const first = await tasks.subStep('s1', { input: { message: input.seed } });
			const echo: string = first.output.echo;
			// @ts-expect-error — `message` es string, no number (input del sub-task)
			await tasks.subStep('s2', { input: { message: 123 } });
			// @ts-expect-error — slug no registrado en el registro pasado
			await tasks.ghost('g1', { input: {} });
			return { output: { echo } };
		},
	},
	[subStep],
);

const typedInvokerWorkflow = defineWorkflow(
	{
		slug: 'invoker-flow',
		inputSchema: [{ name: 'seed', type: 'text', required: true }],
		handler: async ({ input, tasks }) => {
			// workflows/spec R2: invoker tipado desde el registro del workflow.
			const step = await tasks.subStep('p1', { input: { message: input.seed } });
			const echo: string = step.output.echo;
			// @ts-expect-error — `message` es string, no number (workflows F1)
			await tasks.subStep('p2', { input: { message: true } });
			// @ts-expect-error — slug no registrado en el registro pasado
			await tasks.nope('p3', { input: {} });
			void echo;
		},
	},
	[subStep],
);

function config(jobs?: JobsConfig): FlexiCmsConfig {
	return {
		name: 'tasks-typing-test',
		db: new MemoryDatabase(),
		collections: [{ slug: 'posts', fields: [{ name: 'title', type: 'text' }] }],
		...(jobs === undefined ? {} : { jobs }),
	};
}

describe('defineTask — tipado input/output en compile-time (tasks F2, R9)', () => {
	it('devuelve un TaskConfig que entra directo en jobs.tasks y valida en defineConfig', () => {
		const jobsConfig: JobsConfig = {
			tasks: [typedTask, groupTask, untypedTask],
			workflows: [typedWorkflow],
		};
		const errors = validateConfig(config(jobsConfig));
		expect(errors).toEqual([]);
		// defineConfig acepta la config completa con tasks tipados.
		expect(() => defineConfig(config(jobsConfig))).not.toThrow();
	});

	it('preserva slug/handler/label/interfaceName/schemas sin mutarlos', () => {
		const handler: TaskConfig['handler'] = ({ input }) => ({ output: { seen: input } });
		const task = defineTask({
			slug: 'passthrough',
			label: 'Passthrough',
			interfaceName: 'PassthroughTask',
			inputSchema: [{ name: 'message', type: 'text', required: true }],
			handler,
		});
		expect(task.slug).toBe('passthrough');
		expect(task.handler).toBe(handler);
		expect(task.label).toBe('Passthrough');
		expect(task.interfaceName).toBe('PassthroughTask');
		expect(task.inputSchema).toEqual([{ name: 'message', type: 'text', required: true }]);
	});

	it('el output se tipa desde outputSchema (checkbox requerido → boolean)', () => {
		const outputTyped = defineTask({
			slug: 'output-typed',
			outputSchema: [{ name: 'ok', type: 'checkbox', required: true }],
			// @ts-expect-error — el output debe ser `{ ok: boolean }`, no `{ ok: string }`
			handler: () => ({ output: { ok: 'yes' } }),
		});
		expect(outputTyped.slug).toBe('output-typed');
	});
});

describe('invokers tasks.<slug> tipados en compile-time (workflows F1 + tasks R7)', () => {
	it('defineTask/defineWorkflow aceptan el registro y devuelven configs válidas', () => {
		const jobsConfig: JobsConfig = {
			tasks: [subStep, parentTask],
			workflows: [typedInvokerWorkflow],
		};
		expect(validateConfig(config(jobsConfig))).toEqual([]);
		expect(parentTask.slug).toBe('parent');
		expect(typeof parentTask.handler).toBe('function');
		expect(typedInvokerWorkflow.slug).toBe('invoker-flow');
	});

	it('sin registro, los invokers degradan a firma permissiva (cualquier slug, any)', async () => {
		const permissive = defineTask({
			slug: 'permissive',
			handler: async ({ tasks }) => {
				// Sin segundo argumento no hay slugs concretos: firma abierta.
				await tasks.anything('x1', { input: { free: true } });
				return { output: {} };
			},
		});
		expect(permissive.slug).toBe('permissive');
	});
});
