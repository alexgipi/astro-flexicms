import {
	ensureSchema,
	getAdminUserCollection,
	getDb,
	getFlexicmsConfig,
} from '../collections';
import { APIError } from '../api/errors';
import {
	AUTH_HIDDEN_FIELDS,
	AUTH_WRITE_PROTECTED_FIELDS,
	normalizeAuth,
	resolveAuthFields,
} from './fields';
import { generateUsername } from './usernames';
import { createFlexicms, getFlexicms } from '../local-api/instance';
import type { FlexiCms } from '../local-api/types';
import type { Collection, FlexiCmsConfig } from '../flexi/types';
import type { HookContext } from '../flexi/context';

/**
 * Bootstrap del primer usuario del Admin (spec `specs/admin-panel/first-user-setup/`).
 *
 * El estado inicial se decide por la colección que `getAdminUserCollection()`
 * resuelve (`admin.user` o la primera colección con `auth`), nunca por el
 * contenido global de la base de datos, y la creación pasa por el pipeline de
 * auth de la Local API (validación, hooks y hash de contraseña).
 */

export interface FirstUserState {
	/** Colección de auth del Admin; `undefined` si no existe (R1.4: sin bootstrap). */
	collection?: Collection;
	/** `true` solo si la colección de auth del Admin no tiene usuarios (R1.2). */
	empty: boolean;
}

/**
 * R1 — Estado inicial del bootstrap. Cuenta los documentos de la colección de
 * auth del Admin vía Local API con `overrideAccess` (default), sin depender del
 * `read` público ni exponer el listado al navegador (R1.3). Los documentos de
 * otras colecciones no afectan el resultado (R1.2).
 */
export async function getFirstUserState(config: FlexiCmsConfig = getFlexicmsConfig()): Promise<FirstUserState> {
	const adminCollection = getAdminUserCollection(config);
	if (!adminCollection) return { collection: undefined, empty: false };
	const { totalDocs } = await getFlexicms({ config }).count({
		collection: adminCollection.slug,
		overrideAccess: true,
	});
	return { collection: adminCollection, empty: totalDocs === 0 };
}

/** `true` si el campo es un interno de auth gestionado por FlexiCMS. */
function isAuthInternalField(name: string): boolean {
	return (AUTH_HIDDEN_FIELDS as readonly string[]).includes(name)
		|| (AUTH_WRITE_PROTECTED_FIELDS as readonly string[]).includes(name);
}

/**
 * R3.2 — Campos que el alta inicial acepta del cliente: los declarados (vía
 * `resolveAuthFields`, que inyecta `email`) visibles, no-internos y no `join`,
 * más el `password` sintético. El filtrado server-side impide que un cliente
 * escriba campos internos (`_verified`, `apiKey`, …) aunque los envíe.
 */
export function firstUserWritableFields(collection: Collection): string[] {
	const names = resolveAuthFields(collection)
		.filter((field) => {
			const name = (field as { name?: string }).name ?? '';
			return field.hidden !== true
				&& field.type !== 'join'
				&& !isAuthInternalField(name);
		})
		.map((field) => (field as { name?: string }).name ?? '');
	return [...names, 'password'];
}

/** Filtra `data` a los campos que el bootstrap acepta (R3.2/R3.4). */
function filterFirstUserData(collection: Collection, data: Record<string, unknown>): Record<string, unknown> {
	const allowed = new Set(firstUserWritableFields(collection));
	const filtered: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(data)) {
		if (allowed.has(key)) filtered[key] = value;
	}
	return filtered;
}

export interface CreateFirstUserArgs {
	/** Config explícita; sin ella usa la activa (`getFlexicmsConfig()`). */
	config?: FlexiCmsConfig;
	/** Datos del formulario (se filtra a los campos aceptados). */
	data: Record<string, unknown>;
	/** Request de la operación (hooks/access/email de verificación). */
	req?: Request;
	/** Contexto compartido de la operación. */
	context?: HookContext;
}

export interface CreateFirstUserResult {
	/** Usuario creado por el pipeline de auth (sin campos ocultos). */
	user: Record<string, unknown>;
	/** `true` si `auth.verify` está activo: hay que verificar antes de entrar (R3.5). */
	verifyRequired: boolean;
}

/** Cadena de serialización por slug: un bootstrap a la vez dentro del proceso. */
const bootstrapChains = new Map<string, Promise<unknown>>();

/**
 * R4.2 — Creación del primer usuario.
 *
 * Garantías:
 * - **Recheck server-side** de la colección vacía justo antes de crear (R4.1):
 *   ocultar el form en el cliente no es un control de seguridad.
 * - **Dentro del proceso** las altas se serializan por slug (cadena de promises),
 *   de modo que dos requests concurrentes no pueden pasar el check a la vez.
 * - **Entre procesos/instancias**, cuando el adapter implementa `transaction`
 *   (Postgres), el check + create corren dentro de una transacción del adapter;
 *   para una garantía estricta multi-instancia se recomienda ejecutar con
 *   `transactionOptions` de aislamiento serializable. **Mongo** no implementa
 *   `transaction` (spec `database/transactions` pendiente): el recheck inmediato
 *   cubre el caso secuencial y las carreras con el mismo email quedan cubiertas
 *   por el índice único; la ventana restante es una limitación documentada.
 * - El alta usa el pipeline completo de la Local API (`createOperation`):
 *   validación, hooks, `prepareAuthWriteData` y hash de contraseña (R3.3). No
 *   persiste directamente en el adapter ni habilita registro público (R4.3/R4.4).
 */
export async function createFirstUser(args: CreateFirstUserArgs): Promise<CreateFirstUserResult> {
	const config = args.config ?? getFlexicmsConfig();
	const adminCollection = getAdminUserCollection(config);
	if (!adminCollection) {
		throw new APIError('First user setup is not available without an auth collection.', 404);
	}
	const verifyRequired = Boolean(normalizeAuth(adminCollection.auth!).verify);
	const data = filterFirstUserData(adminCollection, args.data);

	const tail = bootstrapChains.get(adminCollection.slug) ?? Promise.resolve();
	const task = tail
		.catch(() => {
			/* la cadena continúa aunque el intento anterior fallara */
		})
		.then(() => performFirstUserCreate(config, adminCollection, data, args));
	bootstrapChains.set(adminCollection.slug, task);
	try {
		const user = await task;
		return { user, verifyRequired };
	} finally {
		if (bootstrapChains.get(adminCollection.slug) === task) {
			bootstrapChains.delete(adminCollection.slug);
		}
	}
}

async function performFirstUserCreate(
	config: FlexiCmsConfig,
	adminCollection: Collection,
	data: Record<string, unknown>,
	args: CreateFirstUserArgs,
): Promise<Record<string, unknown>> {
	const db = getDb(config);
	await ensureSchema(config);

	/**
	 * R3.3: deriva los campos de auth gestionados. La colección efectiva incluye
	 * el `username` inyectado por auth (obligatorio aunque no se declare): se
	 * genera desde el email cuando el cliente no lo trae, igual que el pipeline
	 * del CRUD (`createOperation`).
	 */
	if (data.username === undefined || data.username === null || data.username === '') {
		data = { ...data, username: await generateUsername(db, adminCollection.slug, data.email) };
	}

	const createOptions = {
		collection: adminCollection.slug,
		data,
		overrideAccess: true,
		req: args.req,
		context: args.context,
	};

	if (typeof db.transaction === 'function') {
		// R4.1/R4.2: recheck + create dentro de la transacción del adapter. La
		// instancia acotada reutiliza el pipeline completo con el `db` de la tx.
		return db.transaction(async (tx) => {
			const total = await tx.count(adminCollection.slug);
			if (total > 0) throw new APIError('The first user already exists.', 403);
			const scoped: FlexiCms = createFlexicms({ ...config, db: tx }, true);
			return scoped.create({ ...createOptions, disableTransaction: true });
		});
	}

	// Adapter sin `transaction` (p. ej. Mongo): recheck inmediato + create.
	// Limitación documentada en `createFirstUser` (R4.2).
	const total = await db.count(adminCollection.slug);
	if (total > 0) throw new APIError('The first user already exists.', 403);
	return getFlexicms({ config }).create(createOptions);
}
