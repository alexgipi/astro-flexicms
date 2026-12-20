import type { APIRoute } from 'astro';
import flexicmsConfig from '@flexicms/config';
import { buildAccessRequest, resolveAccess } from '@flexicms/core/access';
import { buildFormMeta } from '@flexicms/core/admin/form-meta';
import { buildJoinCreatePrefill } from '@flexicms/core/admin/join-create-prefill';
import { jsonError } from '@flexicms/core/api/errors';
import { createHookContext } from '@flexicms/core/hooks/context';
import { addUploadURL, adminThumbnailURL } from '@flexicms/core/uploads/runtime';
import { stripHiddenFields } from '@flexicms/core/auth/fields';
import { getDb } from '@flexicms/core/collections';
import { getCollection as getRawCollection, getGlobal, findFieldByPath } from '@flexicms/core/flexi/config-helpers';
import type { Collection, CollectionField } from '@flexicms/core/flexi/types';
import type { Where } from '@flexicms/db';
import { getFlexicms } from '@flexicms/core/local-api';
import { getDefaultCollectionLabels } from '@flexicms/core/flexi/labels';
import { handleLocalError } from '@flexicms/core/local-api/errors';
import { resolveJoins } from '@flexicms/core/local-api/operations';
import { populate } from '@flexicms/core/populate';
import { slugAutogenDefaults } from '@flexicms/core/slug';
import { composeVariantTitle, loadVariantOptionGroups, type VariantOptionGroupsBootstrap } from '@flexicms/core/commerce/variant-option-groups';
import { relationshipID, relationshipIDs } from '@flexicms/core/commerce/product-variations';
import { injectDraftStatusField, isPublishedForLocale } from '@flexicms/core/versions/status';
import { normalizeVersionsConfig } from '@flexicms/core/versions/config';
import type { RelatedFormResponse, FormDrawerRequest } from '@flexicms/core/admin/form-drawer';
import { statusFromCookie } from '../../../lib/admin-status-locale';

export const prerender = false;

const json = (data: unknown, status = 200): Response => new Response(JSON.stringify(data), {
	status,
	headers: { 'Content-Type': 'application/json' },
});

type RecordValue = Record<string, unknown>;

function record(value: unknown): RecordValue | undefined {
	return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : undefined;
}

function atPath(value: unknown, path: string): unknown {
	return path.split('.').filter(Boolean).reduce<unknown>((current, part) => {
		if (!current || typeof current !== 'object' || Array.isArray(current)) return undefined;
		return (current as RecordValue)[part];
	}, value);
}

function idOf(value: unknown): string | undefined {
	if (value === null || value === undefined || value === '') return undefined;
	if (typeof value === 'string' || typeof value === 'number') return String(value);
	if (typeof value === 'object' && !Array.isArray(value)) {
		const id = (value as RecordValue).id;
		return id === null || id === undefined || id === '' ? undefined : String(id);
	}
	return undefined;
}

function relationTargets(field: CollectionField): string[] {
	return Array.isArray(field.relationTo)
		? field.relationTo.filter((value): value is string => typeof value === 'string')
		: typeof field.relationTo === 'string' ? [field.relationTo] : [];
}

async function resolveJoinOwner(
	owner: Collection,
	parentId: string,
	user: RecordValue | null,
	context: ReturnType<typeof createHookContext>,
): Promise<RecordValue | null> {
	const versions = normalizeVersionsConfig(owner, 'collection');
	const doc = await getFlexicms().findByID({
		collection: owner.slug,
		id: parentId,
		...(versions.drafts.enabled ? { draft: true } : {}),
		depth: 0,
		joins: false,
		overrideAccess: false,
		user,
		context,
	});
	return doc ? doc as RecordValue : null;
}

async function targetIsJoinChild(
	owner: Collection,
	join: CollectionField & { collection?: string; on?: string; where?: RecordValue },
	parent: RecordValue,
	targetId: string,
	user: RecordValue | null,
	context: ReturnType<typeof createHookContext>,
): Promise<boolean> {
	if (!join.collection || !join.on || !parent.id) return false;
	const target = getRawCollection(flexicmsConfig, join.collection);
	if (!target) return false;
	const onPath = join.on.split('.');
	const onField = findFieldByPath(target.fields, onPath);
	if (!onField || (onField.type !== 'relationship' && onField.type !== 'upload')) return false;
	const topLevelOn = onPath[0];
	const operation = onField.hasMany ? 'contains' : 'equals';
	const where: Where = {
		and: [
			{ [topLevelOn]: { [operation]: String(parent.id) } } as Where,
			{ id: { equals: targetId } },
		],
	};
	try {
		const result = await getFlexicms().find({
			collection: target.slug,
			where,
			limit: 1,
			pagination: false,
			depth: 0,
			overrideAccess: false,
			user,
			context,
		});
		const matched = result.docs[0] as RecordValue | undefined;
		if (!matched) return false;
		const value = atPath(matched, join.on);
		const values = Array.isArray(value) ? value : [value];
		const allowedTargets = relationTargets(onField);
		return values.some((raw) => {
			if (Array.isArray(onField.relationTo)) {
				const ref = record(raw);
				return Boolean(ref && ref.relationTo === owner.slug && idOf(ref.value) === String(parent.id));
			}
			return allowedTargets.includes(owner.slug) && idOf(raw) === String(parent.id);
		});
	} catch {
		return false;
	}
}

function parseRequest(body: unknown): FormDrawerRequest | null {
	const input = record(body);
	if (!input) return null;
	const ownerCollection = typeof input.ownerCollection === 'string' ? input.ownerCollection : undefined;
	const ownerGlobal = typeof input.ownerGlobal === 'string' ? input.ownerGlobal : undefined;
	const fieldPath = typeof input.fieldPath === 'string' ? input.fieldPath : '';
	const targetCollection = typeof input.targetCollection === 'string' ? input.targetCollection : '';
	const targetId = typeof input.targetId === 'string' ? input.targetId : undefined;
	if (Boolean(ownerCollection) === Boolean(ownerGlobal) || !fieldPath || !targetCollection) return null;
	if (input.ownerMode !== 'create' && input.ownerMode !== 'edit') return null;
	if (input.fieldType !== 'relationship' && input.fieldType !== 'join' && input.fieldType !== 'upload') return null;
	if (input.action !== 'create' && input.action !== 'edit') return null;
	if (input.action === 'edit' && !targetId) return null;
	return {
		...(ownerCollection ? { ownerCollection } : {}),
		...(ownerGlobal ? { ownerGlobal } : {}),
		...(typeof input.ownerId === 'string' ? { ownerId: input.ownerId } : {}),
		ownerMode: input.ownerMode,
		fieldPath,
		fieldType: input.fieldType,
		targetCollection,
		action: input.action,
		...(targetId ? { targetId } : {}),
		data: record(input.data) ?? {},
		siblingData: record(input.siblingData) ?? {},
	};
}

async function joinPermissions(body: RecordValue, user: RecordValue | null): Promise<Response> {
	const ownerSlug = typeof body.ownerCollection === 'string' ? body.ownerCollection : '';
	const parentId = typeof body.ownerId === 'string' ? body.ownerId : '';
	const fieldPath = typeof body.fieldPath === 'string' ? body.fieldPath : '';
	const targetSlug = typeof body.targetCollection === 'string' ? body.targetCollection : '';
	const ids = Array.isArray(body.targetIds) ? [...new Set(body.targetIds.filter((id): id is string => typeof id === 'string'))] : [];
	if (!ownerSlug || !parentId || !fieldPath || !targetSlug) return jsonError('Contexto del Join inválido', 400);
	const owner = getRawCollection(flexicmsConfig, ownerSlug);
	const target = getRawCollection(flexicmsConfig, targetSlug);
	if (!owner || !target) return jsonError('No se encontró la colección del Join', 404);
	const field = findFieldByPath(owner.fields, fieldPath.split('.'));
	if (!field || field.type !== 'join' || field.collection !== targetSlug) return jsonError('El campo no apunta a esta colección', 400);
	const join = field as CollectionField & { collection?: string; on?: string; where?: RecordValue; admin?: { allowCreate?: boolean } };
	const context = createHookContext();
	const flexicms = getFlexicms();
	const parent = await resolveJoinOwner(owner, parentId, user, context);
	if (!parent) return jsonError('No se encontró el documento padre del Join', 404);
	const ownerReq = buildAccessRequest(owner, user, flexicmsConfig, context, flexicms);
	const fieldUpdate = await resolveAccess({
		owner: field,
		operation: 'update',
		req: ownerReq,
		siblingData: record(body.siblingData),
		doc: parent,
		id: parentId,
	});
	if (fieldUpdate !== true) return json({ editableIds: [], canCreate: false });
	const targetReq = buildAccessRequest(target, user, flexicmsConfig, context, flexicms);
	const createAccess = join.admin?.allowCreate !== false
		? await resolveAccess({ owner: target, operation: 'create', req: targetReq })
		: false;
	const editableIds: string[] = [];
	for (const id of ids) {
		if (!(await targetIsJoinChild(owner, join, parent, id, user, context))) continue;
		const doc = await flexicms.findByID({ collection: targetSlug, id, depth: 0, overrideAccess: false, user, context });
		if (!doc) continue;
		const access = await resolveAccess({ owner: target, operation: 'update', req: targetReq, id, doc });
		if (access === true) editableIds.push(id);
	}
	return json({ editableIds, canCreate: createAccess === true });
}

export const POST: APIRoute = async ({ request, locals, cookies }) => {
	let rawBody: unknown;
	try {
		rawBody = await request.json();
	} catch {
		return jsonError('Invalid JSON body', 400);
	}
	const bodyRecord = record(rawBody);
	if (bodyRecord?.intent === 'joinPermissions') return joinPermissions(bodyRecord, locals.user ?? null);
	const input = parseRequest(rawBody);
	if (!input) return jsonError('Contexto de formulario relacionado inválido', 400);

	const owner = input.ownerCollection
		? getRawCollection(flexicmsConfig, input.ownerCollection)
		: getGlobal(flexicmsConfig, input.ownerGlobal ?? '');
	if (!owner) return jsonError('No se encontró el formulario de origen', 404);
	const ownerField = findFieldByPath(owner.fields, input.fieldPath.split('.'));
	if (!ownerField || ownerField.type !== input.fieldType) {
		return jsonError('El campo de origen no permite abrir este formulario relacionado', 400);
	}

	const target = getRawCollection(flexicmsConfig, input.targetCollection);
	if (!target) return jsonError('No se encontró la colección relacionada', 404);
	const user = locals.user ?? null;
	const context = createHookContext();
	const flexicms = getFlexicms();
	const derivedOwnerMode = input.ownerId || input.ownerGlobal ? 'edit' : 'create';
	if (input.ownerMode !== derivedOwnerMode) return jsonError('La operación no coincide con el formulario de origen', 400);
	const ownerOperation = derivedOwnerMode === 'create' ? 'create' : 'update';
	const ownerReq = buildAccessRequest(owner, user, flexicmsConfig, context, flexicms);
	let ownerDoc: RecordValue | undefined;
	if (input.ownerCollection && input.ownerId) {
		const ownerVersions = normalizeVersionsConfig(owner as Collection, 'collection');
		try {
			const loaded = await flexicms.findByID({
				collection: input.ownerCollection,
				id: input.ownerId,
				...(ownerVersions.drafts.enabled ? { draft: true } : {}),
				depth: 0,
				joins: false,
				overrideAccess: false,
				user,
				context,
			});
			if (loaded) ownerDoc = loaded as RecordValue;
		} catch {
			return jsonError('No se pudo validar el documento de origen', 404);
		}
		if (!ownerDoc) return jsonError('No se encontró el documento de origen', 404);
	} else if (input.ownerGlobal) {
		const globalVersions = normalizeVersionsConfig(owner, 'global');
		try {
			const loaded = await flexicms.findGlobal({
				slug: input.ownerGlobal,
				...(globalVersions.drafts.enabled ? { draft: true } : {}),
				user,
				overrideAccess: false,
				context,
			});
			if (loaded) ownerDoc = loaded as RecordValue;
		} catch {
			return jsonError('No se pudo validar el global de origen', 404);
		}
		if (!ownerDoc) return jsonError('No se encontró el global de origen', 404);
	}
	const ownerFieldAccess = await resolveAccess({
		owner: ownerField,
		operation: ownerOperation,
		req: ownerReq,
		siblingData: input.siblingData,
		doc: ownerDoc,
		id: ownerDoc?.id as string | number | undefined,
	});
	if (ownerFieldAccess !== true) return jsonError('No tienes permiso para usar este campo relacionado', 403);

	let initial: RecordValue | null = null;
	let joinOwner: RecordValue | null = null;
	let joinField: (CollectionField & { collection?: string; on?: string; where?: RecordValue }) | undefined;
	if (input.fieldType === 'relationship') {
		const allowedTargets = relationTargets(ownerField);
		if (!allowedTargets.includes(target.slug)) return jsonError('La colección no está permitida para este Relationship', 400);
	} else if (input.fieldType === 'upload') {
		const allowedTargets = relationTargets(ownerField);
		if (!allowedTargets.includes(target.slug)) return jsonError('La colección no está permitida para este Upload', 400);
		if (!target.upload) return jsonError('La colección destino no tiene uploads habilitados', 400);
	} else {
		if (!input.ownerCollection || input.ownerMode !== 'edit' || !input.ownerId || !('slug' in owner)) {
			return jsonError('El formulario Join requiere un documento padre persistido', 400);
		}
		joinField = ownerField as CollectionField & { collection?: string; on?: string; where?: RecordValue };
		if (joinField.collection !== target.slug || joinField.admin?.allowCreate === false && input.action === 'create') {
			return jsonError('La colección no está permitida para este Join', 400);
		}
		joinOwner = await resolveJoinOwner(owner as Collection, input.ownerId, user, context);
		if (!joinOwner) return jsonError('No se encontró el documento padre del Join', 404);
		if (input.action === 'create') {
			initial = buildJoinCreatePrefill({
				parentCollection: owner as Collection,
				targetCollection: target,
				joinPath: input.fieldPath,
				parentDoc: joinOwner,
			}) as RecordValue | null;
			if (!initial) return jsonError('No se pudo validar el prefill del Join', 400);
		} else if (!input.targetId || !(await targetIsJoinChild(owner as Collection, joinField, joinOwner, input.targetId, user, context))) {
			return jsonError('El documento no pertenece a este Join', 404);
		}
	}

	const versionsConfig = normalizeVersionsConfig(target, 'collection');
	const draftsEnabled = versionsConfig.drafts.enabled;
	const autosaveOptions = {
		...versionsConfig.drafts.autosave,
		enabled: versionsConfig.drafts.autosave.enabled && !target.upload,
	};
	const targetReq = buildAccessRequest(target, user, flexicmsConfig, context, flexicms);
	// Draft-primero (parity Create New): con drafts habilitados, abrir el drawer
	// de creación crea el draft directamente (con el prefill del Join) y abre
	// el editor; si la creación falla por validación, cae al create-form.
	let operationMode: 'create' | 'edit' = input.action;
	let operationTargetId = input.targetId;
	if (input.action === 'create' && draftsEnabled && !target.upload) {
		const createAccess = await resolveAccess({ owner: target, operation: 'create', req: targetReq });
		if (createAccess === true) {
			try {
				const created = await flexicms.create({
					collection: target.slug,
					data: { ...(initial ?? {}), _status: 'draft' },
					draft: true,
					depth: 0,
					user,
					overrideAccess: false,
					req: request,
					context,
				});
				operationTargetId = String(created.id);
				operationMode = 'edit';
			} catch {
				// La creación del draft requiere más datos (validaciones del form
				// completo): se muestra el create-form.
			}
		}
	}
	const targetMetaBase: Omit<RelatedFormResponse, 'fields' | 'initial' | 'upload' | 'isAuth' | 'verifyEnabled'> = {
		slug: target.slug,
		label: target.labels?.singular ?? getDefaultCollectionLabels(target.slug).singular,
		pluralLabel: target.labels?.plural ?? getDefaultCollectionLabels(target.slug).plural,
		mode: operationMode,
		...(target.admin?.useAsTitle ? { useAsTitle: target.admin.useAsTitle } : {}),
		canSave: false,
		canDelete: false,
		canDuplicate: false,
		versionsHref: null,
		versionsCount: 0,
		draftsEnabled,
		draftsValidate: versionsConfig.drafts.validate,
		autosaveOptions,
		revertVersionId: null,
		generate: {},
	};

	try {
		if (operationMode === 'create') {
			const createAccess = await resolveAccess({ owner: target, operation: 'create', req: targetReq });
			if (createAccess !== true) return jsonError('No tienes permiso para crear en esta colección', 403);
			let variantOptionsInitial: VariantOptionGroupsBootstrap | null = null;
			if (target.slug === 'variants' && initial) {
				const productID = relationshipID(initial.product);
				if (productID) {
					const loaded = await loadVariantOptionGroups({ flexicms, productID, user, context, req: request });
					if (loaded.productTitle) {
						variantOptionsInitial = { productID, ...loaded };
						initial = { ...initial, title: composeVariantTitle(loaded.productTitle, loaded.groups, []) };
					}
				}
			}
			const formMeta = await buildFormMeta({ collection: target, user, config: flexicmsConfig, mode: 'create' });
			const response: RelatedFormResponse = {
				...targetMetaBase,
				mode: 'create',
				fields: formMeta.fields,
				initial,
				upload: formMeta.upload ?? null,
				isAuth: formMeta.isAuth,
				verifyEnabled: formMeta.verifyEnabled,
				canSave: true,
				...(variantOptionsInitial ? { variantOptionsInitial } : {}),
			};
			return json(response);
		}

		const targetId = operationTargetId as string;
		const persistedDoc = await flexicms.findByID({
			collection: target.slug,
			id: targetId,
			depth: 0,
			joins: false,
			draft: false,
			user,
			overrideAccess: false,
			context,
		});
		if (!persistedDoc) return jsonError('Documento relacionado no encontrado', 404);
		const activeDoc = draftsEnabled
			? await flexicms.findByID({
				collection: target.slug,
				id: targetId,
				draft: true,
				depth: 0,
				joins: false,
				user,
				overrideAccess: false,
				context,
			}) ?? persistedDoc
			: persistedDoc;
		const [updateAccess, deleteAccess, createAccess] = await Promise.all([
			resolveAccess({ owner: target, operation: 'update', req: targetReq, id: targetId, doc: persistedDoc }),
			resolveAccess({ owner: target, operation: 'delete', req: targetReq, id: targetId, doc: persistedDoc }),
			resolveAccess({ owner: target, operation: 'create', req: targetReq }),
		]);
		if (updateAccess !== true) return jsonError('No tienes permiso para editar este documento', 403);

		const [populatedDoc] = await populate(target, [activeDoc as RecordValue], flexicmsConfig.defaultDepth ?? 2, {
			canRead: async (relatedCollection, relatedId) => {
				const req = buildAccessRequest(relatedCollection, user, flexicmsConfig, context, flexicms);
				const access = await resolveAccess({ owner: relatedCollection, operation: 'read', req, id: relatedId });
				return access === true ? {} : access;
			},
		}, getDb(), flexicmsConfig);
		const [resolvedDoc] = await resolveJoins(flexicms, target, [populatedDoc ?? activeDoc as RecordValue], {
			user,
			context,
			overrideAccess: false,
			depth: 1,
		});
		const doc = resolvedDoc;
		const formMeta = await buildFormMeta({
			collection: injectDraftStatusField(target, 'collection', flexicmsConfig),
			user,
			config: flexicmsConfig,
			mode: 'edit',
			doc,
		});
		const safeDoc = stripHiddenFields([await addUploadURL(target, doc, flexicmsConfig)], target)[0] ?? {};
		const thumbnailURL = await adminThumbnailURL(target, doc, flexicmsConfig);
		if (thumbnailURL) safeDoc.thumbnailURL = thumbnailURL;
		let variantOptionsInitial: VariantOptionGroupsBootstrap | null = null;
		const productID = target.slug === 'variants' ? relationshipID(doc.product) : null;
		if (productID) {
			const loaded = await loadVariantOptionGroups({ flexicms, productID, user, context, req: request });
			if (loaded.productTitle) {
				variantOptionsInitial = { productID, ...loaded };
				safeDoc.product = { id: productID, title: loaded.productTitle };
				safeDoc.title = composeVariantTitle(loaded.productTitle, loaded.groups, relationshipIDs(doc.options));
			}
		}
		let versionsHref: string | null = null;
		let versionsCount = 0;
		let revertVersionId: string | null = null;
		if (versionsConfig.enabled && await resolveAccess({ owner: target, operation: 'readVersions', req: targetReq }) !== false) {
			versionsHref = `/admin/c/${target.slug}/${encodeURIComponent(targetId)}/versions`;
			try {
				const history = await flexicms.findVersions({
					collection: target.slug,
					where: { parent: { equals: targetId } },
					limit: 1000,
					sort: [{ field: 'updatedAt', direction: 'desc' }, { field: 'createdAt', direction: 'desc' }],
					user,
					overrideAccess: false,
				});
				versionsCount = history.totalDocs;
				const statusLocale = statusFromCookie(cookies, flexicmsConfig);
				if (draftsEnabled && isPublishedForLocale(persistedDoc._status, statusLocale)) {
					revertVersionId = history.docs.find((version) => !version.autosave && isPublishedForLocale(version.version._status, statusLocale))?.id ?? null;
				}
			} catch {
				// Mantener el editor disponible aunque falle la consulta del historial.
			}
		}
		const response: RelatedFormResponse = {
			...targetMetaBase,
			mode: 'edit',
			fields: formMeta.fields,
			initial: safeDoc,
			upload: formMeta.upload ?? null,
			isAuth: formMeta.isAuth,
			verifyEnabled: formMeta.verifyEnabled,
			canSave: true,
			canDelete: deleteAccess === true,
			canDuplicate: createAccess === true,
			versionsHref,
			versionsCount,
			revertVersionId,
			generate: slugAutogenDefaults(target, doc),
			...(variantOptionsInitial ? { variantOptionsInitial } : {}),
		};
		return json(response);
	} catch (error) {
		return handleLocalError({ error, config: flexicmsConfig, collection: target, user, context, flexicms });
	}
};
