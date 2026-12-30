import { randomUUID } from 'node:crypto';

import type { Collection, CollectionField, FlexiCmsConfig, FlexiCmsRequest, Global, HookContext, JoinFieldType } from '../flexi';
import {
	getCollection as getCollectionFromConfig,
	getGlobal as getGlobalFromConfig,
	findFieldByPath,
} from '../flexi/config-helpers';
import {
	buildAccessRequest,
	mergeWhere,
	resolveAccess,
	filterFieldsByAccess,
	stripFieldAccess,
	deniedFieldPaths,
	type AccessOperation,
} from '../access';
import { createHookContext } from '../hooks/context';
import {
	createCollectionOpCtx,
	collectionHookArgs,
	runCollectionEffect,
	runCollectionTransform,
	runCollectionReadTransform,
	runCollectionFieldReadPhase,
} from '../hooks/collections';
import {
	createGlobalOpCtx,
	globalHookArgs,
	runGlobalEffect,
	runGlobalTransform,
	runGlobalReadTransform,
} from '../hooks/globals';
import { runFieldHooks } from '../hooks/fields';
import { populate } from '../populate';
import { resolveNestedWhere } from '../nested-where';
import { resolveGeoWhere } from '../geo-where';
import { isIncludeSelect, knownColumns, projectNestedDocs, resolveSelectColumns } from '../select';
import { buildSearchWhere, matchesSearch, SEARCH_TERM_MAX } from '../search';
import { DEFAULT_LIMIT, paginationMeta } from '../pagination';
import { injectGlobalSlugFields, injectSlugFields, applySlugAutogenerate, effectiveUnique } from '../slug';
import { defaultSlugify } from '../slugify';
import { prepareAuthWriteData, normalizeAuth, stripHiddenFields, hasAuth } from '../auth/fields';
import { generateUsername } from '../auth/usernames';
import { sendVerificationEmail } from '../auth/email';
import { findInvalidRelations, globalBootstrapData } from '../collections';
import { getFlexicmsConfig } from '../collections';
import { buildRecord, buildPatch, emptyValue, normalizeArrayFieldValues } from '../casting';
import { ensureRowIds, stripRowIds } from '../row-ids';
import { flattenContainerFields, flattenFieldPaths } from '../layout';
import { findCustomIDField, hasCustomID, validateCustomIDValue } from '../custom-id';
import { applyFieldDefaults, validateFieldsData } from '../validation';
import { friendlyDbError } from '@flexicms/db/errors';
import { addUploadURL, injectUploadFields, isUploadCollection, normalizeOperationUpload, readUpload, removeUpload, shouldDeleteUpload, storeUpload, stripManagedUploadInput, uploadMetadata, UPLOAD_MANAGED_FIELDS, type StoredUpload } from '../uploads/runtime';
import { normalizeUploadFilename, normalizeUploadPrefix, UploadValidationError, type NormalizedUploadFile } from '../uploads/storage';
import { cropUploadImage } from '../uploads/image-processing';
import { normalizeUploadEdits, type UploadCrop } from '../uploads/edits';
import type { DatabaseAdapter, ListOptions, SortKey, Where } from '@flexicms/db';
import { adapterCapabilities } from '@flexicms/db/capabilities';
import { parseSortParam } from '../parse-sort';
import { latestVersionSnapshot, saveVersionSnapshot, snapshotFromVersionRecord } from '../versions/store';
import { isTrashed } from '../trash';
import { draftsEnabled, injectDraftStatusField, isStatusLocalized, resolveDraftWriteMode, statusForLocale } from '../versions/status';
import { matchesAccessWhere } from '../versions/access';
import { assignChangedJoinOrderKeys, assignOrderKeys, getJoinOrderFieldName, getOrderRankDefinitions, injectOrderFields, validateOrderKeys } from '../orderable';
import { APIError, ValidationError, forbiddenError, notFoundError } from './errors';
import { getLock, isLockAlive, isLockDocumentsEnabled, lockUserId, shouldEnforceLock } from '../locks';
import { resolveLocaleContext, configLocales, type LocaleResolution } from '../localization/resolve';
import { hasLocalizedFields, mergeLocalizedWrite, resolveLocalizedDoc, validationLocaleView, wrapLocalizedDefaults } from '../localization/fields';
import {
	operationTransactionID,
	setOperationTransactionID,
} from './types';
import type {
	CountOptions,
	CountResult,
	CreateOptions,
	DeleteOptions,
	DeleteResult,
	Document,
	DuplicateOptions,
	FindByIDOptions,
	FindDistinctOptions,
	FindDistinctResult,
	FindGlobalOptions,
	FindOptions,
	FindResponse,
	FlexiCms,
	ManyResult,
	OperationRequest,
	RemoveUploadFileOptions,
	RestoreOptions,
	UpdateGlobalOptions,
	UpdateOptions,
	UpdateResult,
} from './types';

/**
 * Ventana transaccional de las operaciones de cambio de datos (transactions
 * R2). Tres modos, en orden:
 *
 * 1. **Transacción compartida (R2.2):** algún `req` trae `transactionID` (la
 *    operación corre anidada en otra, p. ej. desde un hook) → `persist` corre
 *    sobre el handle activo, sin abrir transacción nueva; el commit/rollback
 *    pertenece a la ventana exterior.
 * 2. **Transacción propia por ID (R3):** el adapter soporta acceso directo →
 *    `beginTransaction`, ID estampado en los `req` presentes (los hooks de la
 *    ventana lo propagan), commit al success / rollback al fallo.
 * 3. **Degradado:** `disableTransaction` (R4.2), adapter sin transacciones, o
 *    `beginTransaction → null` (deshabilitado R4.1 / Mongo sin replica set
 *    R1.2) → `persist` corre sin garantía all-or-nothing.
 *
 * Los adapters custom con solo el callback `transaction` usan el modo 3 vía
 * callback (compatibilidad, adapter-interface F1).
 */
/**
 * DB efectiva de una operación: si `req` trae una transacción activa
 * (anidada o ventana exterior), las lecturas también corren sobre el mismo
 * handle para ver escrituras aún no confirmadas (transactions R2.2).
 */
function operationDb(config: FlexiCmsConfig, req?: OperationRequest): DatabaseAdapter {
	const id = operationTransactionID(req);
	if (id !== undefined && config.db.transactionAdapter) {
		return config.db.transactionAdapter(id);
	}
	return config.db;
}

async function runWriteTransaction<T>(
	config: FlexiCmsConfig,
	window: { reqs?: (OperationRequest | undefined)[]; disableTransaction?: boolean },
	persist: (db: DatabaseAdapter) => Promise<T>,
): Promise<T> {
	const db = config.db;
	const sharedID = (window.reqs ?? [])
		.map(operationTransactionID)
		.find((id) => id !== undefined);
	if (sharedID !== undefined) {
		if (!db.transactionAdapter) {
			throw new APIError(
				'El adapter no soporta compartir la transacción activa vía req.transactionID (specs/database/transactions R2.2)',
				500,
			);
		}
		return persist(db.transactionAdapter(sharedID));
	}
	if (window.disableTransaction === true || !db.transaction) return persist(db);
	if (adapterCapabilities(db).transactionIDs) {
		const id = await db.beginTransaction!();
		// null = deshabilitado/degradado en runtime (R3.1/R1.2): sin transacción.
		if (id === null) return persist(db);
		const stamped = (window.reqs ?? []).filter((req): req is OperationRequest => req !== undefined);
		// R2.4 (parity Payload): el ID permanece en el `req` tras el commit. Un
		// hook async no awaited que lo propague después de la ventana falla con
		// error explícito (handle ya finalizado) en lugar de persistir en una
		// transacción nueva sin que el caller lo sepa.
		for (const req of stamped) setOperationTransactionID(req, id);
		try {
			const result = await persist(db.transactionAdapter!(id));
			await db.commitTransaction!(id);
			return result;
		} catch (error) {
			await db.rollbackTransaction!(id).catch(() => undefined);
			throw error;
		}
	}
	return db.transaction((tx) => persist(tx));
}

/** Colección de la config con slug y campos inyectados (slug flags) resueltos. */
function resolveCollection(config: FlexiCmsConfig, slug: string): Collection {
	const collection = getCollectionFromConfig(config, slug);
	if (!collection) throw new APIError(`Unknown collection: ${slug}`, 404);
	return injectOrderFields(injectDraftStatusField(
		injectUploadFields({ ...collection, fields: injectSlugFields(collection) }),
		'collection',
		config,
	), config);
}

function resolveGlobal(config: FlexiCmsConfig, slug: string): Global {
	if (!slug) throw new APIError('Missing parameters', 400);
	const global = getGlobalFromConfig(config, slug);
	if (!global) throw new APIError(`Unknown global: ${slug}`, 404);
	return injectDraftStatusField(global, 'global', config);
}

/** Fila única del global, identificada por `globalType` (parity Payload). */
async function findGlobalRow(
	config: FlexiCmsConfig,
	slug: string,
	select?: string[],
	db: DatabaseAdapter = config.db,
): Promise<Document | null> {
	const rows = await db.list(slug, {
		where: { globalType: { equals: slug } },
		limit: 1,
		...(select ? { select } : {}),
	});
	return (rows[0] as Document | undefined) ?? null;
}

async function applyStatusAllLocales(
	owner: Collection | Global,
	scope: 'collection' | 'global',
	data: Record<string, unknown>,
	rawExisting: Record<string, unknown> | undefined,
	options: { overrideAccess?: boolean; req?: OperationRequest; publishAllLocales?: boolean; unpublishAllLocales?: boolean; locale?: unknown },
	config: FlexiCmsConfig,
	localization: LocaleResolution | null,
): Promise<void> {
	if (!localization || !isStatusLocalized(owner, scope, config)) return;
	// Sin `_status` en el patch ni flags all-locales no hay nada que expandir.
	// (`locale: 'all'` + `_status: 'string'` entra por `returnAllLocales`.)
	if (!Object.hasOwn(data, '_status') && !options.publishAllLocales && !options.unpublishAllLocales) return;
	let target: string | undefined;
	if (options.publishAllLocales) target = 'published';
	else if (options.unpublishAllLocales) target = 'draft';
	else if (localization.returnAllLocales && typeof data._status === 'string') target = data._status;
	if (!target) return;

	const codes = configLocales(config).map((l) => l.code);
	let accessible = codes;
	const fa = config.localization?.filterAvailableLocales;
	if (fa && !options.overrideAccess) {
		try {
			const res = await fa({ req: options.req as FlexiCmsRequest, locales: configLocales(config) });
			if (Array.isArray(res)) {
				accessible = res
					.map((l: any) => (typeof l === 'string' ? l : l?.code))
					.filter((c: any) => typeof c === 'string' && codes.includes(c));
				if (accessible.length === 0) accessible = codes;
			}
		} catch {
			accessible = codes;
		}
	}

	const previous = rawExisting?.['_status'];
	const base: Record<string, unknown> = (previous && typeof previous === 'object' && !Array.isArray(previous))
		? { ...(previous as Record<string, unknown>) }
		: {};
	for (const code of accessible) base[code] = target;
	data['_status'] = base;
}

interface OpAccessArgs {
	flexicms: FlexiCms;
	collection: Collection | Global;
	operation: AccessOperation;
	user?: Record<string, unknown> | null;
	context?: HookContext;
	overrideAccess?: boolean;
	id?: string | number;
	data?: Record<string, unknown>;
	doc?: Record<string, unknown>;
}

/**
 * Evalúa el access de una operación (spec local-api L5–L6): con el default
 * `overrideAccess: true` se salta por completo; con `overrideAccess: false`
 * se respeta y `false` se traduce a un `forbiddenError`.
 */
async function opAccess(args: OpAccessArgs): Promise<true | Where> {
	if (args.overrideAccess !== false) return true;
	const req = buildAccessRequest(
		args.collection,
		args.user ?? null,
		args.flexicms.config,
		args.context,
		args.flexicms,
	);
	const resolution = await resolveAccess({
		owner: args.collection,
		operation: args.operation,
		req,
		id: args.id,
		data: args.data,
		doc: args.doc,
	});
	if (resolution === false) throw forbiddenError();
	return resolution === true ? true : resolution;
}

interface EnforceLockArgs {
	config: FlexiCmsConfig;
	owner: Collection | Global;
	docId?: string | number | null;
	user?: Record<string, unknown> | null;
	overrideLock?: boolean;
}

/**
 * admin/locked-documents/spec R4.2–R4.4: con `overrideLock: false` un lock
 * vivo de otro usuario bloquea la escritura **antes** de hooks o de tocar
 * datos. El default (`true`) ni consulta la tabla de locks; un lock propio
 * nunca bloquea; `lockDocuments: false` tampoco consulta.
 */
async function enforceDocumentLock(args: EnforceLockArgs): Promise<void> {
	if (!shouldEnforceLock(args)) return;
	if (!isLockDocumentsEnabled(args.owner)) return;
	const lock = await getLock(args.config.db, { slug: args.owner.slug, docId: args.docId ?? null });
	if (!lock || !isLockAlive(lock)) return;
	const current = lockUserId(args.user);
	if (current !== null && current === lock.user) return;
	throw new APIError(
		`This document is currently locked by user ${lock.user}. Unlock it or pass overrideLock: true to proceed.`,
		423,
	);
}

/** Aplica `stripHiddenFields` al resultado salvo con `showHiddenFields: true` (L8). */
async function finalDocs(
	docs: Document[],
	owner: Collection | Global,
	showHidden: boolean | undefined,
	config?: FlexiCmsConfig,
): Promise<Document[]> {
	for (const doc of docs) normalizeArrayFieldValues(owner.fields, doc, config);
	const urlCache = new Map<string, string>();
	const withUploadURLs = config && 'upload' in owner
			? await Promise.all(docs.map((doc) => addUploadURL(owner, doc, config, { includeStorageKeys: showHidden === true, urlCache })))
			: docs;
	return showHidden === true ? withUploadURLs : stripHiddenFields(withUploadURLs, owner);
}

/** populate oculta metadata interna de sus filas; `showHiddenFields` restaura los ranks propios. */
function restoreOrderFields(
	docs: Record<string, unknown>[],
	source: Record<string, unknown>[],
	collection: Collection,
	config: FlexiCmsConfig,
	showHiddenFields?: boolean,
): Record<string, unknown>[] {
	if (showHiddenFields !== true) return docs;
	const names = getOrderRankDefinitions(config, collection.slug).map((definition) => definition.field);
	return docs.map((doc, index) => {
		const out = { ...doc };
		for (const name of names) if (Object.hasOwn(source[index] ?? {}, name)) out[name] = source[index][name];
		return out;
	});
}

async function validateUploadReferences(args: {
	collection: Collection | Global;
	data: Record<string, unknown>;
	fullData: Record<string, unknown>;
	operation: 'create' | 'update';
	user?: Record<string, unknown> | null;
	context: HookContext;
	flexicms: FlexiCms;
	overrideAccess: boolean;
	req?: OperationRequest;
}): Promise<{ field: string; message: string }[]> {
	const errors: { field: string; message: string }[] = [];
	const { config } = args.flexicms;
	const uploadFields = flattenFieldPaths(args.collection.fields).filter(({ field }) => field.type === 'upload');
	for (const { path, field } of uploadFields) {
		const occurrences = getUploadFieldOccurrences(args.fullData, path);
		for (const occurrence of occurrences) {
			const { value } = occurrence;
			if (value === null || value === undefined || value === '') continue;
			const references = Array.isArray(value) ? value : [value];
			const polymorphic = Array.isArray(field.relationTo);
			for (const reference of references) {
				const relationTo = polymorphic
					? reference && typeof reference === 'object' && !Array.isArray(reference)
						? String((reference as Record<string, unknown>).relationTo ?? '')
						: ''
					: String(field.relationTo ?? '');
				const id = polymorphic
					? reference && typeof reference === 'object' && !Array.isArray(reference)
						? String((reference as Record<string, unknown>).value ?? '')
						: ''
					: String(reference);
				const target = getCollectionFromConfig(config, relationTo);
				if (!target || !target.upload || !id) {
					errors.push({ field: path, message: 'La referencia de upload no apunta a un documento válido' });
					continue;
				}

				let filterWhere: Where = {};
				const filter = (field as CollectionField & { filterOptions?: unknown }).filterOptions;
				if (typeof filter === 'function') {
					try {
						const result = filter({
							relationTo,
							id,
							data: args.fullData,
							siblingData: occurrence.siblingData,
							operation: args.operation,
							req: args.req as FlexiCmsRequest | undefined,
							path,
						});
						if (result === false) {
							errors.push({ field: path, message: 'El upload no está permitido por filterOptions' });
							continue;
						}
						if (result !== true) {
							if (!result || typeof result !== 'object' || Array.isArray(result)) {
								errors.push({ field: path, message: 'filterOptions debe devolver un Where, true o false' });
								continue;
							}
							filterWhere = result as Where;
						}
					} catch {
						errors.push({ field: path, message: 'No se pudo evaluar filterOptions para el upload' });
						continue;
					}
				} else if (filter && typeof filter === 'object') {
					filterWhere = filter as Where;
				}

				let accessWhere: Where = {};
				if (!args.overrideAccess) {
					const targetReq = buildAccessRequest(target, args.user, config, args.context, args.flexicms);
					const access = await resolveAccess({
						owner: target,
						operation: 'read',
						req: targetReq,
						id,
					});
					if (access === false) {
						errors.push({ field: path, message: 'No se permite leer el documento de upload referenciado' });
						continue;
					}
					if (access !== true) accessWhere = access;
				}
				const matches = await config.db.list(relationTo, {
					where: { and: [{ id: { equals: id } }, filterWhere, accessWhere] },
					limit: 1,
				});
				if (!matches[0]) {
					errors.push({ field: path, message: 'El documento de upload no existe o no cumple las restricciones de acceso/filtro' });
				}
			}
		}
	}
	return errors;
}

async function validateRelationshipFilters(args: {
	collection: Collection | Global;
	data: Record<string, unknown>;
	fullData: Record<string, unknown>;
	operation: 'create' | 'update';
	db: DatabaseAdapter;
	req?: OperationRequest;
}): Promise<{ field: string; message: string }[]> {
	const errors: { field: string; message: string }[] = [];
	for (const { path, field } of flattenFieldPaths(args.collection.fields).filter(({ field }) => field.type === 'relationship')) {
		const occurrences = getUploadFieldOccurrences(args.data, path);
		for (const { value, siblingData } of occurrences) {
			if (value === null || value === undefined) continue;
			const polymorphic = Array.isArray(field.relationTo);
			const allowed: readonly string[] = Array.isArray(field.relationTo)
				? field.relationTo
				: typeof field.relationTo === 'string' ? [field.relationTo] : [];
			const values = Array.isArray(value) ? value : [value];
			for (const item of values) {
				let relationTo: unknown = field.relationTo;
				let id: unknown = item;
				if (polymorphic) {
					if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
					const ref = item as Record<string, unknown>;
					relationTo = ref.relationTo;
					id = ref.value;
				}
				const validID = (typeof id === 'string' && id.trim() !== '') ||
					(typeof id === 'number' && Number.isFinite(id));
				if (typeof relationTo !== 'string' || !allowed.includes(relationTo) || !validID) continue;
				const filter = (field as CollectionField & { filterOptions?: unknown }).filterOptions;
				if (filter === undefined) continue;
				let where: Where = {};
				if (typeof filter === 'function') {
					try {
						const result = await filter({
							relationTo,
							id,
							data: args.fullData,
							siblingData,
							operation: args.operation,
							req: args.req as FlexiCmsRequest | undefined,
							path,
						});
						if (result === false) {
							errors.push({ field: path, message: `la referencia '${id}' está excluida por filterOptions` });
							continue;
						}
						if (result !== true) {
							if (!result || typeof result !== 'object' || Array.isArray(result)) {
								errors.push({ field: path, message: 'filterOptions debe devolver un Where, true o false' });
								continue;
							}
							where = result as Where;
						}
					} catch {
						errors.push({ field: path, message: 'No se pudo evaluar filterOptions para la relación' });
						continue;
					}
				} else {
					where = filter as Where;
				}
				const matches = await args.db.list(relationTo, {
					where: { and: [{ id: { equals: id as string | number } }, where] },
					limit: 1,
				});
				if (!matches[0]) errors.push({ field: path, message: `la referencia '${id}' no cumple filterOptions` });
			}
		}
	}
	return errors;
}

function getUploadFieldOccurrences(
	data: Record<string, unknown>,
	path: string,
): Array<{ value: unknown; siblingData: Record<string, unknown> }> {
	let nodes: Array<{ value: unknown; siblingData: Record<string, unknown> }> = [
		{ value: data, siblingData: data },
	];
	const segments = path.split('.');
	for (let index = 0; index < segments.length; index++) {
		const segment = segments[index];
		const isLeaf = index === segments.length - 1;
		const next: Array<{ value: unknown; siblingData: Record<string, unknown> }> = [];
		const visit = (value: unknown) => {
			if (Array.isArray(value)) {
				for (const item of value) visit(item);
				return;
			}
			if (!value || typeof value !== 'object') return;
			const parent = value as Record<string, unknown>;
			if (!Object.hasOwn(parent, segment)) return;
			next.push({ value: parent[segment], siblingData: parent });
		};
		for (const node of nodes) visit(node.value);
		nodes = next;
		if (isLeaf) break;
	}
	return nodes;
}

function populateReadAccess(
	flexicms: FlexiCms,
	user: Record<string, unknown> | null | undefined,
	context: HookContext,
	overrideAccess: boolean | undefined,
) {
	if (overrideAccess !== false) return undefined;
	return async (collection: Collection, id: string): Promise<Where | false> => {
		const req = buildAccessRequest(collection, user, flexicms.config, context, flexicms);
		const resolution = await resolveAccess({ owner: collection, operation: 'read', req, id });
		return resolution === true ? {} : resolution;
	};
}

function invalidRelationsMessage(invalid: { field: string; invalidIds: string[]; message?: string }[]): string {
	return `Referencias de relación inválidas: ${invalid
		.map((p) => `${p.field}: ${p.message ?? p.invalidIds.join(', ')}`)
		.join('; ')}`;
}

function getValueAtPath(value: Record<string, unknown>, path: string): unknown {
	return path.split('.').filter(Boolean).reduce<unknown>((current, part) => {
		if (!current || typeof current !== 'object' || Array.isArray(current)) return undefined;
		return (current as Record<string, unknown>)[part];
	}, value);
}

function joinReferenceMatches(value: unknown, ownerSlug: string, relationTo: string | string[], parentId: unknown): boolean {
	const values = Array.isArray(value) ? value : [value];
	return values.some((raw) => {
		let id: unknown = raw;
		if (Array.isArray(relationTo)) {
			if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
			const reference = raw as Record<string, unknown>;
			if (reference.relationTo !== ownerSlug) return false;
			id = reference.value;
		}
		if (id && typeof id === 'object' && !Array.isArray(id)) {
			const reference = id as Record<string, unknown>;
			id = reference.id ?? reference.value;
		}
		return String(id ?? '') === String(parentId ?? '');
	});
}

/**
 * fields/join R4 — resuelve los campos `join` (virtuales) de cada doc.
 *
 * El valor de cada join es `{ docs, hasNextPage, totalDocs? }` (parity Payload):
 * - `docs` con paginación (`defaultLimit`/`limit`), populate (`maxDepth`) y `sort`;
 * - `hasNextPage` siempre (probe `limit + 1`);
 * - `totalDocs` solo si `count: true` (vía `countOperation`).
 *
 * Soporta query options por join (`options.joins[fieldName]`: `limit`/`where`/
 * `sort`/`count`) y `joins: false` para desactivar toda la resolución. Reutiliza
 * `findOperation`, por lo que el acceso `read` de la colección objetivo se
 * revalida y sus hooks corren igual que en REST. N+1 deliberado; los scopes `on`
 * directos se filtran en la BD, y los `on` anidados/polimórficos se filtran en
 * memoria después del read-access check para mantener paridad entre adapters.
 */
export async function resolveJoins(
	flexicms: FlexiCms,
	owner: Collection | Global,
	docs: Record<string, unknown>[],
	options: {
		user?: FindOptions['user'];
		context?: HookContext;
		overrideAccess?: boolean;
		select?: FindOptions['select'];
		showHiddenFields?: boolean;
		joins?: FindOptions['joins'];
		skipJoins?: boolean;
		/**
		 * Locale/fallback de la operación (localization/spec R7): los docs unidos
		 * por cada join se resuelven con el mismo locale que el documento padre.
		 */
		locale?: FindOptions['locale'];
		fallbackLocale?: FindOptions['fallbackLocale'];
		/**
		 * Override de la profundidad de populate de los docs devueltos por cada
		 * join. Default: `join.maxDepth ?? 0` (parity API). El Admin usa `depth: 1`
		 * para renderizar los labels (`useAsTitle`) de las columnas relación.
		 */
		depth?: number;
	},
): Promise<Record<string, unknown>[]> {
	if (options.joins === false || options.skipJoins === true) return docs;
	const joins = owner.fields.filter((f): f is CollectionField & JoinFieldType => f.type === 'join');
	if (joins.length === 0 || docs.length === 0) return docs;

	const rawSelect = options.select;
	const includeMode = isIncludeSelect(rawSelect);
	const joinsToResolve = joins.filter((join) => {
		if (join.hidden === true && options.showHiddenFields !== true) return false;
		if (rawSelect === undefined) return true;
		// No se resuelve un join excluido explícitamente (false en modo exclude) ni uno
		// no mencionado en modo include.
		return includeMode ? rawSelect[join.name] === true : rawSelect[join.name] !== false;
	});
	if (joinsToResolve.length === 0) return docs;

	const joinsOptions = options.joins !== undefined ? options.joins : undefined;

	return Promise.all(
		docs.map(async (doc) => {
			const out = { ...doc };
			for (const join of joinsToResolve) {
				const target = getCollectionFromConfig(flexicms.config, join.collection);
				const onField = target ? findFieldByPath(target.fields, join.on.split('.')) : undefined;
				const canQueryScope = Boolean(onField && !join.on.includes('.') && !Array.isArray(onField.relationTo));
				const base: Where | undefined = canQueryScope
					? { [join.on]: { [onField?.hasMany ? 'contains' : 'equals']: doc.id } }
					: undefined;

				const joinQuery = joinsOptions?.[join.name];
				const queryWhere = joinQuery?.where;
				const filters = [
					...(base ? [base] : []),
					...(join.where ? [join.where as Where] : []),
					...(queryWhere ? [queryWhere] : []),
				];
				const combined = filters.length > 1 ? { and: filters } : filters[0];

				let limit = join.defaultLimit ?? 10;
				if (joinQuery?.limit !== undefined) {
					if (!Number.isInteger(joinQuery.limit) || joinQuery.limit < 0) {
						throw new APIError(`joins['${join.name}'].limit debe ser un entero >= 0`, 400);
					}
					limit = joinQuery.limit;
				}

				let sort: SortKey[] | undefined;
				const sortRaw = joinQuery?.sort ?? join.defaultSort;
				if (sortRaw !== undefined) {
					const parsedSort = parseSortParam(sortRaw.split(','));
					if ('error' in parsedSort) {
						throw new APIError(`joins['${join.name}'].sort inválido: '${sortRaw}'`, 400);
					}
					sort = parsedSort.sort;
				} else if (join.orderable === true) {
					sort = [
						{ field: getJoinOrderFieldName(owner.slug, join.name), direction: 'asc' },
						{ field: 'id', direction: 'asc' },
					];
				}

				const count = joinQuery?.count === true;
				// Probe de `limit + 1` para `hasNextPage` sin count extra (parity Payload).
				const effectiveLimit = limit > 0 ? limit + 1 : 0;

				try {
					const result = await findOperation(flexicms, {
						collection: join.collection,
						where: combined,
						sort,
						limit: canQueryScope ? effectiveLimit : 0,
						depth: options.depth ?? join.maxDepth ?? 0,
						pagination: false,
						overrideAccess: options.overrideAccess,
						user: options.user,
						context: options.context,
						skipJoins: true,
						showHiddenFields: options.showHiddenFields,
						locale: options.locale,
						fallbackLocale: options.fallbackLocale,
					});
					const all = !onField || canQueryScope
						? result.docs
						: result.docs.filter((relatedDoc) => joinReferenceMatches(
							getValueAtPath(relatedDoc, join.on),
							owner.slug,
							onField.relationTo ?? '',
							doc.id,
						));
					const docsShown = limit > 0 ? all.slice(0, limit) : all;
					const hasNextPage = limit > 0 && all.length > limit;
					let totalDocs: number | undefined;
					if (count && limit > 0 && canQueryScope) {
						const counted = await countOperation(flexicms, {
							collection: join.collection,
							where: combined,
							overrideAccess: options.overrideAccess,
							user: options.user,
							context: options.context,
						});
						totalDocs = counted.totalDocs;
					} else if (count && limit > 0) {
						totalDocs = all.length;
					}
					out[join.name] = {
						docs: docsShown,
						hasNextPage,
						...(totalDocs !== undefined ? { totalDocs } : {}),
					};
				} catch (error) {
					// fields/join R4: sin permiso `read` sobre la colección objetivo, el join se
					// excluye ([]) en lugar de romper la lectura del doc padre.
					if (!(error instanceof APIError) || error.status !== 403) throw error;
					out[join.name] = {
						docs: [],
						hasNextPage: false,
						...(count ? { totalDocs: 0 } : {}),
					};
				}
			}
			return out;
		}),
	);
}

/**
 * L15 — `find`: lista paginada `{ docs, totalDocs, limit, totalPages, page,
 * pagingCounter, hasPrevPage, hasNextPage, prevPage, nextPage }`. Con
 * `pagination: false` devuelve solo `{ docs }` (L9). Pipeline idéntico al GET
 * de `src/pages/api/[col].ts`.
 */
export async function findOperation(flexicms: FlexiCms, options: FindOptions): Promise<FindResponse> {
	const { config } = flexicms;
	const db = operationDb(config, options.req);
	const collection = resolveCollection(config, options.collection);
	if (options.draft === true && !draftsEnabled(collection, 'collection')) {
		throw new APIError(`Drafts is not enabled for '${collection.slug}'`, 400);
	}
	const localization = resolveLocaleContext(config, options);

	const context = createHookContext(options.context);
	const req = buildAccessRequest(collection, options.user ?? null, config, context, flexicms);
	const readResolution = await opAccess({
		flexicms,
		collection,
		operation: 'read',
		user: options.user,
		context,
		overrideAccess: options.overrideAccess,
	});
	const applyDraftReadAccess = options.draft === true && readResolution !== true;

	let where = options.where;
	if (readResolution !== true && !applyDraftReadAccess) where = mergeWhere(where, readResolution);
	if (collection.trash && options.trash !== true) {
		where = mergeWhere(where, { deletedAt: { exists: false } });
	}

	const searchRaw = options.search;
	const draftMode = options.draft === true;
	const draftSearchTerm = draftMode && searchRaw !== undefined && searchRaw.trim() !== ''
		? searchRaw.trim().slice(0, SEARCH_TERM_MAX)
		: null;
	// Con drafts, la búsqueda se resuelve en memoria sobre los snapshots de versión,
	// porque la fila base puede estar desactualizada. Sin drafts, se filtra en BD.
	if (searchRaw !== undefined && searchRaw.trim() !== '' && !draftMode) {
		const term = searchRaw.trim().slice(0, SEARCH_TERM_MAX);
		const searchWhere = buildSearchWhere(collection, term);
		where = where && Object.keys(where).length > 0 ? { and: [where, searchWhere] } : searchWhere;
	}

	const invalidSort = options.sort?.find((key) => !knownColumns(collection).includes(key.field));
	if (invalidSort) throw new APIError(`sort inválido: campo '${invalidSort.field}' no existe`, 400);
	let defaultSort: SortKey[] | undefined;
	if (collection.defaultSort) {
		const parsed = parseSortParam(collection.defaultSort.split(','));
		if (!('error' in parsed)) defaultSort = parsed.sort;
	}
	const effectiveSort = options.sort?.length
		? options.sort
		: defaultSort ?? (collection.orderable ? [{ field: '_order', direction: 'asc' }, { field: 'id', direction: 'asc' }] : [{ field: 'createdAt', direction: 'desc' }]);

	const resolvedWhere = await resolveNestedWhere(collection.slug, where, config);
	if ('error' in resolvedWhere) throw new APIError(resolvedWhere.error, 400);
	const geoResolved = await resolveGeoWhere(collection.slug, resolvedWhere.where, config, db);
	if ('error' in geoResolved) throw new APIError(geoResolved.error, 400);
	const resolved = geoResolved.where;

	let limit = options.limit ?? DEFAULT_LIMIT;
	let pagination = options.pagination ?? limit > 0;
	if (!pagination && options.limit === undefined) limit = 0;
	if (limit === 0) pagination = false;

	const page = options.page ?? 1;
	const offset = options.offset ?? (page - 1) * limit;
	const select = resolveSelectColumns(knownColumns(collection), options.select, collection.forceSelect ?? []);
	const depth = options.depth ?? config.defaultDepth ?? 2;

	const listOptions: ListOptions = {
		// near (geo-operators R4): sustituye el sort por defecto/explícito.
		...(geoResolved.near ? { near: geoResolved.near } : { sort: effectiveSort }),
		limit,
		offset,
		where: resolved,
		...(select ? { select } : {}),
		// mongodb-adapter R3.4: el locale activo viaja al adapter para la
		// collation (comparación de strings por idioma en sorts). Solo con
		// `localization` en la config; sin ella no hay locale que threadear.
		...(localization ? { locale: localization.activeLocale } : {}),
	};

	/**
	 * Con drafts, un `where` sobre campos editables (p. ej. el slug) debe
	 * evaluarse sobre el snapshot de versión, no sobre la fila base: la fila
	 * conserva los valores publicados y un slug cambiado en borrador no
	 * coincide nunca en BD. Igual criterio que la búsqueda `search` en drafts.
	 * Se desactiva con `near` (el orden espacial lo decide el adaptador).
	 */
	const draftWhereInMemory =
		draftMode && !geoResolved.near && Object.keys(resolved).length > 0;
	const draftAllRowsOptions: ListOptions = { ...listOptions, limit: 0, offset: 0 };
	delete draftAllRowsOptions.select;
	delete draftAllRowsOptions.where;

	const ctx = createCollectionOpCtx(config, collection, options.user ?? null, context, flexicms, operationTransactionID(options.req));
	await runCollectionEffect(
		collection.hooks?.beforeOperation,
		collectionHookArgs(ctx, { operation: 'read', args: { options, depth } }),
	);

	const prepareReadRows = async (rows: Record<string, unknown>[]) => {
		if (options.draft === true) {
			rows = await Promise.all(rows.map(async (row) => {
				const snapshot = await latestVersionSnapshot(db, collection, 'collection', row.id as string | number);
				if (!snapshot) return row;
				// El estado de papelera no es versionable: el snapshot puede ser anterior
				// al trash/restore. Sin esto, `where: deletedAt exists:false` se evalúa
				// sobre un snapshot obsoleto y el listado muestra documentos trasheados
				// que luego no se pueden abrir (S15).
				return Object.prototype.hasOwnProperty.call(row, 'deletedAt')
					? { ...snapshot, deletedAt: row.deletedAt }
					: snapshot;
			}));
		}
		// localization/spec R7: los raw de BD (o el snapshot de versión) traen
		// objetos por locale; se resuelven antes de access/search/proyección.
		if (localization) rows = rows.map((row) => resolveLocalizedDoc(collection, row, localization, config));
		if (applyDraftReadAccess) rows = rows.filter((row) => matchesAccessWhere(row, readResolution as Where));
		return rows;
	};

	const readDocs = async (rows: Record<string, unknown>[]): Promise<Document[]> => {
		// select R8: las columnas planas ya vienen recortadas por la BD; las
		// sub-claves de group/array/blocks (columna JSONB) se proyectan aquí,
		// antes de `beforeRead` —igual que la proyección SQL— para que hooks y
		// access vean el mismo doc que se va a devolver.
		let docs = projectNestedDocs(rows, options.select, collection.fields, collection.forceSelect ?? []);
		docs = await runCollectionReadTransform(ctx, collection.hooks?.beforeRead, docs, {
			query: options,
		});
		const sourceDocs = docs;
		docs = await populate(collection, docs, depth, {
			populate: options.populate,
			select,
			canRead: populateReadAccess(flexicms, options.user, context, options.overrideAccess),
			localization,
		}, db, config);
		docs = restoreOrderFields(docs, sourceDocs, collection, config, options.showHiddenFields);
		if (!options.skipJoins) {
			docs = await resolveJoins(flexicms, collection, docs, {
				user: options.user,
				context: options.context,
				overrideAccess: options.overrideAccess,
				select: options.select,
				showHiddenFields: options.showHiddenFields,
				joins: options.joins,
				skipJoins: options.skipJoins,
				depth: options.depth,
				locale: options.locale,
				fallbackLocale: options.fallbackLocale,
			});
		}
		if (options.overrideAccess === false) {
			docs = await stripFieldAccess({ owner: collection, req, docs });
		}
		docs = await runCollectionReadTransform(ctx, collection.hooks?.afterRead, docs, {
			query: options,
		});
		await runCollectionFieldReadPhase(collection, req, ctx, docs, true);
		const urlCache = new Map<string, string>();
		return Promise.all(
			docs.map((doc) => addUploadURL(collection, doc, config, { includeStorageKeys: options.showHiddenFields === true, urlCache })),
		);
	};

	if (!pagination) {
		const rows = await db.list(
			collection.slug,
			draftWhereInMemory ? draftAllRowsOptions : listOptions,
		);
		let visibleRows = await prepareReadRows(rows);
		if (draftWhereInMemory) visibleRows = visibleRows.filter((r) => matchesAccessWhere(r, resolved));
		if (draftSearchTerm) visibleRows = visibleRows.filter((r) => matchesSearch(collection, r, draftSearchTerm));
		const docs = await readDocs(visibleRows);
		await runCollectionEffect(
			collection.hooks?.afterOperation,
			collectionHookArgs(ctx, { operation: 'read', result: docs }),
		);
		return { docs: await finalDocs(docs, collection, options.showHiddenFields, config) };
	}

	let totalDocs: number;
	let rows: Record<string, unknown>[];
	if (draftWhereInMemory || applyDraftReadAccess) {
		// Un único escaneo: se preparan los snapshots y se aplican tanto el
		// where del usuario como el filtro de access y el search de drafts.
		const allRows = await db.list(collection.slug, draftAllRowsOptions);
		let visibleRows = await prepareReadRows(allRows);
		if (draftWhereInMemory) visibleRows = visibleRows.filter((r) => matchesAccessWhere(r, resolved));
		if (draftSearchTerm) visibleRows = visibleRows.filter((r) => matchesSearch(collection, r, draftSearchTerm));
		totalDocs = visibleRows.length;
		rows = visibleRows.slice(offset, offset + limit);
	} else if (draftSearchTerm) {
		const allRowsOptions: ListOptions = { ...listOptions, limit: 0, offset: 0 };
		delete allRowsOptions.select;
		const allRows = await db.list(collection.slug, allRowsOptions);
		let visibleRows = await prepareReadRows(allRows);
		visibleRows = visibleRows.filter((r) => matchesSearch(collection, r, draftSearchTerm));
		totalDocs = visibleRows.length;
		rows = visibleRows.slice(offset, offset + limit);
	} else {
		totalDocs = await db.count(collection.slug, resolved);
		rows = await db.list(collection.slug, listOptions);
		rows = await prepareReadRows(rows);
	}
	const docs = await readDocs(rows);
	const body = { ...paginationMeta(totalDocs, page, limit), docs };
	await runCollectionEffect(
		collection.hooks?.afterOperation,
		collectionHookArgs(ctx, { operation: 'read', result: docs }),
	);
		return { ...body, docs: await finalDocs(docs, collection, options.showHiddenFields, config) };
}

/**
 * L16 — `findByID`: doc por id o `notFoundError`. Con `disableErrors`, la capa
 * de instancia traduce a `null` (L10). Pipeline idéntico al GET de
 * `src/pages/api/[col]/[id].ts`.
 */
export async function findByIDOperation(flexicms: FlexiCms, options: FindByIDOptions): Promise<Document | null> {
	const { config } = flexicms;
	const db = operationDb(config, options.req);
	const collection = resolveCollection(config, options.collection);
	if (options.draft === true && !draftsEnabled(collection, 'collection')) {
		throw new APIError(`Drafts is not enabled for '${collection.slug}'`, 400);
	}
	const localization = resolveLocaleContext(config, options);
	const id = options.id;

	const context = createHookContext(options.context);
	const req = buildAccessRequest(collection, options.user ?? null, config, context, flexicms);
	const readResolution = await opAccess({
		flexicms,
		collection,
		operation: 'read',
		user: options.user,
		context,
		overrideAccess: options.overrideAccess,
		id,
	});
	const applyDraftReadAccess = options.draft === true && readResolution !== true;

	const depth = options.depth ?? config.defaultDepth ?? 2;
	const select = resolveSelectColumns(knownColumns(collection), options.select, collection.forceSelect ?? []);
	let doc = await db.get(collection.slug, id, select && !applyDraftReadAccess ? { select } : undefined);
	if (!doc) throw notFoundError();
	// Un documento en papelera no se devuelve por la API sin `trash: true` (S15).
	if (collection.trash && options.trash !== true && isTrashed(doc)) throw notFoundError();

	if (readResolution !== true && !applyDraftReadAccess) {
		const constrained = await resolveNestedWhere(
			collection.slug,
			mergeWhere({ id: { equals: id } }, readResolution),
			config,
		);
		if ('error' in constrained) throw new APIError(constrained.error, 400);
		const matches = await db.list(collection.slug, { where: constrained.where, limit: 1 });
		if (!matches[0]) throw notFoundError();
	}
	if (options.draft === true) {
		const baseDeletedAt = doc.deletedAt;
		const hasDeletedAt = Object.prototype.hasOwnProperty.call(doc, 'deletedAt');
		doc = await latestVersionSnapshot(db, collection, 'collection', id) ?? doc;
		// Igual que en `find`: `deletedAt` es estado de ciclo de vida, no contenido
		// versionable; el snapshot puede ser anterior al trash/restore.
		if (hasDeletedAt) doc = { ...doc, deletedAt: baseDeletedAt };
	}
	if (localization) doc = resolveLocalizedDoc(collection, doc, localization, config);
	if (applyDraftReadAccess && !matchesAccessWhere(doc, readResolution as Where)) throw notFoundError();

	const ctx = createCollectionOpCtx(config, collection, options.user ?? null, context, flexicms, operationTransactionID(options.req));
	await runCollectionEffect(
		collection.hooks?.beforeOperation,
		collectionHookArgs(ctx, { operation: 'read', args: { id, depth } }),
	);
	let docs = projectNestedDocs(
		[doc],
		options.select,
		collection.fields,
		collection.forceSelect ?? [],
	);
	docs = await runCollectionReadTransform(ctx, collection.hooks?.beforeRead, docs, {
		query: { id, depth },
	});
	const sourceDocs = docs;
	docs = await populate(collection, docs, depth, {
		populate: options.populate,
		select,
		canRead: populateReadAccess(flexicms, options.user, context, options.overrideAccess),
		localization,
	}, db, config);
	docs = restoreOrderFields(docs, sourceDocs, collection, config, options.showHiddenFields);
	docs = await resolveJoins(flexicms, collection, docs, {
		user: options.user,
		context: options.context,
		overrideAccess: options.overrideAccess,
		select: options.select,
		showHiddenFields: options.showHiddenFields,
		joins: options.joins,
		locale: options.locale,
		fallbackLocale: options.fallbackLocale,
	});
	if (options.overrideAccess === false) {
		docs = await stripFieldAccess({ owner: collection, req, docs });
	}
	docs = await runCollectionReadTransform(ctx, collection.hooks?.afterRead, docs, {
		query: { id, depth },
	});
	await runCollectionFieldReadPhase(collection, req, ctx, docs, false);
	{
		const urlCache = new Map<string, string>();
		docs = await Promise.all(
			docs.map((item) => addUploadURL(collection, item, config, { includeStorageKeys: options.showHiddenFields === true, urlCache })),
		);
	}
	await runCollectionEffect(
		collection.hooks?.afterOperation,
		collectionHookArgs(ctx, { operation: 'read', result: docs[0] }),
	);

	const [out] = await finalDocs(docs, collection, options.showHiddenFields, config);
	return out ?? null;
}

/**
 * L17 — `count`: `{ totalDocs }` sobre `where` (idéntico al GET de
 * `src/pages/api/[col]/count.ts`).
 */
export async function countOperation(flexicms: FlexiCms, options: CountOptions): Promise<CountResult> {
	const { config } = flexicms;
	const db = operationDb(config, options.req);
	const collection = resolveCollection(config, options.collection);
	// R7.4: se valida el locale (error sin `localization`); el conteo no depende de él.
	resolveLocaleContext(config, options);

	const context = createHookContext(options.context);
	const readResolution = await opAccess({
		flexicms,
		collection,
		operation: 'read',
		user: options.user,
		context,
		overrideAccess: options.overrideAccess,
	});

	const where = readResolution === true ? options.where : mergeWhere(options.where, readResolution);
	// Misma visibilidad por defecto que `find`: los documentos en papelera no
	// cuentan salvo `trash: true` explícito (spec trash R2).
	const trashScopedWhere = collection.trash && options.trash !== true
		? mergeWhere(where, { deletedAt: { exists: false } })
		: where;
	const resolvedWhere = await resolveNestedWhere(collection.slug, trashScopedWhere, config);
	if ('error' in resolvedWhere) throw new APIError(resolvedWhere.error, 400);
	const geoResolved = await resolveGeoWhere(collection.slug, resolvedWhere.where, config, db);
	if ('error' in geoResolved) throw new APIError(geoResolved.error, 400);
	const totalDocs = await db.count(collection.slug, geoResolved.where);
	return { totalDocs };
}

/**
 * L18 — `findDistinct`: valores distintos de un campo entre los docs que
 * cumplen `where`. Aplica el mismo access control de lectura que `find`
 * (colección + campo), por lo que solo devuelve valores que el usuario puede
 * ver. Devuelve `{ values, field, totalDocs, perPage }` (docs/local-api
 * `local-api/overview.md`, FindDistinct).
 */
export async function findDistinctOperation(
	flexicms: FlexiCms,
	options: FindDistinctOptions,
): Promise<FindDistinctResult> {
	const { config } = flexicms;
	const db = operationDb(config, options.req);
	const collection = resolveCollection(config, options.collection);
	const field = options.field;
	if (!field) throw new APIError('Missing parameters: `field` es obligatorio', 400);
	if (!knownColumns(collection).includes(field)) {
		throw new APIError(`findDistinct inválido: el campo '${field}' no existe`, 400);
	}

	const context = createHookContext(options.context);
	const req = buildAccessRequest(collection, options.user ?? null, config, context, flexicms);
	const readResolution = await opAccess({
		flexicms,
		collection,
		operation: 'read',
		user: options.user,
		context,
		overrideAccess: options.overrideAccess,
	});

	// Field access: si el campo no es legible, no se puede inferir nada de sus
	// valores (`deniedFieldPaths` ya resuelve layouts y `group`/`array`/`blocks`).
	let where = readResolution === true ? options.where : mergeWhere(options.where, readResolution);
	if (options.overrideAccess === false) {
		const denied = await deniedFieldPaths({ owner: collection, operation: 'read', req });
		if (denied.has(field)) throw forbiddenError();
	}

	// Misma visibilidad por defecto que `find`: excluir papelera salvo `trash: true`.
	const trashScopedWhere = collection.trash && options.trash !== true
		? mergeWhere(where, { deletedAt: { exists: false } })
		: where;
	const resolvedWhere = await resolveNestedWhere(collection.slug, trashScopedWhere, config);
	if ('error' in resolvedWhere) throw new APIError(resolvedWhere.error, 400);
	const geoResolved = await resolveGeoWhere(collection.slug, resolvedWhere.where, config, db);
	if ('error' in geoResolved) throw new APIError(geoResolved.error, 400);

	const sort: SortKey[] | undefined =
		typeof options.sort === 'string'
			? [{ field: options.sort, direction: 'asc' }]
			: options.sort;
	if (sort?.length && !knownColumns(collection).includes(sort[0].field)) {
		throw new APIError(`sort inválido: campo '${sort[0].field}' no existe`, 400);
	}

	const limit = options.limit ?? DEFAULT_LIMIT;
	const page = options.page ?? 1;
	const offset = options.offset ?? (page - 1) * limit;

	// adapter-interface R1.2: degradación explícita — `findDistinct` exige la
	// capacidad `distinct` (resuelta una sola vez por instancia).
	if (!adapterCapabilities(config.db).distinct) {
		throw new APIError(
			`El adaptador '${config.db.constructor.name}' no soporta 'distinct': la operación findDistinct requiere DatabaseAdapter.distinct`,
			500,
		);
	}
	const { values, total } = await db.distinct!(collection.slug, field, {
		where: geoResolved.where,
		...(sort?.length ? { sort } : {}),
		limit,
		offset,
	});

	// localization/spec R7.1: sobre un campo `localized` el valor crudo es un
	// objeto por locale; se resuelve al locale activo y se deduplica en memoria
	// (limitación documentada: `totalDocs` puede sobrecontar tras el colapso).
	const localization = resolveLocaleContext(config, options);
	if (localization && !localization.returnAllLocales &&
		flattenContainerFields(collection.fields).some((f) => f.name === field && (f as CollectionField & { localized?: boolean }).localized === true)) {
		const seen = new Set<unknown>();
		const resolved = values
			.map((value) => resolveLocalizedDoc(collection, { [field]: value }, localization, config)[field])
			.filter((value): value is unknown => {
				if (value === undefined) return false;
				if (seen.has(value)) return false;
				seen.add(value);
				return true;
			});
		return { ...paginationMeta(resolved.length, page, limit), values: resolved, field, perPage: limit };
	}

	return { ...paginationMeta(total, page, limit), values, field, perPage: limit };
}

/**
 * L14 — `create`: inserts y devuelve el doc resultante. Pipeline idéntico al
 * POST de `src/pages/api/[col].ts` (defaults, slug, validación, casting, auth
 * fields, hooks, access si `overrideAccess: false`).
 */
export async function createOperation(flexicms: FlexiCms, options: CreateOptions): Promise<Document> {
	const { config } = flexicms;
	const db = operationDb(config, options.req);
	const collection = resolveCollection(config, options.collection);
	const draftMode = resolveDraftWriteMode(collection, 'collection', { draft: options.draft });
	if (isUploadCollection(collection) && options.data.filename !== undefined) {
		throw new APIError('filename is derived from the uploaded file and cannot be set during create.', 400);
	}
	const override = options.overrideAccess ?? true;
	const hasVerify = Boolean(collection.auth && normalizeAuth(collection.auth).verify);

	const context = createHookContext(options.context);
	const accessReq = buildAccessRequest(collection, options.user ?? null, config, context, flexicms);
	const ctx = createCollectionOpCtx(config, collection, options.user ?? null, context, flexicms, operationTransactionID(options.req));
	const localization = resolveLocaleContext(config, options);

	// L14 `duplicateFromID`: parte del documento origen, ejecuta `beforeDuplicate`
	// por campo y aplica el sufijo ` (Duplicated)` a los campos únicos (con
	// reintento ` (Duplicated N)`), aplicando `data` encima al final.
	// El base se resuelve al locale activo (hooks/casting ven valores planos);
	// `rawBase` conserva los mapas por locale para el merge de persistencia.
	let baseData: Record<string, unknown>;
	let rawBase: Record<string, unknown> | undefined;
	if (options.duplicateFromID === undefined) {
		baseData = options.data;
	} else {
		if (collection.disableDuplicate) {
			throw new APIError('Duplicating is disabled for this collection.', 403);
		}
		const source = await db.get(collection.slug, options.duplicateFromID);
		if (!source) throw notFoundError();
		rawBase = { ...source };
		for (const key of DUPLICATE_RESET_FIELDS) delete rawBase[key];
		for (const definition of getOrderRankDefinitions(config, collection.slug)) delete rawBase[definition.field];
		const base: Record<string, unknown> = resolveLocalizedDoc(collection, rawBase, localization, config);

		await runFieldHooks('beforeDuplicate', {
			fields: collection.fields,
			data: base,
			config,
			context: ctx.context,
			operation: 'duplicate',
			collection,
			user: options.user ?? null,
			overrideAccess: override,
			flexicms,
		});

		const suffixFields = duplicateSuffixFields(collection);
		const suffixNames = suffixFields.map((f) => f.name);
		let candidate: Record<string, unknown> = { ...base };
		let found = false;
		for (let attempt = 1; attempt <= DUPLICATE_MAX_ATTEMPTS; attempt++) {
			const c: Record<string, unknown> = { ...base };
			let modified = false;
			for (const { name, isSlug, ownHook } of suffixFields) {
				if (ownHook) continue;
				const value = c[name];
				if (typeof value === 'string' && value.trim().length > 0) {
					c[name] = isSlug
						? defaultSlugify(`${value}${duplicateSuffix(attempt)}`)
						: `${value}${duplicateSuffix(attempt)}`;
					modified = true;
				}
			}
			if (!modified || !(await collides(db, collection.slug, suffixNames, c))) {
				candidate = c;
				found = true;
				break;
			}
		}
		if (!found) {
			throw new APIError(
				'No se pudo duplicar el documento: los valores generados colisionan con documentos existentes',
				409,
			);
		}
		baseData = { ...candidate, ...options.data };
	}
	const inputData = isUploadCollection(collection) ? stripManagedUploadInput(baseData) : baseData;
	const writeBody = override
		? inputData
		: await filterFieldsByAccess({
				owner: collection,
				operation: 'create',
				req: accessReq,
				body: inputData,
			});
	if (!override) {
		const createResolution = await resolveAccess({
			owner: collection,
			operation: 'create',
			req: accessReq,
			data: writeBody,
		});
		if (createResolution !== true) throw forbiddenError();
	}
	try {
		validateOrderKeys(writeBody, config, collection.slug);
	} catch (error) {
		throw new APIError(error instanceof Error ? error.message : String(error), 400);
	}
	if (isUploadCollection(collection) && typeof inputData.prefix === 'string') {
		try {
			inputData.prefix = normalizeUploadPrefix(inputData.prefix);
		} catch (error) {
			throw new APIError(error instanceof Error ? error.message : String(error), 400);
		}
	}

	let uploadFile: NormalizedUploadFile | undefined;
	try {
		uploadFile = await normalizeOperationUpload({ collection, config, file: options.file, filePath: options.filePath });
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		throw new APIError(message, error instanceof UploadValidationError && message.includes('maximum allowed size') ? 413 : 400);
	}
	const uploadConfig = collection.upload === true ? {} : collection.upload;
	const uploadEdits = normalizeUploadEdits(options.uploadEdits);
	if (uploadEdits?.crop) {
		if (!isUploadCollection(collection)) {
			throw new APIError('uploadEdits is only supported on upload collections.', 400);
		}
		if (uploadConfig?.crop === false) {
			throw new APIError('Image cropping is disabled for this collection.', 400);
		}
		if (!uploadFile) {
			throw new APIError('Crop requires an uploaded image file.', 400);
		}
		uploadFile = await cropUploadImage(uploadFile, uploadEdits.crop) as NormalizedUploadFile;
	}
	if (isUploadCollection(collection) && !uploadFile && uploadConfig?.filesRequiredOnCreate !== false) {
		throw new APIError('A file is required to create a document in this upload collection.', 400);
	}
	if (uploadFile) {
		ctx.req.uploadFile = uploadFile;
		ctx.req.file = uploadFile;
	}

	// default-fields R1.1 (parity Payload): con ID custom el valor de `data.id`
	// se respeta siempre y no se genera UUID; el campo debe ser required o
	// generarse en un hook `beforeChange` (validado en `validateConfig`).
	// Sin override, `allowIDOnCreate` del adapter sigue rigiendo el ID explícito.
	const customIDField = findCustomIDField(collection);
	const explicitID = customIDField || config.db.allowIDOnCreate === true
		? options.data.id
		: undefined;
	if (explicitID !== undefined && explicitID !== null) {
		if (customIDField) {
			const result = validateCustomIDValue(customIDField, explicitID);
			if (result !== true) throw new APIError(`create: ${result}`, 400);
		} else {
			const valid = (typeof explicitID === 'string' && explicitID.trim() !== '') ||
				(typeof explicitID === 'number' && Number.isFinite(explicitID));
			if (!valid) {
				throw new APIError('create: el `id` explícito debe ser un string no vacío o un número finito', 400);
			}
		}
	}
	const id = explicitID ?? (customIDField ? undefined : randomUUID());
	await runCollectionEffect(
		collection.hooks?.beforeOperation,
		collectionHookArgs(ctx, { operation: 'create', args: { body: options.data } }),
	);

	const dataForValidation = draftMode.isDraft && writeBody._status !== 'published'
		? { ...writeBody, _status: 'draft' }
		: writeBody;
	const validateArgs = collectionHookArgs(ctx, { operation: 'create', data: dataForValidation });
	await runCollectionTransform(collection.hooks?.beforeValidate, validateArgs, 'data');
	let record: Record<string, unknown> = { id, ...buildRecord(collection, validateArgs.data, localization?.codes) };
	if (uploadFile) Object.assign(record, uploadMetadata(uploadFile));
	applyFieldDefaults(collection.fields, record, { user: options.user ?? null, req: options.req });
	normalizeArrayFieldValues(collection.fields, record, config, true);
	ensureRowIds(collection.fields, record, config);
	applySlugAutogenerate(collection, record, { flagInBody: new Set(Object.keys(writeBody)) });

	await runFieldHooks('beforeValidate', {
		fields: collection.fields,
		data: record,
		config,
		context: ctx.context,
		operation: 'create',
		collection,
		user: options.user ?? null,
		overrideAccess: override,
		flexicms,
	});

	const changeArgs = collectionHookArgs(ctx, { operation: 'create', data: record });
	await runCollectionTransform(collection.hooks?.beforeChange, changeArgs, 'data');
	record = changeArgs.data;

	await runFieldHooks('beforeChange', {
		fields: collection.fields,
		data: record,
		config,
		context: ctx.context,
		operation: 'create',
		collection,
		previousSiblingDoc: undefined,
		user: options.user ?? null,
		overrideAccess: override,
		flexicms,
	});
	normalizeArrayFieldValues(collection.fields, record, config, true);
	ensureRowIds(collection.fields, record, config);
	try {
		record = await assignOrderKeys({
			db,
			config,
			collection,
			data: record,
			explicitFields: options.duplicateFromID === undefined ? new Set(Object.keys(options.data)) : new Set(),
			resetFields: options.duplicateFromID !== undefined,
			prepend: options.duplicateFromID !== undefined && duplicatePrepend(collection),
		});
	} catch (error) {
		throw new APIError(error instanceof Error ? error.message : String(error), 400);
	}

	if (isUploadCollection(collection)) {
		if (typeof record.prefix === 'string') {
			try {
				record.prefix = normalizeUploadPrefix(record.prefix);
			} catch (error) {
				throw new APIError(error instanceof Error ? error.message : String(error), 400);
			}
		}
		for (const name of UPLOAD_MANAGED_FIELDS) delete record[name];
		if (uploadFile) Object.assign(record, uploadMetadata(uploadFile));
	}
	// localization: escrituras de mapa completo (`locale: 'all'`, restore) se
	// validan al locale activo, como cualquier escritura por locale.
	const validationRecord = localization
		? resolveLocalizedDoc(collection, record, validationLocaleView(localization), config)
		: record;
	// Drafts con `drafts.validate: false` o autosave: las validaciones de campos
	// se aplican en guardados explícitos/publicación; el autosave nunca rechaza
	// contenido en edición.
	const skipDraftValidation =
		draftMode.isDraft && record._status !== 'published' && (!draftMode.validate || draftMode.autosave);
	const validationErrors = skipDraftValidation
		? []
		: validateFieldsData(collection.fields, validationRecord, {
				data: validationRecord,
				operation: 'create',
				req: options.req,
			});
	if (validationErrors.length > 0) throw new ValidationError(validationErrors);

	const data = await prepareAuthWriteData(collection, record, {
		create: true,
		emailVerificationEnabled: hasVerify,
		config,
	});
	if (hasAuth(collection) && (data.username === undefined || data.username === null || data.username === '')) {
		data.username = await generateUsername(db, collection.slug, data.email);
	}
	const validationData = localization
		? resolveLocalizedDoc(collection, data, validationLocaleView(localization), config)
		: data;

	const relationshipErrors = await validateRelationshipFilters({
		collection,
		data: validationData,
		fullData: validationData,
		operation: 'create',
		db,
		req: options.req,
	});
	if (relationshipErrors.length > 0) throw new ValidationError(relationshipErrors);
	const uploadErrors = await validateUploadReferences({
		collection,
		data: validationData,
		fullData: validationData,
		operation: 'create',
		user: options.user,
		context,
		flexicms,
		overrideAccess: override,
		req: options.req,
	});
	if (uploadErrors.length > 0) throw new ValidationError(uploadErrors);
	const invalid = await findInvalidRelations(collection, validationData, db);
	if (invalid.length > 0) throw new APIError(invalidRelationsMessage(invalid), 400);

	// App-layer unique validation (defensa en profundidad sobre el índice de BD).
	// Los campos `localized` se excluyen: la columna guarda un objeto por locale,
	// no un escalar comparable (la unicidad efectiva queda en el índice de BD).
	for (const field of flattenContainerFields(collection.fields)) {
		if (!effectiveUnique(field)) continue;
		if ((field as CollectionField & { localized?: boolean }).localized === true) continue;
		const value = (record as Record<string, unknown>)[field.name];
		if (value === undefined || value === null || value === '') continue;
		const existing = await db.list(collection.slug, { where: { [field.name]: { equals: value as any } }, limit: 1 });
		if (existing.length > 0) {
			throw new APIError(`A document with this ${field.name} already exists.`, 409);
		}
	}

	let storedUpload: StoredUpload | undefined;
	if (uploadFile) {
		storedUpload = await storeUpload({ collection, id: (record.id ?? id) as string | number, file: uploadFile, data: record });
		Object.assign(record, storedUpload, uploadMetadata(uploadFile));
		Object.assign(data, storedUpload, uploadMetadata(uploadFile));
	}
	// localization/spec R7.5: los campos `localized` se envuelven bajo el locale
	// activo; con duplicateFromID se preservan los demás locales del origen.
	const persistData = mergeLocalizedWrite(collection, rawBase, data, localization, config);
	let persisted: Record<string, unknown>;
	let doc: Document;
	try {
		// transactions R2.2: la ventana cubre el persist y los hooks
		// `afterChange` — los writes anidados desde hooks comparten la
		// transacción (rollback conjunto) y `ctx.req` lleva `transactionID`.
		const windowed = await runWriteTransaction(
			config,
			{ reqs: [options.req, ctx.req], disableTransaction: options.disableTransaction },
			async (tx) => {
				// El doc de `afterChange` y de la respuesta se devuelve localizado al
				// locale activo (parity Payload); `persisted` crudo queda para el email.
				const created = await tx.create(collection.slug, persistData);
				await saveVersionSnapshot({
					db: tx,
					config,
					owner: collection,
					scope: 'collection',
					parent: created.id as string | number,
					snapshot: created,
					user: options.user,
				});
				const persistedView = resolveLocalizedDoc(collection, created, localization, config);
				const changeOut = collectionHookArgs(ctx, { operation: 'create', data: record, doc: persistedView });
				await runCollectionTransform(collection.hooks?.afterChange, changeOut, 'doc');
				await runFieldHooks('afterChange', {
					fields: collection.fields,
					data: changeOut.doc as Record<string, unknown>,
					config,
					context: ctx.context,
					operation: 'create',
					collection,
					user: options.user ?? null,
					overrideAccess: override,
					flexicms,
				});
				return { persisted: created, doc: changeOut.doc as Document };
			},
		);
		persisted = windowed.persisted;
		doc = windowed.doc;
	} catch (error) {
		if (storedUpload) {
			try {
				await removeUpload({ collection, ...storedUpload });
			} catch (cleanupError) {
				console.error('Failed to clean up upload after document create failed.', { collection: collection.slug, id, key: storedUpload.storageKey, error: cleanupError });
			}
		}
		throw error;
	}
	if (options.depth !== undefined && options.depth > 0) {
		const [populated] = await populate(collection, [doc], options.depth, {
			canRead: populateReadAccess(flexicms, options.user, context, override),
			localization,
		}, db, config);
		doc = populated ?? doc;
	}

	if (hasVerify && persisted) {
		const [visibleWithToken] = stripHiddenFields([doc], collection);
		const token = visibleWithToken._verificationToken ?? persisted._verificationToken;
		if (token && options.disableVerificationEmail !== true) {
			await sendVerificationEmail({
				config,
				collection,
				req: options.req,
				user: persisted,
				token: String(token),
			});
		}
	}

	const [visible] = await finalDocs([doc], collection, options.showHiddenFields, config);
	let responseDoc = visible;
	if (!override) {
		[responseDoc] = await stripFieldAccess({ owner: collection, req: accessReq, docs: [visible] });
	}
	await runCollectionEffect(
		collection.hooks?.afterOperation,
		collectionHookArgs(ctx, { operation: 'create', result: responseDoc }),
	);
	return responseDoc;
}

/**
 * `restore` — saca un documento de la papelera limpiando `deletedAt`. Corre el
 * pipeline de update (hooks `beforeChange`/`afterChange`, validación, versión)
 * pero se rige por el access `delete`, igual que trashear (S16/S17).
 */
export async function restoreOperation(flexicms: FlexiCms, options: RestoreOptions): Promise<Document> {
	const { config } = flexicms;
	const db = operationDb(config, options.req);
	const collection = resolveCollection(config, options.collection);
	if (collection.trash !== true) {
		throw new APIError(`Trash is not enabled for '${collection.slug}'`, 400);
	}
	const id = options.id;
	const existing = await db.get(collection.slug, id);
	if (!existing) throw notFoundError();
	if (!isTrashed(existing)) throw new APIError('Document is not in trash', 400);

	const override = options.overrideAccess ?? true;
	const context = createHookContext(options.context);
	const accessReq = buildAccessRequest(collection, options.user ?? null, config, context, flexicms);
	if (!override) {
		// `data.deletedAt` presente, igual que al trashear: el access del ejemplo
		// de la doc ("allow trash, deny permanent") habilita el restore.
		const resolution = await resolveAccess({
			owner: collection,
			operation: 'delete',
			req: accessReq,
			id,
			doc: existing,
			data: { deletedAt: existing.deletedAt },
		});
		if (resolution === false) throw forbiddenError();
		if (resolution !== true) {
			const constrained = await resolveNestedWhere(
				collection.slug,
				mergeWhere({ id: { equals: id } }, resolution),
				config,
			);
			if ('error' in constrained) throw new APIError(constrained.error, 400);
			const matches = await db.list(collection.slug, { where: constrained.where, limit: 1 });
			if (!matches[0]) throw notFoundError();
		}
	}

	// Sin `restoreAsPublished` el documento vuelve con el `_status` que tenía
	// guardado: restaurar no debe despublicar nada por su cuenta.
	const data: Record<string, unknown> = options.restoreAsPublished === true
		? { _status: 'published' }
		: {};
	const restoreOptions = { ...options, data, trash: true } as UpdateOptions;
	if (options.restoreAsPublished === true) {
		const collection = resolveCollection(getFlexicmsConfig(), options.collection);
		const config = getFlexicmsConfig();
		if (isStatusLocalized(collection, 'collection', config)) {
			restoreOptions.publishAllLocales = true;
		}
	}
	return updateByIdOperation(flexicms, restoreOptions, false, undefined, true);
}

/**
 * L19–L20 — `update`: por `id` devuelve el doc actualizado; por `where`
 * devuelve `{ docs, errors }` con un error por fila que incluye el `id` (L20).
 * Pipeline idéntico a PATCH de `[col]/[id].ts` y `[col].ts`.
 */
export async function updateOperation(flexicms: FlexiCms, options: UpdateOptions): Promise<UpdateResult> {
	if (options.autosaveRevision !== undefined &&
		(!Number.isSafeInteger(options.autosaveRevision) || options.autosaveRevision < 0 || options.autosave !== true)) {
		throw new APIError('autosaveRevision requiere autosave=true y debe ser un entero >= 0', 400);
	}
	if (options.where !== undefined && (options.file !== undefined || options.filePath !== undefined || options.uploadEdits?.crop !== undefined)) {
		throw new APIError('File replacement is not supported for update operations by where.', 400);
	}
	if (options.id !== undefined) {
		return updateByIdOperation(flexicms, options);
	}
	if (options.where !== undefined) {
		return updateManyOperation(flexicms, options);
	}
	throw new APIError('update requiere `id` o `where`', 400);
}

export async function removeUploadFileOperation(
	flexicms: FlexiCms,
	options: RemoveUploadFileOptions,
): Promise<Document> {
	return updateByIdOperation(flexicms, { ...options, data: {} }, true);
}

/** Campos que `duplicate` regenera y nunca copia (parity Payload). */
const DUPLICATE_RESET_FIELDS = ['id', 'createdAt', 'updatedAt'] as const;

function duplicatePrepend(collection: Collection): boolean {
	if (collection.orderable) return true;
	const ds = collection.defaultSort;
	if (!ds) return true;
	const parsed = ds.trim();
	if (parsed.startsWith('-')) return true;
	return /desc/i.test(parsed);
}

/** Intentos de sufijo antes de agotar el duplicado: ` (Duplicated)` … ` (Duplicated 10)`. */
const DUPLICATE_MAX_ATTEMPTS = 10;

const duplicateSuffix = (attempt: number): string =>
	attempt === 1 ? ' (Duplicated)' : ` (Duplicated ${attempt})`;

interface DuplicateSuffixField {
	name: string;
	isSlug: boolean;
	/** `true` si el campo trae su propio hook `beforeDuplicate`: entonces no se suffixes. */
	ownHook: boolean;
}

/**
 * Campos que reciben el sufijo de duplicado: únicamente los campos con
 * unicidad efectiva (`unique: true`, respetando `disableUnique` en slugs).
 *
 * `admin.useAsTitle` solo se sufija cuando el campo que lo implementa ya es
 * único; no se añade como excepción, porque sufijar un título no único no
 * evita ninguna colisión (y rompe el nombre original, como el usuario reportó).
 */
function duplicateSuffixFields(collection: Collection): DuplicateSuffixField[] {
	const flat = flattenContainerFields(collection.fields);
	const ownHookFor = (name: string): boolean =>
		flat.some((field) => field.name === name && Boolean(field.hooks?.beforeDuplicate));
	const seen = new Set<string>();
	const fields: DuplicateSuffixField[] = [];
	for (const field of flat) {
		if (!effectiveUnique(field)) continue;
		fields.push({ name: field.name, isSlug: field.type === 'slug', ownHook: ownHookFor(field.name) });
		seen.add(field.name);
	}
	return fields;
}

/** `true` si alguno de los valores candidatos ya existe en la colección. */
async function collides(
	db: DatabaseAdapter,
	slug: string,
	fieldNames: string[],
	candidate: Record<string, unknown>,
): Promise<boolean> {
	for (const field of fieldNames) {
		const value = candidate[field];
		if (typeof value !== 'string' || value.trim().length === 0) continue;
		const count = await db.count(slug, { [field]: { equals: value } });
		if (count > 0) return true;
	}
	return false;
}

/**
 * Base de `create` cuando llega `duplicateFromID` (L14): el documento origen sin
 * `id`/`createdAt`/`updatedAt` con `data` aplicado encima.
 */
async function readDuplicateSource(
	db: DatabaseAdapter,
	collection: Collection,
	id: string | number,
	overlay: Record<string, unknown>,
	config: FlexiCmsConfig,
): Promise<Record<string, unknown>> {
	const found = await db.get(collection.slug, id);
	if (!found) throw notFoundError();
	const source = structuredClone(found) as Record<string, unknown>;
	stripRowIds(collection.fields, source, config);
	for (const key of DUPLICATE_RESET_FIELDS) delete source[key];
	for (const definition of getOrderRankDefinitions(config, collection.slug)) delete source[definition.field];
	return { ...source, ...overlay };
}

/**
 * L14 — `duplicate`: copia un documento en uno nuevo. El acceso se resuelve como
 * `read` sobre el origen y `create` sobre el resultante; los hooks de colección y
 * de campo corren con `operation: 'duplicate'`. Los campos `slug`/`unique` y
 * `admin.useAsTitle` reciben el sufijo ` (Duplicated)`, reintentando con ` (Duplicated N)`
 * hasta 10 veces mientras el valor colisione con otro documento (409 al agotar).
 *
 * Sustituye al pipeline inline de `src/pages/api/[col]/[id]/duplicate.ts`, que
 * ahora delega aquí.
 */
export async function duplicateOperation(flexicms: FlexiCms, options: DuplicateOptions): Promise<Document> {
	const { config } = flexicms;
	const db = operationDb(config, options.req);
	const collection = resolveCollection(config, options.collection);
	const { id } = options;
	const override = options.overrideAccess ?? true;

	const context = createHookContext(options.context);
	const req = buildAccessRequest(collection, options.user ?? null, config, context, flexicms);
	const ctx = createCollectionOpCtx(config, collection, options.user ?? null, context, flexicms, operationTransactionID(options.req));

	const readResolution = await opAccess({
		flexicms,
		collection,
		operation: 'read',
		user: options.user,
		context,
		overrideAccess: options.overrideAccess,
		id,
	});
	const row = await db.get(collection.slug, id);
	if (!row) throw notFoundError();
	if (readResolution !== true) {
		const constrained = await resolveNestedWhere(
			collection.slug,
			mergeWhere({ id: { equals: id } }, readResolution),
			config,
		);
		if ('error' in constrained) throw new APIError(constrained.error, 400);
		const matches = await db.list(collection.slug, { where: constrained.where, limit: 1 });
		if (!matches[0]) throw notFoundError();
	}

	await runCollectionEffect(
		collection.hooks?.beforeOperation,
		collectionHookArgs(ctx, { operation: 'duplicate', args: { id } }),
	);

	const localization = resolveLocaleContext(config, options);
	// Vista al locale activo para hooks/sufijos; `rawRow` conserva los mapas por
	// locale para el merge de persistencia (R7.5: duplicar copia todos los locales).
	// Las filas/bloques de la copia reciben IDs nuevos, no los del origen.
	const rawRow = structuredClone(row) as Record<string, unknown>;
	stripRowIds(collection.fields, rawRow, config);
	const base: Record<string, unknown> = resolveLocalizedDoc(collection, rawRow, localization, config);
	for (const key of DUPLICATE_RESET_FIELDS) delete base[key];
	for (const definition of getOrderRankDefinitions(config, collection.slug)) delete base[definition.field];

	await runFieldHooks('beforeDuplicate', {
		fields: collection.fields,
		data: base,
		config,
		context: ctx.context,
		operation: 'duplicate',
		collection,
		user: options.user ?? null,
		overrideAccess: override,
		flexicms,
	});
	ensureRowIds(collection.fields, base, config);

	// Con ID custom no hay UUID ni autoincrement: el hook `beforeDuplicate`
	// (o `beforeChange`, si se delegara a create) debe aportar un ID nuevo.
	// Sin él fallamos con un mensaje claro en vez de insertar un UUID en una
	// columna BIGINT/TEXT, y validamos el tipo/format antes de escribir.
	const customIDField = findCustomIDField(collection);
	if (customIDField) {
		const checked = validateCustomIDValue(customIDField, base.id);
		if (checked !== true) {
			throw new APIError(`duplicate: ${checked}; defina un hook 'beforeDuplicate' que genere el ID`, 400);
		}
		const customID = base.id as string | number;
		base.id = customIDField.type === 'number' ? Number(customID) : customID;
		if (await db.get(collection.slug, customID)) {
			throw new APIError(`duplicate: ya existe un documento con id '${String(base.id)}'`, 409);
		}
	}

	const fields = duplicateSuffixFields(collection);
	const fieldNames = fields.map((field) => field.name);
	// Los campos `localized` se sufijan sobre el valor del locale activo (el mapa
	// resultante difiere del origen), pero no participan del chequeo app-layer:
	// la columna guarda objetos por locale, no escalares comparables.
	const localizedFieldNames = new Set(
		flattenContainerFields(collection.fields)
			.filter((field) => (field as CollectionField & { localized?: boolean }).localized === true)
			.map((field) => field.name),
	);
	const collideNames = fieldNames.filter((name) => !localizedFieldNames.has(name));

	for (let attempt = 1; attempt <= DUPLICATE_MAX_ATTEMPTS; attempt++) {
		const candidate: Record<string, unknown> = { ...base };
		let modified = false;
		for (const { name, isSlug, ownHook } of fields) {
			if (ownHook) continue;
			const value = candidate[name];
			if (typeof value === 'string' && value.trim().length > 0) {
				candidate[name] = isSlug
					? defaultSlugify(`${value}${duplicateSuffix(attempt)}`)
					: `${value}${duplicateSuffix(attempt)}`;
				modified = true;
			}
		}
		if (modified && (await collides(db, collection.slug, collideNames, candidate))) continue;

		const writeBody = override
			? candidate
			: await filterFieldsByAccess({ owner: collection, operation: 'create', req, body: candidate });
		if (!override) {
			const createResolution = await resolveAccess({
				owner: collection,
				operation: 'create',
				req,
				data: writeBody,
			});
			if (createResolution !== true) throw forbiddenError();
		}
		try {
			Object.assign(writeBody, await assignOrderKeys({
				db,
				config,
				collection,
				data: writeBody,
				resetFields: true,
				prepend: duplicatePrepend(collection),
			}));
		} catch (error) {
			throw new APIError(error instanceof Error ? error.message : String(error), 400);
		}
		const invalid = await findInvalidRelations(collection, writeBody, db);
		if (invalid.length > 0) throw new APIError(invalidRelationsMessage(invalid), 400);

		// transactions R2.2: ventana con los hooks `afterChange` dentro.
		const windowed = await runWriteTransaction(
			config,
			{ reqs: [options.req, ctx.req], disableTransaction: options.disableTransaction },
			async (tx) => {
				const persistData = mergeLocalizedWrite(collection, rawRow, writeBody, localization, config);
				ensureRowIds(collection.fields, persistData, config);
				const created = await tx.create(collection.slug, {
					...(hasCustomID(collection) ? {} : { id: randomUUID() }),
					...persistData,
				});
				await saveVersionSnapshot({
					db: tx,
					config,
					owner: collection,
					scope: 'collection',
					parent: created.id as string | number,
					snapshot: created,
					user: options.user,
				});
				const persistedView = resolveLocalizedDoc(collection, created, localization, config);
				const changeOut = collectionHookArgs(ctx, { operation: 'duplicate', data: writeBody, doc: persistedView });
				await runCollectionTransform(collection.hooks?.afterChange, changeOut, 'doc');
				await runFieldHooks('afterChange', {
					fields: collection.fields,
					data: changeOut.doc as Record<string, unknown>,
					config,
					context: ctx.context,
					operation: 'duplicate',
					collection,
					previousDoc: base,
					previousSiblingDoc: base,
					user: options.user ?? null,
					overrideAccess: override,
					flexicms,
				});
				return changeOut.doc as Document;
			},
		);
		const doc = windowed;
		const [visible] = await finalDocs([doc as Document], collection, options.showHiddenFields, config);
		let responseDoc = visible;
		if (!override) {
			[responseDoc] = await stripFieldAccess({ owner: collection, req, docs: [visible] });
		}
		await runCollectionEffect(
			collection.hooks?.afterOperation,
			collectionHookArgs(ctx, { operation: 'duplicate', result: responseDoc }),
		);
		return responseDoc;
	}

	throw new APIError(
		'No se pudo duplicar el documento: los valores generados colisionan con documentos existentes',
		409,
	);
}

async function updateByIdOperation(
	flexicms: FlexiCms,
	options: UpdateOptions,
	removeFile = false,
	orderOnlyField?: string,
	restore = false,
): Promise<Document> {
	const { config } = flexicms;
	const db = operationDb(config, options.req);
	const collection = resolveCollection(config, options.collection);
	const draftMode = resolveDraftWriteMode(collection, 'collection', options);
	if (draftMode.isDraft && (options.file !== undefined || options.filePath !== undefined || removeFile || options.uploadEdits?.crop !== undefined)) {
		throw new APIError('Draft uploads are not supported until file snapshot semantics are available.', 400);
	}
	if (removeFile && !isUploadCollection(collection)) {
		throw new APIError(`Collection "${collection.slug}" does not have uploads enabled.`, 400);
	}
	const uploadEdits = normalizeUploadEdits(options.uploadEdits);
	const uploadCrop: UploadCrop | undefined = uploadEdits?.crop;
	if (uploadCrop && !isUploadCollection(collection)) {
		throw new APIError('uploadEdits is only supported on upload collections.', 400);
	}
	if (uploadCrop && removeFile) {
		throw new APIError('Cannot crop and remove an upload in the same operation.', 400);
	}
	const hasFilenameInput = options.data.filename !== undefined;
	const hasUploadSource = options.file !== undefined || options.filePath !== undefined;
	if (removeFile && hasUploadSource) throw new APIError('Cannot remove and replace an upload in the same operation.', 400);
	if (isUploadCollection(collection) && hasFilenameInput && hasUploadSource) {
		throw new APIError('filename cannot be set explicitly when replacing an uploaded file.', 400);
	}
	let inputData = isUploadCollection(collection)
		? stripManagedUploadInput(options.data, { allowFilename: true })
		: options.data;
	if (draftMode.isDraft && inputData._status !== 'published') {
		inputData = { ...inputData, _status: 'draft' };
	}
	const id = options.id!;
	const override = options.overrideAccess ?? true;

	const context = createHookContext(options.context);
	const accessReq = buildAccessRequest(collection, options.user ?? null, config, context, flexicms);
	const localization = resolveLocaleContext(config, options);
	const mainExisting = await db.get(collection.slug, id);
	if (!mainExisting) throw notFoundError();
	// Un documento en papelera no es editable por la API sin `trash: true` (S15).
	if (collection.trash && options.trash !== true && isTrashed(mainExisting)) throw notFoundError();
	await enforceDocumentLock({ config, owner: collection, docId: id, user: options.user, overrideLock: options.overrideLock });
	const rawExisting = draftMode.isDraft
		? await latestVersionSnapshot(db, collection, 'collection', id) ?? mainExisting
		: mainExisting;
	// localization/spec R7.5: hooks/validación ven el doc al locale activo; el
	// raw conserva todos los locales para el merge de escritura y el snapshot.
	const existing = resolveLocalizedDoc(collection, rawExisting, localization, config);
	normalizeArrayFieldValues(collection.fields, existing, config);

	let writeBody = override
		? inputData
		: await filterFieldsByAccess({ owner: collection, operation: 'update', req: accessReq, body: inputData, id });
	if (orderOnlyField && !Object.hasOwn(writeBody, orderOnlyField)) throw forbiddenError();
	if (draftMode.isDraft && writeBody._status !== 'published') {
		writeBody = { ...writeBody, _status: 'draft' };
	}
	try {
		validateOrderKeys(writeBody, config, collection.slug);
	} catch (error) {
		throw new APIError(error instanceof Error ? error.message : String(error), 400);
	}
	let patchData = buildPatch(collection, writeBody, localization?.codes);
	// `restore` limpia el sello de papelera. `deletedAt` no es un campo declarado
	// de la colección (lo inyecta el esquema), así que `buildPatch` no puede
	// escribirlo: sin esta inyección el documento seguiría en el trash (S16).
		if (restore) patchData = { ...patchData, deletedAt: null };
		ensureRowIds(collection.fields, patchData, config);

	// El access `update` no aplica a un restore: la acción se rige por `delete`
	// y `restoreOperation` ya la resolvió antes de entrar al pipeline.
	if (!override && !restore) {
		const updateResolution = await resolveAccess({
			owner: collection,
			operation: 'update',
			req: accessReq,
			id,
			data: writeBody,
		});
		if (updateResolution === false) throw forbiddenError();
		if (updateResolution !== true) {
			const constrained = await resolveNestedWhere(
				collection.slug,
				mergeWhere({ id: { equals: id } }, updateResolution),
				config,
			);
			if ('error' in constrained) throw new APIError(constrained.error, 400);
			const matches = await db.list(collection.slug, { where: constrained.where, limit: 1 });
			if (!matches[0]) throw notFoundError();
		}
	}

	const ctx = createCollectionOpCtx(config, collection, options.user ?? null, context, flexicms, operationTransactionID(options.req));
	if (isUploadCollection(collection) && typeof inputData.prefix === 'string') {
		try {
			inputData.prefix = normalizeUploadPrefix(inputData.prefix);
		} catch (error) {
			throw new APIError(error instanceof Error ? error.message : String(error), 400);
		}
	}
	let uploadFile: NormalizedUploadFile | undefined;
	try {
		uploadFile = await normalizeOperationUpload({ collection, config, file: options.file, filePath: options.filePath });
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		throw new APIError(message, error instanceof UploadValidationError && message.includes('maximum allowed size') ? 413 : 400);
	}
	if (uploadCrop) {
		const uploadConfig = collection.upload === true ? {} : collection.upload;
		if (uploadConfig?.crop === false) {
			throw new APIError('Image cropping is disabled for this collection.', 400);
		}
		if (uploadFile) {
			uploadFile = await cropUploadImage(uploadFile, uploadCrop) as NormalizedUploadFile;
		}
	}
	if (uploadFile) {
		ctx.req.uploadFile = uploadFile;
		ctx.req.file = uploadFile;
	}
	await runCollectionEffect(
		collection.hooks?.beforeOperation,
		collectionHookArgs(ctx, { operation: 'update', args: { id, body: inputData } }),
	);

	if (!orderOnlyField) {
		const validateArgs = collectionHookArgs(ctx, {
			operation: 'update',
			data: patchData,
			originalDoc: existing,
		});
		await runCollectionTransform(collection.hooks?.beforeValidate, validateArgs, 'data');
		patchData = validateArgs.data;
		applySlugAutogenerate(collection, patchData, {
			flagInBody: new Set(Object.keys(writeBody)),
			existing,
		});
		await runFieldHooks('beforeValidate', {
			fields: collection.fields,
			data: patchData,
			config,
			context: ctx.context,
			operation: 'update',
			collection,
			originalDoc: existing,
			previousSiblingDoc: existing,
			user: options.user ?? null,
			overrideAccess: override,
			flexicms,
		});
	}

	const changeArgs = collectionHookArgs(ctx, {
		operation: 'update',
		data: patchData,
		originalDoc: existing,
	});
	await runCollectionTransform(collection.hooks?.beforeChange, changeArgs, 'data');
	patchData = changeArgs.data;
	await runFieldHooks('beforeChange', {
		fields: collection.fields,
		data: patchData,
		config,
		context: ctx.context,
		operation: 'update',
		collection,
		originalDoc: existing,
		previousSiblingDoc: existing,
		user: options.user ?? null,
		overrideAccess: override,
		flexicms,
	});
	normalizeArrayFieldValues(collection.fields, patchData, config);
	ensureRowIds(collection.fields, patchData, config);
	try {
		patchData = await assignChangedJoinOrderKeys({
			db,
			config,
			collection,
			existing,
			data: patchData,
			explicitFields: new Set(Object.keys(writeBody)),
		});
		validateOrderKeys(patchData, config, collection.slug);
	} catch (error) {
		throw new APIError(error instanceof Error ? error.message : String(error), 400);
	}

	if (isUploadCollection(collection)) {
		if (typeof patchData.prefix === 'string') {
			try {
				patchData.prefix = normalizeUploadPrefix(patchData.prefix);
			} catch (error) {
				throw new APIError(error instanceof Error ? error.message : String(error), 400);
			}
		}
		for (const name of UPLOAD_MANAGED_FIELDS) {
			if (name === 'filename' && !uploadFile) continue;
			delete patchData[name];
		}
		if (removeFile) {
			for (const name of UPLOAD_MANAGED_FIELDS) patchData[name] = null;
		} else {
			if (!uploadFile && Object.hasOwn(patchData, 'filename')) {
				try {
					patchData.filename = normalizeUploadFilename(patchData.filename);
				} catch (error) {
					throw new APIError(error instanceof Error ? error.message : String(error), 400);
				}
			}
			if (uploadFile) {
				Object.assign(patchData, uploadMetadata(uploadFile));
			} else if (uploadCrop) {
				const existingMime = typeof existing.mimeType === 'string' ? existing.mimeType : '';
				if (!existingMime.startsWith('image/') || typeof existing.storageKey !== 'string' || !existing.storageKey) {
					throw new APIError('Crop requires an existing image file on the document.', 400);
				}
				const stored = await readUpload({
					collection,
					storageKey: existing.storageKey,
					storageAdapter: typeof existing.storageAdapter === 'string' ? existing.storageAdapter : undefined,
					filename: typeof existing.filename === 'string' ? existing.filename : undefined,
					mimeType: existingMime,
				});
				if (!stored) throw new APIError('The existing upload file could not be read for cropping.', 400);
				const existingData = new Uint8Array(await new Response(stored.stream).arrayBuffer());
				const sourceName = typeof patchData.filename === 'string' && patchData.filename
					? patchData.filename
					: typeof existing.filename === 'string' && existing.filename
						? existing.filename
						: 'upload';
				uploadFile = await cropUploadImage(
					{ name: sourceName, size: existingData.byteLength, mimeType: existingMime, data: existingData },
					uploadCrop,
				) as NormalizedUploadFile;
				ctx.req.uploadFile = uploadFile;
				ctx.req.file = uploadFile;
				Object.assign(patchData, uploadMetadata(uploadFile));
			}
		}
	}
	// localization: escrituras de mapa completo se validan al locale activo.
	const validationPatch = localization
		? resolveLocalizedDoc(collection, patchData, validationLocaleView(localization), config)
		: patchData;
	// Drafts con `drafts.validate: false` o autosave: las validaciones de campos
	// se aplican en guardados explícitos/publicación; el autosave nunca rechaza
	// contenido en edición.
	const skipDraftValidation =
		draftMode.isDraft && patchData._status !== 'published' && (!draftMode.validate || draftMode.autosave);
	const validationErrors = orderOnlyField || skipDraftValidation ? [] : validateFieldsData(collection.fields, validationPatch, {
		data: { ...existing, ...validationPatch },
		siblingData: { ...existing, ...validationPatch },
		operation: 'update',
		req: options.req,
		id,
		// `restore` no valida campos requeridos: el doc vuelve de la papelera tal
		// como estaba, igual que un draft se guarda con requeridos vacíos.
		skipRequired: restore,
	});
	if (validationErrors.length > 0) throw new ValidationError(validationErrors);

	const data = await prepareAuthWriteData(collection, patchData, { config });
	const validationData = localization
		? resolveLocalizedDoc(collection, data, validationLocaleView(localization), config)
		: data;
	const relationshipErrors = await validateRelationshipFilters({
		collection,
		data: validationData,
		fullData: { ...existing, ...validationData },
		operation: 'update',
		db,
		req: options.req,
	});
	if (relationshipErrors.length > 0) throw new ValidationError(relationshipErrors);
	const uploadErrors = await validateUploadReferences({
		collection,
		data: validationData,
		fullData: { ...existing, ...validationData },
		operation: 'update',
		user: options.user,
		context,
		flexicms,
		overrideAccess: override,
		req: options.req,
	});
	if (uploadErrors.length > 0) throw new ValidationError(uploadErrors);
	const invalid = await findInvalidRelations(collection, validationData, db);
	if (invalid.length > 0) throw new APIError(invalidRelationsMessage(invalid), 400);

	let storedUpload: StoredUpload | undefined;
	if (uploadFile) {
		storedUpload = await storeUpload({ collection, id, file: uploadFile, data: { ...existing, ...patchData } });
		Object.assign(data, storedUpload, uploadMetadata(uploadFile));
	}
	await applyStatusAllLocales(collection, 'collection', data, rawExisting, options, config, localization);
	// localization/spec R7.5: el patch se envuelve bajo el locale activo sin
	// pisar los demás locales del raw existente.
	const persistData = mergeLocalizedWrite(collection, rawExisting, data, localization, config);
	let result: Record<string, unknown> | null;
	let doc: Document;
	// localization/spec R6.4–R6.6 + versions V4.5: con drafts, `_status:
	// 'published'` o un mapa por locale (publicar/despublicar todos los
	// locales, `locale: 'all'`) expresan intención de status y persisten en
	// la fila principal; el `_status: 'draft'` del guardado draft/autosave
	// es el default del borrador y queda confinado al almacén de
	// versiones. La comparación anterior (`data._status !== 'published'`)
	// hacía que el mapa expandido por `applyStatusAllLocales` contara
	// como guardado de borrador.
	const persist = async (db: DatabaseAdapter) => {
		const statusIntent = Object.hasOwn(data, '_status')
			&& (typeof data._status !== 'string' || data._status === 'published');
		const saveDraftOnly = draftMode.isDraft && !statusIntent;
		if (orderOnlyField && !Object.hasOwn(data, orderOnlyField)) {
			throw new APIError('La clave de orden no puede ser eliminada durante la actualización.', 400);
		}
		let updated: Record<string, unknown> | null;
		if (saveDraftOnly) {
			// El snapshot de draft se construye sobre el raw (todos los locales) y
			// el patch ya localizado (persistData).
			updated = { ...rawExisting, ...persistData, id, updatedAt: new Date() };
			// Los borradores nunca publicados viven en la fila base con _status 'draft'.
			// Persistimos ahí también para que la búsqueda (que consulta la fila base)
			// los encuentre. Los documentos publicados editados como borrador mantienen
			// su fila base publicada intacta (solo snapshot de versión). Con el
			// `_status` localizado la fila base es un mapa por locale: se considera
			// publicada según el locale activo (`statusForLocale` aplica la cadena de
			// fallback de R3.2); la comparación de strings anterior era siempre
			// falsa con un mapa y cada guardado draft/autosave pisaba la fila base,
			// despublicando el locale activo.
			if (statusForLocale(mainExisting._status, localization) !== 'published') {
				await db.update(collection.slug, id, persistData);
			}
			if (orderOnlyField) {
				const persistedRank = await db.update(collection.slug, id, { [orderOnlyField]: persistData[orderOnlyField] });
				if (!persistedRank) throw notFoundError();
			}
		} else {
			updated = await db.update(collection.slug, id, persistData);
		}
		if (!updated) throw notFoundError();
		normalizeArrayFieldValues(collection.fields, updated, config);
		const savedVersion = await saveVersionSnapshot({
			db,
			config,
			owner: collection,
			scope: 'collection',
			parent: id,
			snapshot: updated,
			user: options.user,
			autosave: saveDraftOnly && draftMode.autosave,
			autosaveRevision: saveDraftOnly && draftMode.autosave ? options.autosaveRevision : undefined,
		});
		return saveDraftOnly && draftMode.autosave
			? snapshotFromVersionRecord(savedVersion, updated)
			: updated;
	};
	try {
		// transactions R2.2: la ventana cubre el persist y los hooks
		// `afterChange` (rollback conjunto con los writes anidados de hooks).
		const windowed = await runWriteTransaction(
			config,
			{ reqs: [options.req, ctx.req], disableTransaction: options.disableTransaction },
			async (tx) => {
				const updated = await persist(tx);
				// El doc de `afterChange` y de la respuesta se devuelve localizado al
				// locale activo; el raw (`result`) ya quedó preservado en el snapshot.
				const resultView = resolveLocalizedDoc(collection, updated, localization, config);
				const changeOut = collectionHookArgs(ctx, {
					operation: 'update',
					data: patchData,
					doc: resultView,
					previousDoc: existing,
				});
				await runCollectionTransform(collection.hooks?.afterChange, changeOut, 'doc');
				await runFieldHooks('afterChange', {
					fields: collection.fields,
					data: changeOut.doc as Record<string, unknown>,
					config,
					context: ctx.context,
					operation: 'update',
					collection,
					previousDoc: existing,
					previousSiblingDoc: existing,
					user: options.user ?? null,
					overrideAccess: override,
					flexicms,
				});
				return { result: updated, doc: changeOut.doc as Document };
			},
		);
		result = windowed.result;
		doc = windowed.doc;
	} catch (error) {
		if (storedUpload) {
			try {
				await removeUpload({ collection, ...storedUpload });
			} catch (cleanupError) {
				console.error('Failed to clean up replacement upload after document update failed.', { collection: collection.slug, id, key: storedUpload.storageKey, error: cleanupError });
			}
		}
		throw error;
	}
	if ((uploadFile || removeFile) && shouldDeleteUpload(existing)) {
		try {
			await removeUpload({
				collection,
				storageKey: existing.storageKey,
				storageAdapter: typeof existing.storageAdapter === 'string' ? existing.storageAdapter : undefined,
				sizes: existing.sizes,
			});
		} catch (cleanupError) {
			const message = removeFile
				? 'Failed to remove stored upload after file removal.'
				: 'Failed to remove previous upload after replacement.';
			console.error(message, { collection: collection.slug, id, key: existing.storageKey, error: cleanupError });
		}
	}

	if (options.depth !== undefined && options.depth > 0) {
		const [populated] = await populate(collection, [doc], options.depth, {
			canRead: populateReadAccess(flexicms, options.user, context, override),
			localization,
		}, db, config);
		doc = populated ?? doc;
	}

	const [visible] = await finalDocs([doc], collection, options.showHiddenFields, config);
	let responseDoc = visible;
	if (!override) {
		[responseDoc] = await stripFieldAccess({ owner: collection, req: accessReq, docs: [visible] });
	}
	await runCollectionEffect(
		collection.hooks?.afterOperation,
		collectionHookArgs(ctx, { operation: 'update', result: responseDoc }),
	);
	return responseDoc;
}

/**
 * Internal rank-only update used by the Admin reorder mutation. It preserves
 * update access, hooks, timestamps and Versions/Drafts behavior while skipping
 * content validation: changing hidden order metadata must not require an
 * incomplete draft's business fields to be valid.
 */
export async function updateOrderOperation(flexicms: FlexiCms, options: UpdateOptions): Promise<Document> {
	if (options.id === undefined || options.where !== undefined || options.file !== undefined ||
		options.filePath !== undefined || options.autosave === true || options.autosaveRevision !== undefined) {
		throw new APIError('La mutation de orden solo admite un documento y una clave interna.', 400);
	}
	const collection = resolveCollection(flexicms.config, options.collection);
	const db = operationDb(flexicms.config, options.req);
	const fields = Object.keys(options.data);
	const [field] = fields;
	const orderFields = new Set(getOrderRankDefinitions(flexicms.config, collection.slug).map((definition) => definition.field));
	if (fields.length !== 1 || !field || !orderFields.has(field)) {
		throw new APIError('La mutation de orden solo admite una clave de orden interna.', 400);
	}
	try {
		validateOrderKeys(options.data, flexicms.config, collection.slug);
	} catch (error) {
		throw new APIError(error instanceof Error ? error.message : String(error), 400);
	}
	const mainDoc = await db.get(collection.slug, options.id);
	if (!mainDoc) throw notFoundError();
	const activeSnapshot = draftsEnabled(collection, 'collection')
		? await latestVersionSnapshot(db, collection, 'collection', options.id)
		: null;
	const activeDoc = activeSnapshot ?? mainDoc;
	const draft = draftsEnabled(collection, 'collection') && activeDoc._status === 'draft';
	return updateByIdOperation(flexicms, { ...options, draft }, false, field);
}

async function updateManyOperation(flexicms: FlexiCms, options: UpdateOptions): Promise<ManyResult> {
	const { config } = flexicms;
	const db = operationDb(config, options.req);
	const collection = resolveCollection(config, options.collection);
	const draftMode = resolveDraftWriteMode(collection, 'collection', options);
	const override = options.overrideAccess ?? true;
	const localization = resolveLocaleContext(config, options);

	const context = createHookContext(options.context);
	const accessReq = buildAccessRequest(collection, options.user ?? null, config, context, flexicms);
	let writeBody = override
		? options.data
		: await filterFieldsByAccess({
				owner: collection,
				operation: 'update',
				req: accessReq,
				body: options.data,
			});
	try {
		validateOrderKeys(writeBody, config, collection.slug);
	} catch (error) {
		throw new APIError(error instanceof Error ? error.message : String(error), 400);
	}
	if (draftMode.isDraft && writeBody._status !== 'published') {
		writeBody = { ...writeBody, _status: 'draft' };
	}
	const patchData = buildPatch(collection, writeBody, localization?.codes);
	ensureRowIds(collection.fields, patchData, config);

	if (!override) {
		const updateResolution = await resolveAccess({
			owner: collection,
			operation: 'update',
			req: accessReq,
			data: writeBody,
		});
		if (updateResolution === false) throw forbiddenError();
	}

	const invalid = await findInvalidRelations(collection, patchData, db);
	if (invalid.length > 0) throw new APIError(invalidRelationsMessage(invalid), 400);

	const ctx = createCollectionOpCtx(config, collection, options.user ?? null, context, flexicms, operationTransactionID(options.req));
	await runCollectionEffect(
		collection.hooks?.beforeOperation,
		collectionHookArgs(ctx, {
			operation: 'update',
			args: { where: options.where, body: options.data },
		}),
	);

	const effectiveWhere = override
		? options.where
		: mergeWhere(options.where, await opAccessWhere(collection, accessReq, options.data));
	// Por defecto `update` no alcanza documentos en papelera (S15): hace falta
	// `trash: true` explícito, igual que en `find`.
	const trashScopedWhere = collection.trash && options.trash !== true
		? mergeWhere(effectiveWhere, { deletedAt: { exists: false } })
		: effectiveWhere;
	const resolvedWhere = await resolveNestedWhere(collection.slug, trashScopedWhere, config);
	if ('error' in resolvedWhere) throw new APIError(resolvedWhere.error, 400);
	const geoResolvedWhere = await resolveGeoWhere(collection.slug, resolvedWhere.where, config, db);
	if ('error' in geoResolvedWhere) throw new APIError(geoResolvedWhere.error, 400);

	const docs: Document[] = [];
	const errors: string[] = [];
	const flagInBody = new Set(Object.keys(writeBody));

	const runUpdate = async (db: DatabaseAdapter, rows: Record<string, unknown>[]) => {
		for (const mainRow of rows) {
			const rawRow = draftMode.isDraft
				? await latestVersionSnapshot(db, collection, 'collection', mainRow.id as string | number) ?? mainRow
				: mainRow;
			// localization/spec R7.5: el pipeline ve la fila al locale activo; el
			// raw conserva los demás locales para el merge de escritura.
			const row = resolveLocalizedDoc(collection, rawRow, localization, config);
			normalizeArrayFieldValues(collection.fields, row, config);
			try {
				const prefix = `Document ${String(row.id)}: `;
				await enforceDocumentLock({ config, owner: collection, docId: row.id as string | number, user: options.user, overrideLock: options.overrideLock });
				let perRow: Record<string, unknown> = { ...patchData };
				const validateArgs = collectionHookArgs(ctx, {
					operation: 'update',
					data: perRow,
					originalDoc: row,
				});
				await runCollectionTransform(collection.hooks?.beforeValidate, validateArgs, 'data');
				perRow = validateArgs.data;
				applySlugAutogenerate(collection, perRow, { flagInBody, existing: row });
				await runFieldHooks('beforeValidate', {
					fields: collection.fields,
					data: perRow,
					config,
					context: ctx.context,
					operation: 'update',
					collection,
					originalDoc: row,
					previousSiblingDoc: row,
					user: options.user ?? null,
					overrideAccess: override,
					flexicms,
				});
				const changeArgs = collectionHookArgs(ctx, {
					operation: 'update',
					data: perRow,
					originalDoc: row,
				});
				await runCollectionTransform(collection.hooks?.beforeChange, changeArgs, 'data');
				perRow = changeArgs.data;
				await runFieldHooks('beforeChange', {
					fields: collection.fields,
					data: perRow,
					config,
					context: ctx.context,
					operation: 'update',
					collection,
					originalDoc: row,
					previousSiblingDoc: row,
					user: options.user ?? null,
					overrideAccess: override,
					flexicms,
				});
				normalizeArrayFieldValues(collection.fields, perRow, config);
				ensureRowIds(collection.fields, perRow, config);
				perRow = await assignChangedJoinOrderKeys({
					db,
					config,
					collection,
					existing: row,
					data: perRow,
					explicitFields: flagInBody,
				});
				validateOrderKeys(perRow, config, collection.slug);
				const validationPerRow = localization
					? resolveLocalizedDoc(collection, perRow, validationLocaleView(localization), config)
					: perRow;
				const skipDraftValidation =
					draftMode.isDraft && perRow._status !== 'published' && (!draftMode.validate || draftMode.autosave);
				const vErrors = skipDraftValidation ? [] : validateFieldsData(collection.fields, validationPerRow, {
					data: validationPerRow,
					operation: 'update',
					req: options.req,
				});
				if (vErrors.length > 0) {
					errors.push(`${prefix}${vErrors.map((v) => `${v.field}: ${v.message}`).join('; ')}`);
					continue;
				}
				const relationshipErrors = await validateRelationshipFilters({
					collection,
					data: validationPerRow,
					fullData: { ...row, ...validationPerRow },
					operation: 'update',
					db,
					req: options.req,
				});
				if (relationshipErrors.length > 0) {
					errors.push(`${prefix}${relationshipErrors.map((v) => `${v.field}: ${v.message}`).join('; ')}`);
					continue;
				}
				const invalidRowRelations = await findInvalidRelations(collection, validationPerRow, db);
				if (invalidRowRelations.length > 0) {
					errors.push(`${prefix}${invalidRelationsMessage(invalidRowRelations)}`);
					continue;
				}
				const uploadErrors = await validateUploadReferences({
					collection,
					data: validationPerRow,
					fullData: { ...row, ...validationPerRow },
					operation: 'update',
					user: options.user,
					context,
					flexicms,
					overrideAccess: override,
					req: options.req,
				});
				if (uploadErrors.length > 0) {
					errors.push(`${prefix}${uploadErrors.map((v) => `${v.field}: ${v.message}`).join('; ')}`);
					continue;
				}
				const data = await prepareAuthWriteData(collection, perRow, { config });
				await applyStatusAllLocales(collection, 'collection', data, rawRow, options, config, localization);
				const persistRow = mergeLocalizedWrite(collection, rawRow, data, localization, config);
				// R6.4–R6.6/V4.5: igual que el update por id, el `_status: 'draft'`
				// del guardado draft no es intención de status.
				const rowStatusIntent = Object.hasOwn(data, '_status')
					&& (typeof data._status !== 'string' || data._status === 'published');
				const saveDraftOnly = draftMode.isDraft && !rowStatusIntent;
				const updated = saveDraftOnly
					? { ...rawRow, ...persistRow, id: rawRow.id, updatedAt: new Date() }
					: await db.update(collection.slug, String(rawRow.id), persistRow);
				if (updated) {
					normalizeArrayFieldValues(collection.fields, updated, config);
					const savedVersion = await saveVersionSnapshot({
						db,
						config,
						owner: collection,
						scope: 'collection',
						parent: row.id as string | number,
						snapshot: updated,
						user: options.user,
						autosave: saveDraftOnly && draftMode.autosave,
						autosaveRevision: saveDraftOnly && draftMode.autosave ? options.autosaveRevision : undefined,
					});
					const visibleUpdated = saveDraftOnly && draftMode.autosave
						? snapshotFromVersionRecord(savedVersion, updated)
						: updated;
					const changeOut = collectionHookArgs(ctx, {
						operation: 'update',
						data: perRow,
						doc: resolveLocalizedDoc(collection, visibleUpdated, localization, config),
						previousDoc: row,
					});
					await runCollectionTransform(collection.hooks?.afterChange, changeOut, 'doc');
					await runFieldHooks('afterChange', {
						fields: collection.fields,
						data: changeOut.doc as Record<string, unknown>,
						config,
						context: ctx.context,
						operation: 'update',
						collection,
						previousDoc: row,
						previousSiblingDoc: row,
						user: options.user ?? null,
						overrideAccess: override,
						flexicms,
					});
					docs.push(changeOut.doc as Document);
				}
			} catch (error) {
				errors.push(`Document ${String(row.id)}: ${friendlyDbError(error)}`);
			}
		}
	};

	// transactions R2.2: ventana con `afterChange` por fila dentro (los writes
	// anidados desde hooks comparten la transacción).
	// mongodb-adapter R3.2 (`bulkOperationsSingleTransaction`): con la opción
	// activa cada documento corre en su **propia** ventana (transacciones
	// separadas) — DocumentDB/Cosmos con límites de tamaño; sin all-or-nothing
	// del bulk, y una fila fallida no deshace las demás (los `errors` por fila
	// ya lo aislaban: el persist fallido no escribe nada que deshacer).
	if (config.db.bulkOperationsSingleTransaction === true) {
		const rows = await db.list(collection.slug, { where: geoResolvedWhere.where });
		for (const row of rows) {
			// Ventanas secuenciales: el ID de la ventana anterior permanece en
			// los `req` (R2.4) y no puede reutilizarse — se limpia antes de
			// cada fila para que cada una abra la suya.
			for (const req of [options.req, ctx.req]) {
				if (req !== undefined) setOperationTransactionID(req, undefined);
			}
			await runWriteTransaction(
				config,
				{ reqs: [options.req, ctx.req], disableTransaction: options.disableTransaction },
				(tx) => runUpdate(tx, [row]),
			);
		}
	} else {
		await runWriteTransaction(
			config,
			{ reqs: [options.req, ctx.req], disableTransaction: options.disableTransaction },
			async (tx) => {
				const rows = await tx.list(collection.slug, { where: geoResolvedWhere.where });
				await runUpdate(tx, rows);
			},
		);
	}

	let visibleDocs = await finalDocs(docs, collection, options.showHiddenFields);
	if (!override) {
		visibleDocs = await stripFieldAccess({ owner: collection, req: accessReq, docs: visibleDocs });
	}
	await runCollectionEffect(
		collection.hooks?.afterOperation,
		collectionHookArgs(ctx, { operation: 'update', result: { docs: visibleDocs, errors } }),
	);
	return { docs: visibleDocs, errors };
}

/** Inline de la resolución de access de update/delete por `where` (reutilizado por `mergeWhere`). */
async function opAccessWhere(collection: Collection | Global, req: import('../flexi/types').AccessRequest, data?: Record<string, unknown>): Promise<Where> {
	const resolution = await resolveAccess({ owner: collection, operation: 'update', req, data });
	if (resolution === false) throw forbiddenError();
	return resolution === true ? {} : resolution;
}

/**
 * L21–L22 — `delete`: por `id` devuelve el doc eliminado; por `where` devuelve
 * `{ docs, errors }`. Pipeline idéntico a DELETE de `[col]/[id].ts` y `[col].ts`.
 */
export async function deleteOperation(flexicms: FlexiCms, options: DeleteOptions): Promise<DeleteResult> {
	if (options.id !== undefined) {
		return deleteByIdOperation(flexicms, options);
	}
	if (options.where !== undefined) {
		return deleteManyOperation(flexicms, options);
	}
	throw new APIError('delete requiere `id` o `where`', 400);
}

async function deleteByIdOperation(flexicms: FlexiCms, options: DeleteOptions): Promise<Document> {
	const { config } = flexicms;
	const db = operationDb(config, options.req);
	const collection = resolveCollection(config, options.collection);
	const id = options.id!;
	const override = options.overrideAccess ?? true;
	const softDelete = collection.trash === true && options.trash !== false;
	const localization = resolveLocaleContext(config, options);

	const context = createHookContext(options.context);
	const accessReq = buildAccessRequest(collection, options.user ?? null, config, context, flexicms);
	// El access `delete` recibe el documento objetivo (parity Payload): permite
	// distinguir trashear de borrar definitivamente también por el doc.
	const target = await db.get(collection.slug, id);
	if (!target) throw notFoundError();
	await enforceDocumentLock({ config, owner: collection, docId: id, user: options.user, overrideLock: options.overrideLock });

	if (!override) {
		const deleteResolution = await resolveAccess({
			owner: collection,
			operation: 'delete',
			req: accessReq,
			id,
			doc: target,
			data: softDelete ? { deletedAt: new Date() } : undefined,
		});
		if (deleteResolution === false) throw forbiddenError();
		if (deleteResolution !== true) {
			const constrained = await resolveNestedWhere(
				collection.slug,
				mergeWhere({ id: { equals: id } }, deleteResolution),
				config,
			);
			if ('error' in constrained) throw new APIError(constrained.error, 400);
			const matches = await db.list(collection.slug, { where: constrained.where, limit: 1 });
			if (!matches[0]) throw notFoundError();
		}
	}

	const ctx = createCollectionOpCtx(config, collection, options.user ?? null, context, flexicms, operationTransactionID(options.req));
	await runCollectionEffect(
		collection.hooks?.beforeOperation,
		collectionHookArgs(ctx, { operation: 'delete', args: { id, trash: softDelete } }),
	);
	await runCollectionEffect(
		collection.hooks?.beforeDelete,
		collectionHookArgs(ctx, { operation: 'delete', id, args: { trash: softDelete } }),
	);
	if (softDelete) {
		// transactions R2.1/R2.2: trashear es una op de cambio con ventana propia
		// (persist + `afterDelete`), para que los writes anidados de hooks
		// compartan la transacción.
		const updated = await runWriteTransaction(
			config,
			{ reqs: [options.req, ctx.req], disableTransaction: options.disableTransaction },
			async (tx) => {
				const trashed = await tx.update(collection.slug, id, { deletedAt: new Date().toISOString() });
				if (!trashed) throw notFoundError();
				await runCollectionEffect(
					collection.hooks?.afterDelete,
					collectionHookArgs(ctx, { operation: 'delete', id, doc: trashed, args: { trash: true } }),
				);
				return trashed;
			},
		);
		const [visible] = await finalDocs([resolveLocalizedDoc(collection, updated, localization, config) as Document], collection, options.showHiddenFields);
		let responseDoc = visible;
		if (!override) {
			const [stripped] = await stripFieldAccess({ owner: collection, req: accessReq, docs: [visible] });
			responseDoc = stripped;
		}
		await runCollectionEffect(collection.hooks?.afterOperation, collectionHookArgs(ctx, { operation: 'delete', args: { id, trash: true }, result: responseDoc }));
		return responseDoc;
	}
	// Borrado definitivo: `afterDelete` dentro de la ventana (rollback conjunto).
	const deleted = await runWriteTransaction(
		config,
		{ reqs: [options.req, ctx.req], disableTransaction: options.disableTransaction },
		async (tx) => {
			const removed = await tx.delete(collection.slug, id);
			if (!removed) throw notFoundError();
			await runCollectionEffect(
				collection.hooks?.afterDelete,
				collectionHookArgs(ctx, { operation: 'delete', id, doc: removed, args: { trash: false } }),
			);
			return removed;
		},
	);
	if (isUploadCollection(collection) && shouldDeleteUpload(deleted)) {
		try {
			await removeUpload({
				collection,
				storageKey: deleted.storageKey,
				storageAdapter: typeof deleted.storageAdapter === 'string' ? deleted.storageAdapter : undefined,
				sizes: deleted.sizes,
			});
		} catch (cleanupError) {
			console.error('Failed to remove stored upload after document deletion.', { collection: collection.slug, id, key: deleted.storageKey, error: cleanupError });
		}
	}
	const [visible] = await finalDocs([resolveLocalizedDoc(collection, deleted, localization, config) as Document], collection, options.showHiddenFields);
	let responseDoc = visible;
	if (!override) {
		[responseDoc] = await stripFieldAccess({ owner: collection, req: accessReq, docs: [visible] });
	}
	await runCollectionEffect(
		collection.hooks?.afterOperation,
		collectionHookArgs(ctx, { operation: 'delete', args: { trash: false }, result: responseDoc }),
	);
	return responseDoc;
}

async function deleteManyOperation(flexicms: FlexiCms, options: DeleteOptions): Promise<ManyResult> {
	const { config } = flexicms;
	const db = operationDb(config, options.req);
	const collection = resolveCollection(config, options.collection);
	const override = options.overrideAccess ?? true;
	const localization = resolveLocaleContext(config, options);

	const context = createHookContext(options.context);
	const accessReq = buildAccessRequest(collection, options.user ?? null, config, context, flexicms);

	const softDelete = collection.trash === true && options.trash !== false;
	let effectiveWhere: Where | undefined = options.where;
	if (!override) {
		const deleteResolution = await resolveAccess({
			owner: collection,
			operation: 'delete',
			req: accessReq,
			data: softDelete ? { deletedAt: new Date() } : undefined,
		});
		if (deleteResolution === false) throw forbiddenError();
		if (deleteResolution !== true) effectiveWhere = mergeWhere(options.where, deleteResolution);
	}

const resolvedWhere = await resolveNestedWhere(collection.slug, effectiveWhere, config);
	if ('error' in resolvedWhere) throw new APIError(resolvedWhere.error, 400);
	const geoResolvedWhere = await resolveGeoWhere(collection.slug, resolvedWhere.where, config, db);
	if ('error' in geoResolvedWhere) throw new APIError(geoResolvedWhere.error, 400);

	const docs: Document[] = [];
	const errors: string[] = [];

	const runDelete = async (db: DatabaseAdapter, rows: Record<string, unknown>[]) => {
		for (const row of rows) {
			try {
				await enforceDocumentLock({ config, owner: collection, docId: row.id as string | number, user: options.user, overrideLock: options.overrideLock });
				await runCollectionEffect(
					collection.hooks?.beforeDelete,
					collectionHookArgs(ctx, { operation: 'delete', id: String(row.id), args: { trash: softDelete } }),
				);
				const deleted = softDelete
					? await db.update(collection.slug, String(row.id), { deletedAt: new Date().toISOString() })
					: await db.delete(collection.slug, String(row.id));
				if (deleted) {
					await runCollectionEffect(
						collection.hooks?.afterDelete,
						collectionHookArgs(ctx, { operation: 'delete', id: String(row.id), doc: deleted, args: { trash: softDelete } }),
					);
					docs.push(resolveLocalizedDoc(collection, deleted, localization, config) as Document);
				}
			} catch (error) {
				errors.push(`Document ${String(row.id)}: ${friendlyDbError(error)}`);
			}
		}
	};

	const ctx = createCollectionOpCtx(config, collection, options.user ?? null, context, flexicms, operationTransactionID(options.req));
	await runCollectionEffect(
		collection.hooks?.beforeOperation,
		collectionHookArgs(ctx, { operation: 'delete', args: { where: options.where, trash: softDelete } }),
	);

	// transactions R2.2: ventana con `afterDelete` por fila dentro.
	// mongodb-adapter R3.2 (`bulkOperationsSingleTransaction`): igual que el
	// bulk update, la opción procesa cada documento en su propia ventana.
	if (config.db.bulkOperationsSingleTransaction === true) {
		const rows = await db.list(collection.slug, { where: geoResolvedWhere.where });
		for (const row of rows) {
			for (const req of [options.req, ctx.req]) {
				if (req !== undefined) setOperationTransactionID(req, undefined);
			}
			await runWriteTransaction(
				config,
				{ reqs: [options.req, ctx.req], disableTransaction: options.disableTransaction },
				(tx) => runDelete(tx, [row]),
			);
		}
	} else {
		await runWriteTransaction(
			config,
			{ reqs: [options.req, ctx.req], disableTransaction: options.disableTransaction },
			async (tx) => {
				const rows = await tx.list(collection.slug, { where: geoResolvedWhere.where });
				await runDelete(tx, rows);
			},
		);
	}
	if (!softDelete && isUploadCollection(collection)) {
		for (const deleted of docs) {
			if (!shouldDeleteUpload(deleted)) continue;
			try {
				await removeUpload({
					collection,
					storageKey: deleted.storageKey,
					storageAdapter: typeof deleted.storageAdapter === 'string' ? deleted.storageAdapter : undefined,
					sizes: deleted.sizes,
				});
			} catch (cleanupError) {
				console.error('Failed to remove stored upload after bulk document deletion.', { collection: collection.slug, id: deleted.id, key: deleted.storageKey, error: cleanupError });
			}
		}
	}

	let visibleDocs = await finalDocs(docs, collection, options.showHiddenFields);
	if (!override) {
		visibleDocs = await stripFieldAccess({ owner: collection, req: accessReq, docs: visibleDocs });
	}
	await runCollectionEffect(
		collection.hooks?.afterOperation,
		collectionHookArgs(ctx, { operation: 'delete', args: { where: options.where, trash: softDelete }, result: { docs: visibleDocs, errors } }),
	);
	return { docs: visibleDocs, errors };
}

/**
 * L29 — `findGlobal`: devuelve el doc del global por `slug`, creándolo con los
 * defaults si no existe (L29). Pipeline idéntico al GET de
 * `src/pages/api/globals/[global].ts`.
 */
export async function findGlobalOperation(flexicms: FlexiCms, options: FindGlobalOptions): Promise<Document> {
	const { config } = flexicms;
	const db = operationDb(config, options.req);
	const resolvedGlobal = resolveGlobal(config, options.slug);
	const global = { ...resolvedGlobal, fields: injectGlobalSlugFields(resolvedGlobal) };
	if (options.draft === true && !draftsEnabled(global, 'global')) {
		throw new APIError(`Drafts is not enabled for '${global.slug}'`, 400);
	}
	const localization = resolveLocaleContext(config, options);

	const context = createHookContext(options.context);
	const accessReq = buildAccessRequest(global, options.user ?? null, config, context, flexicms);
	const readResolution = await opAccess({
		flexicms,
		collection: global,
		operation: 'read',
		user: options.user,
		context,
		overrideAccess: options.overrideAccess,
	});
	const applyDraftReadAccess = options.draft === true && readResolution !== true;

	const depth = options.depth ?? config.defaultDepth ?? 2;
	const select = resolveSelectColumns(knownColumns(global), options.select);
	const ctx = createGlobalOpCtx(config, global, options.user ?? null, context, flexicms, operationTransactionID(options.req));
	await runGlobalEffect(global.hooks?.beforeOperation, globalHookArgs(ctx, { operation: 'read', args: { depth } }));

	let doc = await findGlobalRow(config, global.slug, select && !applyDraftReadAccess ? select : undefined, db);
	if (!doc) {
		const bootstrapFields = flattenContainerFields(global.fields)
			.filter((field) => !['join', 'ui'].includes(field.type));
		doc = await db.create(
			global.slug,
			globalBootstrapData(global, bootstrapFields, config, {}, {
				user: options.user ?? null,
				locale: localization?.activeLocale,
				req: options.req,
			}),
		);
	}
	if (options.draft === true) {
		doc = await latestVersionSnapshot(db, global, 'global') ?? doc;
	}
	if (localization) doc = resolveLocalizedDoc(global, doc, localization, config);

	if (readResolution !== true && !applyDraftReadAccess) {
		const constrained = await resolveNestedWhere(
			global.slug,
			mergeWhere({ globalType: { equals: global.slug } }, readResolution),
			config,
		);
		if ('error' in constrained) throw new APIError(constrained.error, 400);
		const matches = await db.list(global.slug, { where: constrained.where, limit: 1 });
		if (!matches[0]) throw notFoundError();
	}
	if (applyDraftReadAccess && !matchesAccessWhere(doc, readResolution as Where)) throw notFoundError();

	let docs = projectNestedDocs([doc], options.select, global.fields);
	docs = await runGlobalReadTransform(ctx, global.hooks?.beforeRead, docs, {
		query: { depth },
		findMany: false,
	});
	docs = await populate(global, docs, depth, {
		populate: options.populate,
		select,
		canRead: populateReadAccess(flexicms, options.user, context, options.overrideAccess),
		localization,
	}, db, config);
	docs = await resolveJoins(flexicms, global, docs, options);
	if (options.overrideAccess === false) {
		docs = await stripFieldAccess({ owner: global, req: accessReq, docs });
	}
	docs = await runGlobalReadTransform(ctx, global.hooks?.afterRead, docs, {
		query: { depth },
		findMany: false,
	});
	const readExcluded = await deniedFieldPaths({
		owner: global,
		operation: 'read',
		req: accessReq,
		id: ((docs[0] as Document | undefined)?.id as string | number | undefined) ?? global.slug,
		doc: docs[0],
	});
	await runFieldHooks('afterRead', {
		fields: global.fields,
		data: docs[0] as Record<string, unknown>,
		config,
		context: ctx.context,
		operation: 'read',
		global,
		findMany: false,
		excluded: readExcluded,
		flexicms,
	});

	const [out] = await finalDocs(docs, global, options.showHiddenFields);
	return out ?? doc;
}

/**
 * L30 — `updateGlobal`: actualiza por `slug` (lo crea con defaults si no
 * existe) y devuelve el doc resultante. Pipeline idéntico al POST de
 * `src/pages/api/globals/[global].ts`.
 */
export async function updateGlobalOperation(flexicms: FlexiCms, options: UpdateGlobalOptions): Promise<Document> {
	const { config } = flexicms;
	const db = operationDb(config, options.req);
	const resolvedGlobal = resolveGlobal(config, options.slug);
	const global = { ...resolvedGlobal, fields: injectGlobalSlugFields(resolvedGlobal) };
	const draftMode = resolveDraftWriteMode(global, 'global', options);
	const override = options.overrideAccess ?? true;
	const localization = resolveLocaleContext(config, options);
	let inputData = draftMode.isDraft && options.data._status !== 'published'
		? { ...options.data, _status: 'draft' }
		: options.data;

	const context = createHookContext(options.context);
	const accessReq = buildAccessRequest(global, options.user ?? null, config, context, flexicms);
	if (!override) {
		const writeOps = await filterFieldsByAccess({
			owner: global,
			operation: 'update',
			req: accessReq,
			body: inputData,
		});
		inputData = writeOps;
		const updateResolution = await resolveAccess({
			owner: global,
			operation: 'update',
			req: accessReq,
			data: writeOps,
		});
		if (updateResolution !== true) throw forbiddenError();
	}
	if (draftMode.isDraft && inputData._status !== 'published') {
		inputData = { ...inputData, _status: 'draft' };
	}

	await enforceDocumentLock({ config, owner: global, docId: null, user: options.user, overrideLock: options.overrideLock });
	const ctx = createGlobalOpCtx(config, global, options.user ?? null, context, flexicms, operationTransactionID(options.req));
	await runGlobalEffect(global.hooks?.beforeOperation, globalHookArgs(ctx, { operation: 'update', args: { body: options.data } }));

	const mainExisting = await findGlobalRow(config, global.slug, undefined, db);
	const rawExisting = draftMode.isDraft
		? await latestVersionSnapshot(db, global, 'global') ?? mainExisting
		: mainExisting;
	// localization/spec R7.5: el pipeline ve el global al locale activo; el raw
	// conserva todos los locales para el merge de escritura y el snapshot.
	const existing = rawExisting
		? resolveLocalizedDoc(global, rawExisting, localization, config)
		: rawExisting;
	if (existing) normalizeArrayFieldValues(global.fields, existing, config);
	let data = buildPatch(global, inputData, localization?.codes);
	ensureRowIds(global.fields, data, config);
	applySlugAutogenerate(global, data, {
		flagInBody: new Set(Object.keys(inputData)),
		existing: existing ?? undefined,
	});

	const validateArgs = globalHookArgs(ctx, {
		operation: 'update',
		data,
		...(existing ? { originalDoc: existing } : {}),
	});
	await runGlobalTransform(global.hooks?.beforeValidate, validateArgs, 'data');
	data = validateArgs.data;

	await runFieldHooks('beforeValidate', {
		fields: global.fields,
		data,
		config,
		context: ctx.context,
		operation: 'update',
		global,
		...(existing
			? { originalDoc: existing as Record<string, unknown>, previousSiblingDoc: existing as Record<string, unknown> }
			: {}),
		user: options.user ?? null,
		overrideAccess: override,
		flexicms,
	});
	await runFieldHooks('beforeChange', {
		fields: global.fields,
		data,
		config,
		context: ctx.context,
		operation: 'update',
		global,
		...(existing
			? { originalDoc: existing as Record<string, unknown>, previousSiblingDoc: existing as Record<string, unknown> }
			: {}),
		user: options.user ?? null,
		overrideAccess: override,
		flexicms,
	});

	// localization: escrituras de mapa completo se validan al locale activo.
	const validationData = localization
		? resolveLocalizedDoc(global, data, validationLocaleView(localization), config)
		: data;
	// Drafts con `drafts.validate: false` o autosave: las validaciones de campos
	// se aplican en guardados explícitos/publicación; el autosave nunca rechaza
	// contenido en edición.
	const skipDraftValidation =
		draftMode.isDraft && data._status !== 'published' && (!draftMode.validate || draftMode.autosave);
	const validationErrors = skipDraftValidation
		? []
		: validateFieldsData(global.fields, validationData, {
				data: validationData,
				operation: 'update',
				req: options.req,
			});
	if (validationErrors.length > 0) throw new ValidationError(validationErrors);
	const relationshipErrors = await validateRelationshipFilters({
		collection: global,
		data: validationData,
		fullData: { ...(existing ?? {}), ...validationData },
		operation: 'update',
		db,
		req: options.req,
	});
	if (relationshipErrors.length > 0) throw new ValidationError(relationshipErrors);
	const uploadErrors = await validateUploadReferences({
		collection: global,
		data: validationData,
		fullData: { ...(existing ?? {}), ...validationData },
		operation: 'update',
		user: options.user,
		context,
		flexicms,
		overrideAccess: override,
		req: options.req,
	});
	if (uploadErrors.length > 0) throw new ValidationError(uploadErrors);

	const invalid = await findInvalidRelations(global, validationData, db);
	if (invalid.length > 0) throw new APIError(invalidRelationsMessage(invalid), 400);

	const changeArgs = globalHookArgs(ctx, {
		operation: 'update',
		data,
		...(existing ? { originalDoc: existing } : {}),
	});
	await runGlobalTransform(global.hooks?.beforeChange, changeArgs, 'data');
	data = changeArgs.data;
	normalizeArrayFieldValues(global.fields, data, config);
	ensureRowIds(global.fields, data, config);

	await applyStatusAllLocales(global, 'global', data, rawExisting ?? undefined, options, config, localization);
	// localization/spec R6.4/R6.5 + versions V4.5: `_status: 'published'`, un
	// mapa por locale (publicar/despublicar todos los locales, `locale: 'all'`)
	// o los flags all-locales expresan intención de status y persisten en la
	// fila principal; el `_status: 'draft'` del guardado draft/autosave es el
	// default del borrador, no una despublicación (antes cualquier `_status`
	// contaba como intent y el autosave del Admin despublicaba el locale activo
	// del global en cada guardado).
	const statusIntent = options.publishAllLocales === true
		|| options.unpublishAllLocales === true
		|| (Object.hasOwn(data, '_status')
			&& (typeof data._status !== 'string' || data._status === 'published'));
	// localization/spec R7.5: el patch se envuelve bajo el locale activo sin
	// pisar los demás locales del raw existente.
	const persistData = mergeLocalizedWrite(global, rawExisting ?? undefined, data, localization, config);
	const persistGlobal = async (db: DatabaseAdapter) => {
		const saveDraftOnly = draftMode.isDraft && !statusIntent;
		let persisted = saveDraftOnly
			? { ...(rawExisting ?? { globalType: global.slug }), ...persistData, globalType: global.slug, updatedAt: new Date() }
			: mainExisting?.id
				? await db.update(global.slug, mainExisting.id as string | number, persistData)
				: null;
		if (!persisted) {
			persisted = await db.create(global.slug, { ...persistData, globalType: global.slug });
		}
		normalizeArrayFieldValues(global.fields, persisted, config);
		const savedVersion = await saveVersionSnapshot({
			db,
			config,
			owner: global,
			scope: 'global',
			snapshot: persisted,
			user: options.user,
			autosave: saveDraftOnly && draftMode.autosave,
			autosaveRevision: saveDraftOnly && draftMode.autosave ? options.autosaveRevision : undefined,
		});
		return saveDraftOnly && draftMode.autosave
			? snapshotFromVersionRecord(savedVersion, persisted)
			: persisted;
	};
	// transactions R2.2: la ventana cubre el persist y los hooks `afterChange`.
	const windowed = await runWriteTransaction(
		config,
		{ reqs: [options.req, ctx.req], disableTransaction: options.disableTransaction },
		async (tx) => {
			const doc = await persistGlobal(tx);
			// El doc de `afterChange` y de la respuesta se devuelve al locale activo.
			const docView = resolveLocalizedDoc(global, doc, localization, config);
			const changeOut = globalHookArgs(ctx, {
				operation: 'update',
				data,
				doc: docView,
				...(existing ? { previousDoc: existing } : {}),
			});
			await runGlobalTransform(global.hooks?.afterChange, changeOut, 'doc');
			await runFieldHooks('afterChange', {
				fields: global.fields,
				data: changeOut.doc as Record<string, unknown>,
				config,
				context: ctx.context,
				operation: 'update',
				global,
				...(existing
					? { previousDoc: existing as Record<string, unknown>, previousSiblingDoc: existing as Record<string, unknown> }
					: {}),
				user: options.user ?? null,
				overrideAccess: override,
				flexicms,
			});
			return changeOut.doc as Document;
		},
	);
	let out = windowed;
	if (options.depth !== undefined && options.depth > 0) {
		const [populated] = await populate(global, [out], options.depth, {
			canRead: populateReadAccess(flexicms, options.user, context, options.overrideAccess),
			localization,
		}, db, config);
		out = populated ?? out;
	}
	[out] = await finalDocs([out], global, options.showHiddenFields);
	if (!override) {
		[out] = await stripFieldAccess({ owner: global, req: accessReq, docs: [out] });
	}
	return out;
}
