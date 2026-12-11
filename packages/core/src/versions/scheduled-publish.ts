import type { Collection, FlexiCmsConfig, Global, TaskConfig } from '../flexi/types';
import type { FlexiCms, OperationRequest } from '../local-api/types';
import type { JobDoc, SchedulePublishOptions } from '../jobs/types';
import { normalizeVersionsConfig } from './config';

/** Slug reservado del task interno que ejecuta publicaciones programadas (V4.11). */
export const SCHEDULE_PUBLISH_TASK_SLUG = 'schedulePublish';

/**
 * `versions.drafts.schedulePublish` está habilitado si alguna colección o
 * global lo declara (`true` u objeto). El task interno solo se resuelve en ese
 * caso: sin la opción, encolarlo directamente no debe ser una vía para saltarse
 * `jobs.access` ni el estado de drafts.
 */
export function hasSchedulePublishEnabled(config: FlexiCmsConfig): boolean {
	const collections = config.collections.some(
		(collection) => normalizeVersionsConfig(collection, 'collection').drafts.schedulePublish !== false,
	);
	const globals = (config.globals ?? []).some(
		(global) => normalizeVersionsConfig(global, 'global').drafts.schedulePublish !== false,
	);
	return collections || globals;
}

/**
 * Task interno (no declarado en `jobs.tasks`): aplica `_status` con identidad
 * de sistema — `req.flexicms` y `overrideAccess: true`, sin `user` — de modo
 * que el evento se ejecuta aunque el editor que lo programó ya no esté en la
 * sesión. La autorización se comprueba al encolar (`jobs.access.queue`) y al
 * despachar (`jobs.access.run`), no dentro del handler.
 */
export const schedulePublishTask: TaskConfig = {
	slug: SCHEDULE_PUBLISH_TASK_SLUG,
	label: 'Scheduled publish',
	inputSchema: [
		{
			name: 'scope',
			type: 'select',
			required: true,
			options: [
				{ label: 'Collection', value: 'collection' },
				{ label: 'Global', value: 'global' },
			],
		},
		{ name: 'slug', type: 'text', required: true },
		{ name: 'id', type: 'text' },
		{
			name: 'status',
			type: 'select',
			required: true,
			options: [
				{ label: 'Published', value: 'published' },
				{ label: 'Draft', value: 'draft' },
			],
		},
		{ name: 'allLocales', type: 'checkbox' },
	],
	handler: async ({ input, req }) => {
		const flexicms = req.flexicms;
		const status = input.status === 'published' ? 'published' : 'draft';
		const slug = String(input.slug ?? '');
		const localeFlags = input.allLocales === true
			? status === 'published'
				? { publishAllLocales: true }
				: { unpublishAllLocales: true }
			: {};

		if (input.scope === 'global') {
			const doc = await flexicms.updateGlobal({
				slug,
				data: { _status: status },
				overrideAccess: true,
				req: req as unknown as OperationRequest,
				...localeFlags,
			});
			return { output: { id: String((doc as { id?: unknown } | null)?.id ?? slug), status } };
		}

		const id = String(input.id ?? '');
		const doc = await flexicms.update({
			collection: slug,
			id,
			data: { _status: status },
			overrideAccess: true,
			req: req as unknown as OperationRequest,
			...localeFlags,
		});
		return { output: { id: String((doc as { id?: unknown } | null)?.id ?? id), status } };
	},
};

/**
 * `flexicms.jobs.schedulePublish` (versions/spec V1.7/V4.11): valida el owner
 * y la fecha y encola el task interno con `waitUntil`. El runner ya respeta
 * `waitUntil` (`../queues/` R4), así que el evento no se ejecuta antes de la
 * fecha ni depende de un timer ligado al request HTTP.
 */
export async function schedulePublishOperation(flexicms: FlexiCms, args: SchedulePublishOptions): Promise<JobDoc> {
	const hasCollection = typeof args.collection === 'string' && args.collection !== '';
	const hasGlobal = typeof args.global === 'string' && args.global !== '';
	if (hasCollection === hasGlobal) {
		throw new Error('jobs.schedulePublish: se requiere exactamente una de las claves collection o global');
	}
	const scope = hasCollection ? 'collection' : 'global';
	const slug = (hasCollection ? args.collection : args.global) as string;
	const owner: Collection | Global | undefined = hasCollection
		? flexicms.config.collections.find((c) => c.slug === slug)
		: flexicms.config.globals?.find((g) => g.slug === slug);
	if (!owner) {
		throw new Error(`jobs.schedulePublish: no existe ${scope} '${slug}'`);
	}
	const versionsConfig = normalizeVersionsConfig(owner, scope);
	if (!versionsConfig.drafts.enabled || versionsConfig.drafts.schedulePublish === false) {
		throw new Error(`jobs.schedulePublish: ${scope} '${slug}' no habilita versions.drafts.schedulePublish`);
	}
	if (args.status !== 'published' && args.status !== 'draft') {
		throw new Error("jobs.schedulePublish: status debe ser 'published' o 'draft'");
	}
	if (hasCollection && (typeof args.id !== 'string' || args.id === '')) {
		throw new Error('jobs.schedulePublish: collection requiere id');
	}

	const waitUntil = args.waitUntil instanceof Date ? args.waitUntil : new Date(args.waitUntil);
	if (Number.isNaN(waitUntil.getTime())) {
		throw new Error('jobs.schedulePublish: waitUntil no es una fecha válida');
	}
	if (waitUntil.getTime() <= Date.now()) {
		throw new Error('jobs.schedulePublish: waitUntil debe ser una fecha futura');
	}

	return flexicms.jobs.queue({
		task: SCHEDULE_PUBLISH_TASK_SLUG,
		input: {
			scope,
			slug,
			...(hasCollection ? { id: args.id } : {}),
			status: args.status,
			...(args.allLocales === true ? { allLocales: true } : {}),
		},
		waitUntil,
		queue: args.queue ?? 'default',
		log: [{
			state: 'scheduled',
			message: `schedulePublish: ${scope}:${slug} → ${args.status} @ ${waitUntil.toISOString()}`,
		}],
		...(args.req === undefined ? {} : { req: args.req }),
		overrideAccess: args.overrideAccess,
	});
}
