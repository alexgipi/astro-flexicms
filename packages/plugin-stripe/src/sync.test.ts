import assert from 'node:assert/strict';

import Stripe from 'stripe';
import { stripePlugin } from '@flexicms/plugin-stripe';

import { defineConfig, type Collection, type DatabaseAdapter, type FlexiCmsConfig, type FlexiCmsRequest } from '@flexicms/core/flexi';
import type { FlexiCms } from '@flexicms/core/local-api/types';
import type { CollectionHookArgs } from '@flexicms/core/flexi/types';
import { createStripePlugin, type StripePluginOptions } from './plugin';
import { handleStripeSyncWebhook, type StripeSyncConfig } from './sync';

const API_KEY = 'sk_test_sync_offline';
const WEBHOOK_SECRET = 'whsec_sync_offline';
const syncConfig: StripeSyncConfig = {
	collection: 'products',
	stripeResourceType: 'products',
	fields: [
		{ fieldPath: 'name', stripeProperty: 'name' },
		{ fieldPath: 'details.summary', stripeProperty: 'description' },
	],
};

/**
 * Adapter conforme mínimo (adapter-interface R1.1): `defineConfig` valida el
 * contrato y estos tests no tocan la BD.
 */
const conformingDb: DatabaseAdapter = {
	async tableExists() {
		return false;
	},
	async createTable() {},
	async ensureColumns() {},
	async ensureIndexes() {},
	async list() {
		return [];
	},
	async get() {
		return null;
	},
	async count() {
		return 0;
	},
	async create() {
		return {};
	},
	async update() {
		return null;
	},
	async delete() {
		return null;
	},
};

function makeConfig(collections: Collection[] = [{
	slug: 'products',
	labels: { singular: 'Product', plural: 'Products' },
	fields: [
		{ name: 'name', type: 'text', label: 'Name' },
		{ name: 'details', type: 'group', label: 'Details', fields: [{ name: 'summary', type: 'textarea' }] },
	],
	hooks: { beforeChange: [({ data }) => ({ ...data, userHookRan: true })] },
}]): FlexiCmsConfig {
	return { name: 'stripe-sync-test', db: conformingDb, collections, endpoints: [] };
}

function createStripeSpy() {
	const calls: Array<{ resource: string; method: string; args: unknown[] }> = [];
	let createdID = 0;
	const resource = (name: string) => ({
		_makeRequest: () => undefined,
		create: async (...args: unknown[]) => {
			calls.push({ resource: name, method: 'create', args });
			createdID += 1;
			return { id: `remote_${name}_${createdID}` };
		},
		update: async (...args: unknown[]) => {
			calls.push({ resource: name, method: 'update', args });
			return { id: args[0] };
		},
		del: async (...args: unknown[]) => {
			calls.push({ resource: name, method: 'del', args });
			return { id: args[0] };
		},
	});
	return {
		calls,
		client: {
			webhooks: {},
			customers: resource('customers'),
			products: resource('products'),
		} as unknown as Stripe,
	};
}

function endpoint(config: FlexiCmsConfig, path: string, method: 'get' | 'post' = 'post') {
	const found = config.endpoints?.find((candidate) => candidate.path === path && candidate.method === method);
	assert.ok(found, `Expected ${method.toUpperCase()} ${path}`);
	return found;
}

function makeRequest(config: FlexiCmsConfig, flexicms: FlexiCms, rawBody: string, signature: string): FlexiCmsRequest {
	const request = new Request('https://cms.example/api/stripe/webhooks', {
		method: 'POST',
		headers: { 'stripe-signature': signature },
		body: rawBody,
	});
	return Object.assign(request, { flexicms, user: null, routeParams: {}, config }) as FlexiCmsRequest;
}

async function run(): Promise<void> {
	let passed = 0;
	const test = async (name: string, runTest: () => void | Promise<void>) => {
		await runTest();
		passed += 1;
		console.log(`  PASS ${name}`);
	};

	console.log('\n[@flexicms/plugin-stripe] sync bidireccional');

	await test('valida collection, mappings, recursos permitidos y conflictos de campos', () => {
		const missing = makeConfig([]);
		assert.throws(() => defineConfig({
			...missing,
			plugins: [stripePlugin({ stripeSecretKey: API_KEY, webhooks: { endpointSecret: WEBHOOK_SECRET }, sync: [syncConfig] })],
		}), /colección configurada para sync no existe/);

		const conflict = makeConfig([{
			slug: 'products',
			labels: { singular: 'Product', plural: 'Products' },
			fields: [
				{ name: 'name', type: 'text' },
				{ name: 'details', type: 'group', fields: [{ name: 'summary', type: 'textarea' }] },
				{ name: 'stripeID', type: 'text' },
			],
		}]);
		assert.throws(() => defineConfig({
			...conflict,
			plugins: [stripePlugin({ stripeSecretKey: API_KEY, webhooks: { endpointSecret: WEBHOOK_SECRET }, sync: [syncConfig] })],
		}), /campo gestionado 'stripeID'/);

		assert.throws(() => defineConfig({
			...makeConfig(),
			plugins: [stripePlugin({
				stripeSecretKey: API_KEY,
				webhooks: { endpointSecret: WEBHOOK_SECRET },
				sync: [{ ...syncConfig, stripeResourceType: 'charges' as StripeSyncConfig['stripeResourceType'] }],
			})],
		}), /stripeResourceType no soportado/);

		assert.throws(() => createStripePlugin({
			stripeSecretKey: API_KEY,
			webhooks: { endpointSecret: WEBHOOK_SECRET },
			sync: [syncConfig],
		}, () => ({ webhooks: {} }) as unknown as Stripe)(makeConfig()), /Sync requiere products.create/);
	});

	await test('compone hooks/fields, crea/actualiza/elimina recursos remotos y conserva el original', async () => {
		const input = makeConfig();
		const originalCollection = input.collections[0];
		const { client, calls } = createStripeSpy();
		const plugin = createStripePlugin({
			stripeSecretKey: API_KEY,
			webhooks: { endpointSecret: WEBHOOK_SECRET },
			sync: [syncConfig],
		}, () => client);
		const effective = defineConfig({ ...input, plugins: [plugin] });
		const collection = effective.collections[0];
		assert.notEqual(collection, originalCollection);
		assert.deepEqual(originalCollection.fields.map((field) => ('name' in field ? field.name : '')), ['name', 'details']);
		assert.equal(collection.hooks?.beforeChange?.length, 2);
		assert.ok(collection.fields.some((field) => 'name' in field && field.name === 'stripeID' && field.writeProtected));
		assert.ok(collection.fields.some((field) => 'name' in field && field.name === 'skipSync' && field.writeProtected));
		const stripeIDField = collection.fields.find((field) => 'name' in field && field.name === 'stripeID');
		assert.equal(stripeIDField?.access?.create?.({} as never), false);
		assert.equal(stripeIDField?.access?.update?.({} as never), false);
		const linkField = collection.fields.find((field) => field.type === 'ui');
		assert.ok(linkField && linkField.type === 'ui' && linkField.admin?.link?.valuePath === 'stripeID');
		assert.equal(linkField?.admin?.link?.hrefPrefix, 'https://dashboard.stripe.com/test/products/');

		const syncHook = collection.hooks?.beforeChange?.at(-1);
		assert.ok(syncHook);
		const created = await syncHook({
			collection,
			operation: 'create',
			data: { id: 'local-1', name: 'Widget', details: { summary: 'Short copy' } },
			context: {},
		} as CollectionHookArgs) as Record<string, unknown>;
		assert.equal(created.stripeID, 'remote_products_1');
		assert.equal(created.skipSync, false);
		assert.deepEqual(calls[0].args[0], { name: 'Widget', description: 'Short copy' });
		assert.match((calls[0].args[1] as { idempotencyKey: string }).idempotencyKey, /^flexicms_[a-f0-9]{64}$/);

		const updated = await syncHook({
			collection,
			operation: 'update',
			originalDoc: { id: 'local-1', stripeID: 'remote_products_1' },
			data: { details: { summary: 'Updated copy' } },
			context: {},
		} as CollectionHookArgs) as Record<string, unknown>;
		assert.deepEqual(calls[1], {
			resource: 'products',
			method: 'update',
			args: ['remote_products_1', { description: 'Updated copy' }],
		});
		assert.equal(updated.skipSync, false);

		const callsBeforeInboundWrite = calls.length;
		const inbound = await syncHook({
			collection,
			operation: 'update',
			originalDoc: { id: 'local-1', stripeID: 'remote_products_1' },
			data: { name: 'Changed by Stripe' },
			context: { 'flexicms:stripe-sync-origin': { stripeID: 'remote_products_1' } },
		} as CollectionHookArgs) as Record<string, unknown>;
		assert.equal(inbound.stripeID, 'remote_products_1');
		assert.equal(inbound.skipSync, false);
		assert.equal(calls.length, callsBeforeInboundWrite);

		const afterDelete = collection.hooks?.afterDelete?.at(-1);
		assert.ok(afterDelete);
		await afterDelete({ collection, operation: 'delete', doc: { id: 'local-1', stripeID: 'remote_products_1' } } as CollectionHookArgs);
		assert.deepEqual(calls[2], { resource: 'products', method: 'del', args: ['remote_products_1'] });

		await syncHook({
			collection,
			operation: 'create',
			data: { id: 'local-1', name: 'Widget', details: { summary: 'Short copy' } },
			context: {},
		} as CollectionHookArgs);
		assert.equal(
			(calls[0].args[1] as { idempotencyKey: string }).idempotencyKey,
			(calls[3].args[1] as { idempotencyKey: string }).idempotencyKey,
		);
	});

	await test('el duplicate local crea un recurso nuevo y re-enlaza solo el campo protegido', async () => {
		const { client, calls } = createStripeSpy();
		const config = defineConfig({
			...makeConfig(),
			plugins: [createStripePlugin({
				stripeSecretKey: API_KEY,
				webhooks: { endpointSecret: WEBHOOK_SECRET },
				sync: [syncConfig],
			}, () => client)],
		});
		const collection = config.collections[0];
		const field = collection.fields.find((candidate) => 'name' in candidate && candidate.name === 'stripeID');
		assert.ok(field?.hooks?.beforeDuplicate?.[0]);
		assert.equal(await field.hooks.beforeDuplicate[0]({ value: 'remote_old' } as never), null);
		const localUpdates: unknown[][] = [];
		const flexicms = {
			config: {
				db: {
					update: async (...args: unknown[]) => {
						localUpdates.push(args);
						return { id: 'local-copy', ...(args[2] as Record<string, unknown>) };
					},
				},
			},
		} as unknown as FlexiCms;
		const afterChange = collection.hooks?.afterChange?.at(-1);
		assert.ok(afterChange);
		const response = await afterChange({
			collection,
			operation: 'duplicate',
			doc: { id: 'local-copy', stripeID: null, name: 'Copied', details: { summary: 'Copy' } },
			context: {},
			req: { flexicms } as never,
		} as CollectionHookArgs) as Record<string, unknown>;
		assert.equal(calls[0].method, 'create');
		assert.equal(response.stripeID, 'remote_products_1');
		assert.deepEqual(localUpdates[0], ['products', 'local-copy', { stripeID: 'remote_products_1', skipSync: false }]);
	});

	await test('webhook entrante upsert usa Local API sin rebotar el cambio a Stripe', async () => {
		const config = defineConfig({
			...makeConfig(),
			plugins: [stripePlugin({
				stripeSecretKey: API_KEY,
				webhooks: { endpointSecret: WEBHOOK_SECRET },
				sync: [syncConfig],
			})],
		});
		const writes: Array<{ method: string; args: Record<string, unknown> }> = [];
		const flexicms = {
			config,
			find: async (args: Record<string, unknown>) => {
				writes.push({ method: 'find', args });
				return { docs: [] };
			},
			create: async (args: Record<string, unknown>) => {
				writes.push({ method: 'create', args });
				return { id: 'local-new' };
			},
		} as unknown as FlexiCms;
		const timestamp = Math.floor(Date.now() / 1000);
		const rawBody = JSON.stringify({
			id: 'evt_product_created', object: 'event', api_version: '2025-01-27.acacia', created: timestamp,
			data: { object: { id: 'prod_new', object: 'product', name: 'Shopper', description: 'New product' } },
			livemode: false, pending_webhooks: 1, request: { id: null, idempotency_key: null }, type: 'product.created',
		});
		const signature = Stripe.webhooks.generateTestHeaderString({ payload: rawBody, secret: WEBHOOK_SECRET, timestamp });
		const response = await endpoint(config, '/stripe/webhooks').handler(makeRequest(config, flexicms, rawBody, signature));
		assert.equal(response.status, 200);
		assert.equal(writes[0].method, 'find');
		assert.equal(writes[0].args.overrideAccess, false);
		assert.deepEqual(writes[1], {
			method: 'create',
			args: {
				collection: 'products',
				data: {
					name: 'Shopper',
					details: { summary: 'New product' },
					stripeID: 'prod_new',
					skipSync: true,
				},
				overrideAccess: false,
				context: { 'flexicms:stripe-sync-origin': { stripeID: 'prod_new' } },
			},
		});
	});

	await test('webhooks Stripe product.updated y product.deleted aplican mapping y access explícito', async () => {
		const calls: Array<{ method: string; args: Record<string, unknown> }> = [];
		const flexicms = {
			config: makeConfig(),
			find: async (args: Record<string, unknown>) => {
				calls.push({ method: 'find', args });
				return { docs: [{ id: 'local-existing', stripeID: 'prod_remote' }] };
			},
			update: async (args: Record<string, unknown>) => {
				calls.push({ method: 'update', args });
				return { id: 'local-existing' };
			},
			delete: async (args: Record<string, unknown>) => {
				calls.push({ method: 'delete', args });
				return { id: 'local-existing' };
			},
		} as unknown as FlexiCms;
		const settings = { logs: false, isTestKey: true };
		const updateEvent = {
			id: 'evt_product_updated',
			type: 'product.updated',
			data: { object: { id: 'prod_remote', object: 'product', name: 'Changed', description: 'Remote copy' } },
		} as unknown as Stripe.Event;
		await handleStripeSyncWebhook({ event: updateEvent, flexicms, syncConfigs: [syncConfig], settings });
		assert.equal(calls[0].method, 'find');
		assert.equal(calls[0].args.overrideAccess, false);
		assert.equal(calls[1].method, 'update');
		assert.deepEqual(calls[1].args.data, {
			name: 'Changed', details: { summary: 'Remote copy' }, stripeID: 'prod_remote', skipSync: true,
		});
		assert.equal(calls[1].args.overrideAccess, false);
		assert.deepEqual(calls[1].args.context, { 'flexicms:stripe-sync-origin': { stripeID: 'prod_remote' } });

		calls.length = 0;
		const deleteEvent = {
			id: 'evt_product_deleted',
			type: 'product.deleted',
			data: { object: { id: 'prod_remote', object: 'product' } },
		} as unknown as Stripe.Event;
		await handleStripeSyncWebhook({ event: deleteEvent, flexicms, syncConfigs: [syncConfig], settings });
		assert.equal(calls[1].method, 'delete');
		assert.equal(calls[1].args.overrideAccess, false);
	});

	await test('collection auth sync requiere email mapeado', () => {
		const authConfig = makeConfig([{
			slug: 'customers', labels: { singular: 'Customer', plural: 'Customers' }, auth: true,
			fields: [{ name: 'email', type: 'email' }],
		}]);
		assert.throws(() => defineConfig({
			...authConfig,
			plugins: [stripePlugin({
				stripeSecretKey: API_KEY,
				webhooks: { endpointSecret: WEBHOOK_SECRET },
				sync: [{ collection: 'customers', stripeResourceType: 'customers', fields: [{ fieldPath: 'email', stripeProperty: 'name' }] }],
			})],
		}), /requiere mapear email/);
	});

	await test('sync entrante de auth crea password aleatoria y desactiva verify email', async () => {
		const authCollection: Collection = {
			slug: 'customers',
			labels: { singular: 'Customer', plural: 'Customers' },
			auth: true,
			fields: [{ name: 'name', type: 'text' }],
		};
		const authSync: StripeSyncConfig = {
			collection: 'customers',
			stripeResourceType: 'customers',
			fields: [
				{ fieldPath: 'email', stripeProperty: 'email' },
				{ fieldPath: 'name', stripeProperty: 'name' },
			],
			overrideAccess: true,
		};
		const config = defineConfig({
			...makeConfig([authCollection]),
			plugins: [stripePlugin({
				stripeSecretKey: API_KEY,
				webhooks: { endpointSecret: WEBHOOK_SECRET },
				sync: [authSync],
			})],
		});
		let created: Record<string, unknown> | undefined;
		const flexicms = {
			config,
			find: async () => ({ docs: [] }),
			create: async (args: Record<string, unknown>) => {
				created = args;
				return { id: 'auth-created' };
			},
		} as unknown as FlexiCms;
		await handleStripeSyncWebhook({
			event: {
				id: 'evt_customer_created',
				type: 'customer.created',
				data: { object: { id: 'cus_created', object: 'customer', email: 'new@example.test', name: 'New customer' } },
			} as unknown as Stripe.Event,
			flexicms,
			syncConfigs: [authSync],
			settings: { logs: false, isTestKey: true },
		});
		assert.ok(created);
		const data = created.data as Record<string, unknown>;
		assert.equal(data.email, 'new@example.test');
		assert.equal(data.stripeID, 'cus_created');
		assert.equal(typeof data.password, 'string');
		assert.ok((data.password as string).length >= 64);
		assert.equal(created.disableVerificationEmail, true);
		assert.equal(created.overrideAccess, true);
	});

	await test('evento de customer sin email no crea una cuenta auth ni provoca retry', async () => {
		const authCollection: Collection = {
			slug: 'customers', labels: { singular: 'Customer', plural: 'Customers' }, auth: true,
			fields: [{ name: 'email', type: 'email' }, { name: 'name', type: 'text' }],
		};
		let creates = 0;
		const flexicms = {
			config: makeConfig([authCollection]),
			find: async () => ({ docs: [] }),
			create: async () => { creates += 1; return { id: 'unexpected' }; },
		} as unknown as FlexiCms;
		await handleStripeSyncWebhook({
			event: {
				id: 'evt_customer_without_email',
				type: 'customer.created',
				data: { object: { id: 'cus_no_email', object: 'customer', name: 'No email' } },
			} as unknown as Stripe.Event,
			flexicms,
			syncConfigs: [{
				collection: 'customers',
				stripeResourceType: 'customers',
				fields: [
					{ fieldPath: 'email', stripeProperty: 'email' },
					{ fieldPath: 'name', stripeProperty: 'name' },
				],
				overrideAccess: true,
			}],
			settings: { logs: false, isTestKey: true },
		});
		assert.equal(creates, 0);
	});

	console.log(`Stripe sync: ${passed} tests pasaron.`);
}

void run().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
