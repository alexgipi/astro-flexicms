import { getFlexicmsConfig, setFlexicmsConfig } from '../collections';
import type { FlexiCmsConfig } from '../flexi/types';
import { createHash } from 'node:crypto';
import { ensureSchema as ensureSchemaFor } from '../collections';
import { sendEmail as sendEmailWithConfig } from '../auth/email';
import {
	findOperation,
	findByIDOperation,
	countOperation,
	findDistinctOperation,
	createOperation,
	updateOperation,
	deleteOperation,
	restoreOperation,
	duplicateOperation,
	removeUploadFileOperation,
	findGlobalOperation,
	updateGlobalOperation,
} from './operations';
import {
	findVersionsOperation,
	findVersionByIDOperation,
	restoreVersionOperation,
	findGlobalVersionsOperation,
	findGlobalVersionByIDOperation,
	restoreGlobalVersionOperation,
} from '../versions/operations';
import {
	localLogin,
	localRedeemRefreshToken,
	localForgotPassword,
	localResetPassword,
	localUnlock,
	localVerifyEmail,
	localAuth,
} from './auth';
import type { FlexiCms, SendEmailOptions } from './types';
import {
	cancelJobByIDOperation,
	cancelJobOperation,
	queueJobOperation,
} from '../jobs/operations';
import { runJobsByIDOperation, runJobsOperation } from '../jobs/runner';
import { handleSchedulesOperation } from '../jobs/scheduler';
import { applyJobsCollectionOverrides } from '../jobs/collection';
import { schedulePublishOperation } from '../versions/scheduled-publish';

/**
 * Crea una instancia de la Local API (AGENTS.md: el nombre canónico es
 * `flexicms`). `ensureSchema` corre perezosamente y se memoiza por instancia
 * (spec local-api L1). Con `prodMigrations: true` en el adapter, las
 * migraciones pendientes corren al completar esa inicialización, solo en
 * producción (spec migrations R5.4). Las instancias `eager` (uso interno con
 * adapter acotado a transacción) no disparan `prodMigrations`.
 */
function configFingerprint(config: FlexiCmsConfig): string {
	// El adapter (`db`) no entra al fingerprint: sus handles (proxies de
	// acceso directo, pools, clientes de driver) no son serializables y no
	// afectan la forma del esquema — `ensureSchema` consume el adapter por
	// referencia. Serializarlo rompería (p. ej. el proxy Mongo responde a
	// `toJSON` con error de slug no registrado) y costaría O(handles).
	const { db: _db, ...serializable } = config;
	return createHash('sha256')
		.update(JSON.stringify(serializable, (_k, v) => (typeof v === 'function' ? '[fn]' : v)))
		.digest('hex');
}

export function createFlexicms(config: FlexiCmsConfig, eager = false): FlexiCms {
	// jobs/spec R5 (F5): el override opcional registra `flexicms_jobs` como
	// colección de inspección read-only antes de cualquier cálculo (fingerprint
	// incluido, para que `ensureSchema` la vea).
	applyJobsCollectionOverrides(config);
	let schemaReady = eager;
	let schemaFingerprint = eager ? configFingerprint(config) : '';
	const isProd = process.env.NODE_ENV === 'production';
	// migrations R5.4: `prodMigrations` corre una sola vez por instancia, al
	// completar la inicialización (tras `ensureSchema`). Se marca como corrido
	// aunque falle: el error se propaga a la operación que disparó la
	// inicialización y reintenterlo en cada petición duplicaría el daño.
	let prodMigrationsDone = false;
	const runProdMigrations = async (): Promise<void> => {
		if (prodMigrationsDone) return;
		prodMigrationsDone = true;
		if ((config.db as { prodMigrations?: boolean } | undefined)?.prodMigrations !== true) return;
		// Import perezoso: `@flexicms/db/migrate` no debe entrar al grafo SSR
		// de Vite salvo que las migraciones de producción se activen (ver la
		// nota del barrel `@flexicms/db`).
		const { runMigrations } = await import('@flexicms/db/migrate');
		const ran = await runMigrations({
			adapter: config.db,
			flexicms,
			dataLoss: {
				// R4.3 en ejecución no interactiva: solo el env acepta
				// destructivos; sin él el runner aborta y el arranque falla
				// alto (parity R5.3: el deploy se rechaza).
				acceptDataLoss:
					process.env.FLEXICMS_ACCEPT_DATA_LOSS === '1' || process.env.FLEXICMS_ACCEPT_DATA_LOSS === 'true',
				log: (message) => console.error(message),
			},
		});
		if (ran.length > 0) {
			console.info(
				`[flexicms:db] prodMigrations (spec migrations R5.4): ${ran.length} migración(es) aplicadas al inicializar: ${ran.join(', ')}`,
			);
		}
	};
	const ensure = async (): Promise<void> => {
		const next = configFingerprint(config);
		if (schemaReady && (isProd || next === schemaFingerprint)) return;
		await ensureSchemaFor(config);
		schemaReady = true;
		schemaFingerprint = next;
		if (isProd) await runProdMigrations();
	};

	/**
	 * L10 — `disableErrors: true` convierte los errores de las operaciones de
	 * lectura en un valor vacío en lugar de lanzar (find → `{docs: []}`,
	 * findByID/findGlobal → `null`, count → `{totalDocs: 0}`). El resto de
	 * operaciones lanza el error tal cual.
	 */
	const read = <A extends { disableErrors?: boolean }, R>(
		fn: (flexicms: FlexiCms, args: A) => Promise<R>,
		empty: R,
	): ((args: A) => Promise<R>) => {
		return async (args: A): Promise<R> => {
			await ensure();
			if (args?.disableErrors === true) {
				try {
					return await fn(flexicms, args);
				} catch (error) {
					void error;
					return empty;
				}
			}
			return fn(flexicms, args);
		};
	};

	const run = <A, R>(fn: (flexicms: FlexiCms, args: A) => Promise<R>): ((args: A) => Promise<R>) => {
		return async (args: A): Promise<R> => {
			await ensure();
			return fn(flexicms, args);
		};
	};

	const flexicms: FlexiCms = {
		config,
		// mongodb-adapter R2.1: acceso directo al adapter (parity `payload.db`).
		db: config.db,
		find: read(findOperation, { docs: [] } as never),
		findByID: read(findByIDOperation, null as never),
		count: read(countOperation, { totalDocs: 0 } as never),
		findDistinct: read(findDistinctOperation, {
			values: [],
			field: '',
			totalDocs: 0,
			limit: 0,
			perPage: 0,
			totalPages: 0,
			page: 1,
			pagingCounter: 0,
			hasPrevPage: false,
			hasNextPage: false,
			prevPage: null,
			nextPage: null,
		} as never),
		create: run(createOperation),
		update: run(updateOperation),
		delete: run(deleteOperation),
		restore: run(restoreOperation),
		duplicate: run(duplicateOperation),
		removeUploadFile: run(removeUploadFileOperation),
		findGlobal: read(findGlobalOperation, null as never),
		updateGlobal: run(updateGlobalOperation),
		findVersions: read(findVersionsOperation, { docs: [] } as never),
		findVersionByID: read(findVersionByIDOperation, null as never),
		restoreVersion: run(restoreVersionOperation),
		findGlobalVersions: read(findGlobalVersionsOperation, { docs: [] } as never),
		findGlobalVersionByID: read(findGlobalVersionByIDOperation, null as never),
		restoreGlobalVersion: run(restoreGlobalVersionOperation),
		auth: run(localAuth),
		login: run(localLogin),
		redeemRefreshToken: run(localRedeemRefreshToken),
		forgotPassword: run(localForgotPassword),
		resetPassword: run(localResetPassword),
		unlock: run(localUnlock),
		verifyEmail: run(localVerifyEmail),
		sendEmail: (args: SendEmailOptions) => sendEmailWithConfig(config, args.message),
		// spec jobs-queue/jobs R8: montado con el patrón de wrappers existente;
		// `run` garantiza `ensureSchema` (la tabla interna se crea perezosamente).
		jobs: {
			queue: run(queueJobOperation),
			cancelByID: run(cancelJobByIDOperation),
			cancel: run(cancelJobOperation),
			// spec jobs-queue/queues R4/R6: runner montado con el mismo patrón.
			run: run(runJobsOperation),
			runByID: run(runJobsByIDOperation),
			// spec jobs-queue/schedules R4: scheduler montado con el mismo patrón.
			handleSchedules: run(handleSchedulesOperation),
			// versions/spec V1.7/V4.11: encola publish/unpublish con `waitUntil`.
			schedulePublish: run(schedulePublishOperation),
		},
	} as unknown as FlexiCms;

	return flexicms;
}

let singleton: FlexiCms | null = null;

/**
 * Devuelve la instancia global de FlexiCMS, creándola si es la primera llamada
 * (spec local-api L1–L2). Sin argumentos carga `flexicms.config.ts`; con
 * `{ config }` usa la configuración dada.
 */
export function getFlexicms(options: { config?: FlexiCmsConfig } = {}): FlexiCms {
	if (options.config) {
		setFlexicmsConfig(options.config);
		singleton = createFlexicms(options.config);
		return singleton;
	}
	const config = getFlexicmsConfig();
	if (!singleton || singleton.config !== config) {
		singleton = createFlexicms(config);
	}
	return singleton;
}
