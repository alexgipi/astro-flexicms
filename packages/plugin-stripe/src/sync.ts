import { createHash, randomUUID } from 'node:crypto';

import type Stripe from 'stripe';

import type { Collection, CollectionField, CollectionHookArgs } from '../../../src/lib/flexi/types';
import { resolveAuthFields } from '../../../src/lib/auth/fields';
import { flattenContainerFields } from '../../../src/lib/layout';
import { resolveStripeMethod } from './stripe-api';

export type StripeSyncResourceType = 'customers' | 'products';

export interface StripeSyncFieldMapping {
	/** FlexiCMS field path; paths may descend through groups and named tabs. */
	fieldPath: string;
	/** Stripe property path. */
	stripeProperty: string;
}

export interface StripeSyncConfig {
	collection: string;
	stripeResourceType: StripeSyncResourceType;
	fields: StripeSyncFieldMapping[];
	/** Webhook-derived writes respect collection/field access unless this is explicitly true. */
	overrideAccess?: boolean;
}

export interface StripeSyncPluginSettings {
	logs: boolean;
	isTestKey: boolean;
}

export const STRIPE_SYNC_CONTEXT_KEY = 'flexicms:stripe-sync-origin';

interface StripeSyncOrigin {
	stripeID?: string;
}

export function validateStripeSyncConfig(
	collections: readonly Collection[],
	syncConfigs: readonly StripeSyncConfig[],
): void {
	const seenCollections = new Set<string>();
	for (const sync of syncConfigs) {
		if (!sync || typeof sync !== 'object' || typeof sync.collection !== 'string' || !sync.collection.trim()) {
			throw new Error('[flexicms:plugin-stripe] sync.collection debe ser un slug no vacío');
		}
		if (seenCollections.has(sync.collection)) {
			throw new Error(`[flexicms:plugin-stripe] Sync duplicado para la colección '${sync.collection}'`);
		}
		seenCollections.add(sync.collection);

		const collection = collections.find(({ slug }) => slug === sync.collection);
		if (!collection) {
			throw new Error(`[flexicms:plugin-stripe] La colección configurada para sync no existe: '${sync.collection}'`);
		}
		if (sync.stripeResourceType !== 'customers' && sync.stripeResourceType !== 'products') {
			throw new Error(`[flexicms:plugin-stripe] stripeResourceType no soportado en '${sync.collection}'`);
		}
		if (!Array.isArray(sync.fields) || sync.fields.length === 0) {
			throw new Error(`[flexicms:plugin-stripe] sync.fields debe contener mappings para '${sync.collection}'`);
		}
		if (sync.overrideAccess !== undefined && typeof sync.overrideAccess !== 'boolean') {
			throw new Error(`[flexicms:plugin-stripe] sync.overrideAccess debe ser boolean en '${sync.collection}'`);
		}

		const fieldPaths = new Set<string>();
		const stripePaths = new Set<string>();
		for (const mapping of sync.fields) {
			if (!mapping || typeof mapping !== 'object' || !isSafePath(mapping.fieldPath) || !isSafePath(mapping.stripeProperty)) {
				throw new Error(`[flexicms:plugin-stripe] Mapping inválido en sync para '${sync.collection}'`);
			}
			if (!fieldPaths.has(mapping.fieldPath) && !hasFieldPath(resolveAuthFields(collection), mapping.fieldPath)) {
				throw new Error(`[flexicms:plugin-stripe] El fieldPath '${mapping.fieldPath}' no existe en '${sync.collection}'`);
			}
			if (fieldPaths.has(mapping.fieldPath) || stripePaths.has(mapping.stripeProperty)) {
				throw new Error(`[flexicms:plugin-stripe] Mapping duplicado en sync para '${sync.collection}'`);
			}
			fieldPaths.add(mapping.fieldPath);
			stripePaths.add(mapping.stripeProperty);
		}

		const existingNames = new Set(flattenContainerFields(resolveAuthFields(collection)).map(({ name }) => name));
		for (const managedName of ['stripeID', 'skipSync', 'stripeDashboardLink']) {
			if (existingNames.has(managedName)) {
				throw new Error(`[flexicms:plugin-stripe] '${sync.collection}' ya contiene el campo gestionado '${managedName}'`);
			}
		}
		if (collection.auth && !sync.fields.some(({ fieldPath, stripeProperty }) => fieldPath === 'email' && stripeProperty === 'email')) {
			throw new Error(`[flexicms:plugin-stripe] Sync de colección auth '${sync.collection}' requiere mapear email ↔ email`);
		}
	}
}

export function stripeManagedFields(
	sync: StripeSyncConfig,
	settings: StripeSyncPluginSettings,
): CollectionField[] {
	const readOnlyAccess = { create: () => false, update: () => false };
	const envPath = settings.isTestKey ? 'test/' : '';
	return [
		{
			name: 'stripeID',
			type: 'text',
			label: 'Stripe ID',
			writeProtected: true,
			saveToJWT: true,
			access: readOnlyAccess,
			admin: { readOnly: true },
			hooks: { beforeDuplicate: [() => null] },
		},
		{
			name: 'skipSync',
			type: 'checkbox',
			label: 'Skip Stripe Sync',
			defaultValue: false,
			writeProtected: true,
			access: readOnlyAccess,
			admin: { readOnly: true },
			hooks: { beforeDuplicate: [() => false] },
		},
		{
			type: 'ui',
			name: 'stripeDashboardLink',
			label: 'Stripe',
			admin: {
				link: {
					valuePath: 'stripeID',
					hrefPrefix: `https://dashboard.stripe.com/${envPath}${sync.stripeResourceType}/`,
					label: 'Ver en Stripe',
				},
			},
		},
	];
}

export function createStripeSyncHooks(args: {
	sync: StripeSyncConfig;
	stripe: Stripe;
	settings: StripeSyncPluginSettings;
}) {
	const { sync, stripe, settings } = args;
	const syncFromFlexi = async (hookArgs: CollectionHookArgs) => {
		const data = { ...(hookArgs.data ?? {}) };
		const origin = getStripeSyncOrigin(hookArgs.context);
		if (origin) {
			if (origin.stripeID) data.stripeID = origin.stripeID;
			data.skipSync = false;
			return data;
		}

		if (hookArgs.operation !== 'create' && hookArgs.operation !== 'update') return data;
		const originalDoc = hookArgs.originalDoc ?? {};
		const existingStripeID = readPath(data, 'stripeID') ?? readPath(originalDoc, 'stripeID');
		const resource = sync.stripeResourceType;

		try {
			if (hookArgs.operation === 'update' && typeof existingStripeID === 'string' && existingStripeID) {
				const fields = mapFields(data, sync.fields, 'flexicms-to-stripe');
				if (Object.keys(fields).length > 0) {
					await callStripeMethod(stripe, `${resource}.update`, [existingStripeID, fields]);
					logSync(settings, `Updated ${resource} resource for ${sync.collection}`);
				}
				data.skipSync = false;
				return data;
			}

			const source = hookArgs.operation === 'update' ? { ...originalDoc, ...data } : data;
			const fields = mapFields(source, sync.fields, 'flexicms-to-stripe');
			if (Object.keys(fields).length === 0) {
				throw new Error('No mapped fields are present');
			}
			const localID = requireLocalID(source.id ?? originalDoc.id);
			const created = await callStripeMethod(stripe, `${resource}.create`, [fields, {
				idempotencyKey: makeIdempotencyKey(sync.collection, localID),
			}]);
			const stripeID = getRemoteID(created);
			data.stripeID = stripeID;
			data.skipSync = false;
			logSync(settings, `Created ${resource} resource for ${sync.collection}`);
			return data;
		} catch {
			logSync(settings, `Stripe sync failed for ${sync.collection}`);
			throw new Error(`[flexicms:plugin-stripe] No se pudo sincronizar '${sync.collection}' con Stripe`);
		}
	};

	const syncToStripe = async (hookArgs: CollectionHookArgs) => {
		if (hookArgs.operation !== 'delete') return;
		if (getStripeSyncOrigin(hookArgs.context)) return;
		const stripeID = readPath(hookArgs.doc ?? {}, 'stripeID');
		if (typeof stripeID !== 'string' || stripeID.length === 0) return;
		try {
			await callStripeMethod(stripe, `${sync.stripeResourceType}.del`, [stripeID]);
			logSync(settings, `Deleted ${sync.stripeResourceType} resource for ${sync.collection}`);
		} catch {
			logSync(settings, `Stripe delete failed for ${sync.collection}`);
			throw new Error(`[flexicms:plugin-stripe] No se pudo eliminar '${sync.collection}' en Stripe`);
		}
	};

	const syncDuplicate = async (hookArgs: CollectionHookArgs) => {
		if (hookArgs.operation !== 'duplicate' || !hookArgs.doc || !hookArgs.req?.flexicms) return hookArgs.doc;
		const document = hookArgs.doc;
		if (typeof document.stripeID === 'string' && document.stripeID) return document;
		try {
			const fields = mapFields(document, sync.fields, 'flexicms-to-stripe');
			if (Object.keys(fields).length === 0) return document;
			const localID = requireLocalID(document.id);
			const created = await callStripeMethod(stripe, `${sync.stripeResourceType}.create`, [fields, {
				idempotencyKey: makeIdempotencyKey(sync.collection, localID),
			}]);
			const stripeID = getRemoteID(created);
			// `duplicate` has no collection beforeChange phase in the Local API. Persist only
			// the generated, write-protected integration fields through the adapter so the
			// user's CRUD hooks are not run a second time.
			const updated = await hookArgs.req.flexicms.config.db.update(sync.collection, localID, {
				stripeID,
				skipSync: false,
			});
			if (!updated) throw new Error('Duplicated document disappeared before Stripe linking');
			logSync(settings, `Created ${sync.stripeResourceType} resource for duplicate in ${sync.collection}`);
			return updated;
		} catch {
			logSync(settings, `Stripe sync failed for duplicate in ${sync.collection}`);
			throw new Error(`[flexicms:plugin-stripe] No se pudo sincronizar el duplicado de '${sync.collection}' con Stripe`);
		}
	};

	return {
		beforeChange: [syncFromFlexi],
		afterChange: [syncDuplicate],
		afterDelete: [syncToStripe],
	};
}

export async function handleStripeSyncWebhook(args: {
	event: Stripe.Event;
	flexicms: NonNullable<CollectionHookArgs['req']>['flexicms'];
	syncConfigs: readonly StripeSyncConfig[];
	settings: StripeSyncPluginSettings;
}): Promise<void> {
	const { event, flexicms, syncConfigs, settings } = args;
	if (!flexicms || syncConfigs.length === 0) return;
	const [eventResource, action] = event.type.split('.');
	if (action !== 'created' && action !== 'updated' && action !== 'deleted') return;
	const sync = syncConfigs.find(({ stripeResourceType }) => singularResource(stripeResourceType) === eventResource);
	if (!sync) return;
	const stripeDocument = event.data.object as unknown as Record<string, unknown>;
	if (stripeDocument.object !== eventResource) return;
	const stripeID = getRemoteID(stripeDocument);
	const overrideAccess = sync.overrideAccess === true;
	const context = withStripeSyncOrigin(undefined, stripeID);

	try {
		const search = await flexicms.find({
			collection: sync.collection,
			where: { stripeID: { equals: stripeID } },
			limit: 1,
			pagination: false,
			overrideAccess,
			context,
		});
		const existing = search.docs[0];

		if (action === 'deleted') {
			if (existing) {
				await flexicms.delete({ collection: sync.collection, id: existing.id as string, overrideAccess, context });
				logSync(settings, `Removed ${sync.collection} document for deleted ${eventResource}`);
			}
			return;
		}

		const data = mapFields(stripeDocument, sync.fields, 'stripe-to-flexicms');
		data.stripeID = stripeID;
		data.skipSync = true;
		if (existing) {
			await flexicms.update({ collection: sync.collection, id: existing.id as string, data, overrideAccess, context });
			logSync(settings, `Updated ${sync.collection} from ${event.type} event`);
			return;
		}

		const collection = flexicms.config.collections.find(({ slug }) => slug === sync.collection);
		if (collection?.auth) {
			const email = data.email;
			if (typeof email !== 'string' || email.trim() === '') {
				logSync(settings, `Skipped customer sync for auth collection '${sync.collection}': email is missing`);
				return;
			}
			const byEmail = await flexicms.find({
				collection: sync.collection,
				where: { email: { equals: email } },
				limit: 1,
				pagination: false,
				overrideAccess,
				context,
			});
			const existingByEmail = byEmail.docs[0];
			if (existingByEmail) {
				await flexicms.update({ collection: sync.collection, id: existingByEmail.id as string, data, overrideAccess, context });
				logSync(settings, `Linked a Stripe customer to an existing auth document in ${sync.collection}`);
				return;
			}
			data.password = randomUUID() + randomUUID();
		}

		await flexicms.create({
			collection: sync.collection,
			data,
			overrideAccess,
			context,
			...(collection?.auth ? { disableVerificationEmail: true } : {}),
		});
		logSync(settings, `Created ${sync.collection} from ${event.type} event`);
	} catch {
		logSync(settings, `Incoming Stripe sync failed for ${sync.collection} (${event.type})`);
		throw new Error(`[flexicms:plugin-stripe] No se pudo aplicar el evento Stripe a '${sync.collection}'`);
	}
}

function mapFields(
	data: Record<string, unknown>,
	fields: readonly StripeSyncFieldMapping[],
	direction: 'flexicms-to-stripe' | 'stripe-to-flexicms',
): Record<string, unknown> {
	const result: Record<string, unknown> = {};
	for (const mapping of fields) {
		const sourcePath = direction === 'flexicms-to-stripe' ? mapping.fieldPath : mapping.stripeProperty;
		const targetPath = direction === 'flexicms-to-stripe' ? mapping.stripeProperty : mapping.fieldPath;
		const value = readPath(data, sourcePath);
		if (value !== undefined) writePath(result, targetPath, value);
	}
	return result;
}

function hasFieldPath(fields: readonly CollectionField[], path: string): boolean {
	const [head, ...tail] = path.split('.');
	const field = flattenContainerFields(fields).find((candidate) => candidate.name === head);
	if (!field || field.type === 'ui') return false;
	if (tail.length === 0) return true;
	if (field.type !== 'group') return false;
	return hasFieldPath(field.fields, tail.join('.'));
}

function readPath(data: Record<string, unknown>, path: string): unknown {
	let current: unknown = data;
	for (const segment of path.split('.')) {
		if (!current || typeof current !== 'object' || Array.isArray(current)) return undefined;
		if (!Object.prototype.hasOwnProperty.call(current, segment)) return undefined;
		current = (current as Record<string, unknown>)[segment];
	}
	return current;
}

function writePath(target: Record<string, unknown>, path: string, value: unknown): void {
	const segments = path.split('.');
	let current = target;
	for (const segment of segments.slice(0, -1)) {
		const child = current[segment];
		if (!child || typeof child !== 'object' || Array.isArray(child)) current[segment] = {};
		current = current[segment] as Record<string, unknown>;
	}
	current[segments[segments.length - 1]] = value;
}

function isSafePath(path: unknown): path is string {
	if (typeof path !== 'string' || path.trim() === '') return false;
	return path.split('.').every((segment) => segment && !['__proto__', 'prototype', 'constructor'].includes(segment));
}

function singularResource(resource: StripeSyncResourceType): 'customer' | 'product' {
	return resource === 'customers' ? 'customer' : 'product';
}

function getRemoteID(value: unknown): string {
	if (!value || typeof value !== 'object' || typeof (value as { id?: unknown }).id !== 'string') {
		throw new Error('Stripe resource did not return an id');
	}
	return (value as { id: string }).id;
}

function makeIdempotencyKey(collection: string, localID: string): string {
	const digest = createHash('sha256').update(`${collection}\0${localID}`).digest('hex');
	return `flexicms_${digest}`;
}

function requireLocalID(value: unknown): string {
	if ((typeof value !== 'string' && typeof value !== 'number') || String(value).trim() === '') {
		throw new Error('A local document id is required for Stripe sync');
	}
	return String(value);
}

async function callStripeMethod(stripe: Stripe, methodName: string, args: unknown[]): Promise<unknown> {
	const { resource, method } = resolveStripeMethod(stripe, methodName);
	return method.apply(resource, args) as Promise<unknown>;
}

function getStripeSyncOrigin(context: Record<string, unknown> | undefined): StripeSyncOrigin | undefined {
	const value = context?.[STRIPE_SYNC_CONTEXT_KEY];
	return value && typeof value === 'object' ? (value as StripeSyncOrigin) : undefined;
}

function withStripeSyncOrigin(
	context: Record<string, unknown> | undefined,
	stripeID?: string,
): Record<string, unknown> {
	return { ...(context ?? {}), [STRIPE_SYNC_CONTEXT_KEY]: { stripeID } satisfies StripeSyncOrigin };
}

function logSync(settings: StripeSyncPluginSettings, message: string): void {
	if (settings.logs) console.info(`[flexicms:plugin-stripe] ${message}`);
}
