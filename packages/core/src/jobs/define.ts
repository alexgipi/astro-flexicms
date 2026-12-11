import type { Field, TaskConfig, WorkflowConfig } from '../flexi/types';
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
 */
export function defineTask<
	const InSchema extends readonly Field[] | undefined = undefined,
	const OutSchema extends readonly Field[] | undefined = undefined,
>(
	task: Omit<TaskConfig<TaskInputFrom<InSchema>, TaskOutputFrom<OutSchema>>, 'inputSchema' | 'outputSchema'> & {
		inputSchema?: InSchema;
		outputSchema?: OutSchema;
	},
): TaskConfig {
	return task as TaskConfig;
}

/**
 * Define un workflow con el `input` del handler tipado en compile-time desde
 * su `inputSchema` (workflows/spec F1, paridad con `defineTask`). Los invokers
 * `tasks.<slug>`/`inlineTask` se tipan con el runtime de workflows (Fase 2).
 * El resultado entra directamente en `jobs.workflows` de la config.
 */
export function defineWorkflow<
	const InSchema extends readonly Field[] | undefined = undefined,
>(
	workflow: Omit<WorkflowConfig<TaskInputFrom<InSchema>>, 'inputSchema'> & {
		inputSchema?: InSchema;
	},
): WorkflowConfig {
	return workflow as WorkflowConfig;
}
