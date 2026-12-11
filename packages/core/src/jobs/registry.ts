import type { FlexiCmsConfig, TaskConfig } from '../flexi/types';
import type { FlexiCms } from '../local-api/types';
import { hasSchedulePublishEnabled, schedulePublishTask, SCHEDULE_PUBLISH_TASK_SLUG } from '../versions/scheduled-publish';

/**
 * Tasks disponibles para encolar/ejecutar: las declaradas en `jobs.tasks` más
 * el task interno `schedulePublish` cuando algún collection/global habilita
 * `versions.drafts.schedulePublish` (versions/spec V4.11). El registro es
 * único para `jobs.queue`, el runner y los invokers de workflows, de modo que
 * un job interno nunca quede "huérfano" por resolverse en un sitio distinto.
 */
export function allTaskConfigs(config: FlexiCmsConfig): TaskConfig[] {
	const configured = config.jobs?.tasks ?? [];
	if (!hasSchedulePublishEnabled(config)) return configured;
	if (configured.some((task) => task.slug === SCHEDULE_PUBLISH_TASK_SLUG)) return configured;
	return [...configured, schedulePublishTask];
}

/** Resuelve un task por slug, incluido el task interno de publicación programada. */
export function resolveTaskConfig(flexicms: FlexiCms, slug: unknown): TaskConfig | undefined {
	return allTaskConfigs(flexicms.config).find((task) => task.slug === slug);
}
