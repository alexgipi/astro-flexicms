import type { Collection, DefaultJobsCollection, FlexiCmsConfig } from '../flexi/types';
import { JOBS_TABLE, jobTableFields } from './table';

/**
 * Shape interno de la colección de jobs que se pasa a
 * `jobs.jobsCollectionOverrides` (jobs/spec R5, F5): mismos campos que la
 * tabla interna (`jobTableFields`), `read` autenticado por defecto y
 * create/update/delete denegados — el override decide exponerla (p. ej.
 * `hidden: false` + `read` para admins) manteniendo la inspección read-only.
 */
export function buildDefaultJobsCollection(enableConcurrencyControl: boolean): DefaultJobsCollection {
	return {
		slug: JOBS_TABLE,
		labels: { singular: 'Job', plural: 'Jobs' },
		fields: jobTableFields(enableConcurrencyControl),
		access: {
			read: ({ req }) => Boolean(req.user),
			create: () => false,
			update: () => false,
			delete: () => false,
		},
		admin: { hidden: true },
	};
}

/**
 * Aplica `jobs.jobsCollectionOverrides` (jobs/spec R5, F5): registra la
 * colección de jobs en `config.collections` con el shape devuelto por el
 * override para inspección read-only (Admin/REST con su access). Sin override
 * no se registra nada (la tabla sigue invisible, D1). Idempotente: reemplaza
 * cualquier registro previo de `flexicms_jobs`. La tabla la sigue creando
 * `ensureJobsTable` — `ensureSchema` salta la creación genérica para este slug.
 */
export function applyJobsCollectionOverrides(config: FlexiCmsConfig): void {
	const overrides = config.jobs?.jobsCollectionOverrides;
	if (typeof overrides !== 'function') return;
	const defaultJobsCollection = buildDefaultJobsCollection(Boolean(config.jobs?.enableConcurrencyControl));
	const collection = overrides({ defaultJobsCollection }) as Collection;
	if (collection === null || typeof collection !== 'object') {
		throw new Error('jobs.jobsCollectionOverrides debe devolver una definición de colección');
	}
	if (collection.slug !== JOBS_TABLE) {
		throw new Error(
			`jobs.jobsCollectionOverrides debe conservar el slug '${JOBS_TABLE}' (recibido '${String(collection.slug)}')`,
		);
	}
	config.collections = [...config.collections.filter((entry) => entry.slug !== JOBS_TABLE), collection];
}
