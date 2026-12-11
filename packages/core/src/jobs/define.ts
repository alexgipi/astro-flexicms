import type { Field, TaskConfig, TaskInvokerRegistry, WorkflowConfig } from '../flexi/types';
import type { TaskInputFrom, TaskOutputFrom } from './schema-types';

/**
 * Define un task con `input`/`output` tipados en compile-time a partir de
 * `inputSchema`/`outputSchema` (tasks/spec R9, Fase 2). El resultado entra
 * directamente en `jobs.tasks` de la config:
 *
 * ```ts
 * export default defineConfig({
 *   jobs: {
 *     tasks: [
 *       defineTask({
 *         slug: 'createPost',
 *         inputSchema: [{ name: 'title', type: 'text', required: true }],
 *         handler: ({ input }) => ({ output: { postID: input.title } }),
 *       }),
 *     ],
 *   },
 * })
 * ```
 *
 * Sin `inputSchema`, el handler recibe `Record<string, unknown>`; sin
 * `outputSchema`, debe devolver `{ output: unknown }`. La generación de
 * ficheros `.d.ts` con `interfaceName` (default `Task` + slug capitalizado)
 * queda diferida junto con la generación de tipos global
 * (`specs/local-api/spec.md` L36); `interfaceName`/`label` se preservan en la
 * config para ese futuro generador.
 *
 * Segundo argumento opcional (tasks/spec R7, F5): el registro de tasks para
 * tipar los invokers `tasks.<slug>` de sub-tasks del handler. Pasa el mismo
 * array (o una selección) que registras en `jobs.tasks`:
 *
 * ```ts
 * const subStep = defineTask({ slug: 'subStep', inputSchema: [...], handler: ... })
 * const parent = defineTask({
 *   slug: 'parent',
 *   handler: async ({ tasks }) => {
 *     await tasks.subStep('s1', { input: { message: 'hello' } }) // tipado
 *   },
 * }, [subStep])
 * ```
 */
export function defineTask<
	const InSchema extends readonly Field[] | undefined = undefined,
	const OutSchema extends readonly Field[] | undefined = undefined,
	const Tasks extends TaskInvokerRegistry = TaskInvokerRegistry,
>(
	task: Omit<
		TaskConfig<TaskInputFrom<InSchema>, TaskOutputFrom<OutSchema>, Tasks>,
		'inputSchema' | 'outputSchema'
	> & {
		inputSchema?: InSchema;
		outputSchema?: OutSchema;
	},
	/** Registro de tasks que tipa los invokers `tasks.<slug>` del handler. */
	tasks?: Tasks,
): TaskConfig<TaskInputFrom<InSchema>, TaskOutputFrom<OutSchema>> {
	return task as unknown as TaskConfig<TaskInputFrom<InSchema>, TaskOutputFrom<OutSchema>>;
}

/**
 * Define un workflow con el `input` del handler y los invokers
 * `tasks.<slug>` tipados en compile-time (workflows/spec F1). El registro de
 * tasks se pasa como segundo argumento — mismo array (o selección) que el
 * `jobs.tasks` de la config — y cada invoker deriva su `input` del
 * `inputSchema` del task invocado; `inlineTask` es sin tipar por diseño
 * (workflows/spec R4). El resultado entra directamente en `jobs.workflows`.
 *
 * ```ts
 * const step = defineTask({ slug: 'step', inputSchema: [...], handler: ... })
 * const flow = defineWorkflow({
 *   slug: 'pipeline',
 *   handler: async ({ tasks }) => {
 *     await tasks.step('p1', { input: { seed: 's1' } }) // tipado desde step.inputSchema
 *   },
 * }, [step])
 * ```
 *
 * Sin registro, `tasks` degrada a firma permissiva (cualquier slug, `any`).
 */
export function defineWorkflow<
	const InSchema extends readonly Field[] | undefined = undefined,
	const Tasks extends TaskInvokerRegistry = TaskInvokerRegistry,
>(
	workflow: Omit<WorkflowConfig<TaskInputFrom<InSchema>, Tasks>, 'inputSchema'> & {
		inputSchema?: InSchema;
	},
	/** Registro de tasks que tipa los invokers `tasks.<slug>` del handler. */
	tasks?: Tasks,
): WorkflowConfig<TaskInputFrom<InSchema>> {
	return workflow as unknown as WorkflowConfig<TaskInputFrom<InSchema>>;
}
