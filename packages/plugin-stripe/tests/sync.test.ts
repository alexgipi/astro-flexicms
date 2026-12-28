import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Stripe from 'stripe';

import { defineConfig } from '@flexicms/core/flexi';
import { stripePlugin } from '../src/index';
import { deepen, getSyncedFields } from '../src/utilities/deepen';
import { handleWebhooks } from '../src/webhooks/index';
import type { StripePluginConfig, SyncConfig } from '../src/types';
import { API_KEY, makeCollection, makeConfig, makeFlexicms } from './test-helpers';

const createStripeClientMock = vi.hoisted(() => vi.fn());

vi.mock('../src/stripeClient', async (importOriginal) => {
	const actual = await importOriginal<typeof import('../src/stripeClient')>();
	return {
		...actual,
		createStripeClient: (...args: unknown[]) => createStripeClientMock(...args),
	};
});

const syncCollection = makeCollection({
	fields: [
		{ name: 'name', type: 'text' },
		{ name: 'description', type: 'textarea' },
	],
});

const syncConfig: SyncConfig = {
	collection: 'products',
	stripeResourceType: 'products',
	stripeResourceTypeSingular: 'product',
	fields: [
		{ fieldPath: 'name', stripeProperty: 'name' },
		{ fieldPath: 'description', stripeProperty: 'description' },
	],
};

function pluginConfig(overrides: Partial<StripePluginConfig> = {}): StripePluginConfig {
	return {
		stripeSecretKey: API_KEY,
		sync: [syncConfig],
		...overrides,
	};
}

function setupSync(collection = syncCollection, sync = syncConfig) {
	return defineConfig({
		...makeConfig({ collections: [collection] }),
		plugins: [stripePlugin(pluginConfig({ sync: [sync] }))],
	}).collections[0];
}

type FakeStripeResult = Record<string, unknown> | null;

function fakeStripe() {
	const calls: Array<{ resource: string; method: string; args: unknown[] }> = [];
	const makeResource = (resource: string) => ({
		create: vi.fn(async (...args: unknown[]): Promise<FakeStripeResult> => {
			calls.push({ resource, method: 'create', args });
			return { id: `${resource}_created` };
		}),
		update: vi.fn(async (...args: unknown[]): Promise<FakeStripeResult> => {
			calls.push({ resource, method: 'update', args });
			return { id: args[0] };
		}),
		retrieve: vi.fn(async (...args: unknown[]): Promise<FakeStripeResult> => {
			calls.push({ resource, method: 'retrieve', args });
			return { id: args[0] };
		}),
		del: vi.fn(async (...args: unknown[]): Promise<FakeStripeResult> => {
			calls.push({ resource, method: 'del', args });
			return { id: args[0], deleted: true };
		}),
	});
	return {
		calls,
		products: makeResource('products'),
		customers: makeResource('customers'),
	};
}

describe('deepen and getSyncedFields (Payload parity)', () => {
	it('builds constrained mappings from owned values without prototype pollution', () => {
		const marker = 'constrainedStripeMapping';
		const inheritedSource = 'constrainedStripeSource';
		const originalDescriptor = Object.getOwnPropertyDescriptor(Object.prototype, marker);
		let inheritedGetterCalls = 0;
		let processStateChanged = false;
		let nestedMapping: Record<string, unknown> | undefined;
		let syncedMapping: Record<string, unknown> | undefined;
		let webhookMapping: Record<string, unknown> | undefined;

		try {
			expect(() => deepen({ [`__proto__.${marker}`]: 'value' })).toThrow('Invalid field path.');

			nestedMapping = deepen(
				Object.assign(Object.create({ 'ignored.value': 'inherited' }), {
					[`constructor.prototype.${marker}`]: 'local',
					'profile.displayName': 'Ada',
				}),
			);

			const data = Object.create({
				get [inheritedSource]() {
					inheritedGetterCalls += 1;
					return 'inherited';
				},
			}) as Record<string, unknown>;
			data.displayName = 'Ada';

			syncedMapping = getSyncedFields({
				data,
				fields: [
					{ fieldPath: inheritedSource, stripeProperty: 'metadata.inherited' },
					{ fieldPath: 'constructor', stripeProperty: 'constructor' },
					{
						fieldPath: 'displayName',
						stripeProperty: `constructor.prototype.${marker}`,
					},
				],
				source: 'payload',
			});

			const stripeData = Object.create({
				get [inheritedSource]() {
					inheritedGetterCalls += 1;
					return 'inherited';
				},
			}) as Record<string, unknown>;
			stripeData.name = 'Ada';

			webhookMapping = getSyncedFields({
				data: stripeData,
				fields: [
					{ fieldPath: 'profile.inherited', stripeProperty: inheritedSource },
					{ fieldPath: 'profile.displayName', stripeProperty: 'name' },
				],
				source: 'stripe',
			});
			processStateChanged = Object.hasOwn(Object.prototype, marker);
		} finally {
			if (originalDescriptor) {
				Object.defineProperty(Object.prototype, marker, originalDescriptor);
			} else {
				delete (Object.prototype as Record<string, unknown>)[marker];
			}
		}

		expect(processStateChanged).toBe(false);
		expect(inheritedGetterCalls).toBe(0);
		expect(Object.getOwnPropertyDescriptor(Object.prototype, marker)).toEqual(originalDescriptor);
		expect(nestedMapping).toEqual({
			constructor: {
				prototype: {
					[marker]: 'local',
				},
			},
			profile: {
				displayName: 'Ada',
			},
		});
		expect(Object.hasOwn(nestedMapping as object, 'ignored')).toBe(false);
		expect(syncedMapping).toEqual({
			constructor: {
				prototype: {
					[marker]: 'Ada',
				},
			},
			metadata: {
				inherited: undefined,
			},
		});
		expect(webhookMapping).toEqual({
			profile: {
				displayName: 'Ada',
				inherited: undefined,
			},
		});
	});
});

describe('sync hooks', () => {
	let originalNodeEnv: string | undefined;

	beforeEach(() => {
		originalNodeEnv = process.env.NODE_ENV;
		process.env.NODE_ENV = 'development';
		createStripeClientMock.mockReset();
	});

	afterEach(() => {
		process.env.NODE_ENV = originalNodeEnv;
	});

	it('createNewInStripe creates the Stripe resource and sets stripeID/skipSync', async () => {
		const stripe = fakeStripe();
		createStripeClientMock.mockReturnValue(stripe);
		const collection = setupSync();
		const createHook = collection.hooks?.beforeValidate?.at(-1);
		expect(createHook).toBeTypeOf('function');

		const result = await createHook!({
			collection,
			operation: 'create',
			data: { id: 'local-1', name: 'Widget', description: 'Short' },
			req: { flexicms: makeFlexicms() },
		} as never);

		expect(result).toMatchObject({
			stripeID: 'products_created',
			skipSync: true,
		});
		expect(stripe.products.create).toHaveBeenCalledWith({
			name: 'Widget',
			description: 'Short',
		});
	});

	it('createNewInStripe preserves the NODE_ENV=test short-circuit', async () => {
		process.env.NODE_ENV = 'test';
		const stripe = fakeStripe();
		createStripeClientMock.mockReturnValue(stripe);
		const collection = setupSync();
		const result = await collection.hooks!.beforeValidate!.at(-1)!({
			collection,
			operation: 'create',
			data: { name: 'Widget' },
			req: { flexicms: makeFlexicms() },
		} as never);
		expect(result).toEqual({ name: 'Widget', stripeID: 'test' });
		expect(createStripeClientMock).not.toHaveBeenCalled();
	});

	it('createNewInStripe bypasses when skipSync is truthy and throws on create failure', async () => {
		const stripe = fakeStripe();
		createStripeClientMock.mockReturnValue(stripe);
		const collection = setupSync();

		const bypassed = await collection.hooks!.beforeValidate!.at(-1)!({
			collection,
			operation: 'create',
			data: { name: 'Widget', skipSync: true },
			req: { flexicms: makeFlexicms() },
		} as never);
		expect(bypassed).toEqual({ name: 'Widget', skipSync: true });
		expect(stripe.products.create).not.toHaveBeenCalled();

		stripe.products.create.mockRejectedValueOnce(new Error('boom'));
		await expect(
			collection.hooks!.beforeValidate!.at(-1)!({
				collection,
				operation: 'create',
				data: { name: 'Widget' },
				req: { flexicms: makeFlexicms() },
			} as never),
		).rejects.toThrow("Failed to create new 'products' resource in Stripe: boom");
	});

	it('update without stripeID creates once in beforeValidate and skips beforeChange update', async () => {
		const stripe = fakeStripe();
		createStripeClientMock.mockReturnValue(stripe);
		const collection = setupSync();
		const beforeValidate = collection.hooks!.beforeValidate!.at(-1)!;
		const beforeChange = collection.hooks!.beforeChange!.at(-1)!;
		const data: Record<string, unknown> = { id: 'local-1', name: 'Renamed' };

		const validateResult = (await beforeValidate({
			collection,
			operation: 'update',
			data,
			originalDoc: { id: 'local-1' },
			req: { flexicms: makeFlexicms() },
		} as never)) as Record<string, unknown>;
		expect(validateResult).toMatchObject({
			stripeID: 'products_created',
			skipSync: true,
		});
		expect(stripe.products.create).toHaveBeenCalledTimes(1);

		const changeResult = await beforeChange({
			collection,
			operation: 'update',
			data: validateResult,
			originalDoc: { id: 'local-1' },
			req: { flexicms: makeFlexicms() },
		} as never);
		expect(changeResult).toMatchObject({ skipSync: false });
		expect(stripe.products.update).not.toHaveBeenCalled();
	});

	it('beforeChange updates existing resources, resets skipSync and throws APIError on failure', async () => {
		const stripe = fakeStripe();
		createStripeClientMock.mockReturnValue(stripe);
		const collection = setupSync();
		const beforeValidate = collection.hooks!.beforeValidate!.at(-1)!;
		const beforeChange = collection.hooks!.beforeChange!.at(-1)!;

		const validateResult = (await beforeValidate({
			collection,
			operation: 'update',
			data: { id: 'local-1', stripeID: 'prod_existing', name: 'Renamed', description: 'Updated' },
			originalDoc: { id: 'local-1', stripeID: 'prod_existing' },
			req: { flexicms: makeFlexicms() },
		} as never)) as Record<string, unknown>;
		const result = await beforeChange({
			collection,
			operation: 'update',
			data: validateResult,
			originalDoc: { id: 'local-1', stripeID: 'prod_existing' },
			req: { flexicms: makeFlexicms() },
		} as never);
		expect(result).toMatchObject({ skipSync: false });
		expect(stripe.products.update).toHaveBeenCalledWith('prod_existing', {
			name: 'Renamed',
			description: 'Updated',
		});

		stripe.products.update.mockRejectedValueOnce(new Error('boom'));
		await expect(
			beforeChange({
				collection,
				operation: 'update',
				data: { id: 'local-1', stripeID: 'prod_existing', name: 'Renamed' },
				originalDoc: { id: 'local-1', stripeID: 'prod_existing' },
				req: { flexicms: makeFlexicms() },
			} as never),
		).rejects.toThrow("Failed to sync document with ID: 'local-1' to Stripe: boom");
	});

	it('afterDelete retrieves and deletes the Stripe resource, respecting NODE_ENV and errors', async () => {
		const stripe = fakeStripe();
		createStripeClientMock.mockReturnValue(stripe);
		const collection = setupSync();
		const afterDelete = collection.hooks!.afterDelete!.at(-1)!;

		await afterDelete({
			collection,
			operation: 'delete',
			doc: { id: 'local-1', stripeID: 'prod_1' },
		} as never);
		expect(stripe.products.retrieve).toHaveBeenCalledWith('prod_1');
		expect(stripe.products.del).toHaveBeenCalledWith('prod_1');

		stripe.products.retrieve.mockResolvedValueOnce(null);
		await afterDelete({
			collection,
			operation: 'delete',
			doc: { id: 'local-2', stripeID: 'prod_missing' },
		} as never);
		expect(stripe.products.del).toHaveBeenCalledTimes(1);

		stripe.products.retrieve.mockRejectedValueOnce(new Error('boom'));
		await expect(
			afterDelete({
				collection,
				operation: 'delete',
				doc: { id: 'local-3', stripeID: 'prod_fail' },
			} as never),
		).rejects.toThrow("Failed to delete Stripe document with ID: 'prod_fail': boom");

		process.env.NODE_ENV = 'test';
		const callsBefore = stripe.calls.length;
		await afterDelete({
			collection,
			operation: 'delete',
			doc: { id: 'local-4', stripeID: 'prod_test_env' },
		} as never);
		expect(stripe.calls.length).toBe(callsBefore);
	});
});

describe('webhook sync handlers', () => {
	function makeEvent(type: string, object: Record<string, unknown>) {
		return {
			id: `evt_${type}`,
			type,
			data: { object },
		} as unknown as Stripe.Event;
	}

	function makeFlexicmsMock() {
		return {
			config: makeConfig(),
			find: vi.fn(async (_args: Record<string, unknown>) => ({
				docs: [] as Record<string, unknown>[],
			})),
			create: vi.fn(async (_args: Record<string, unknown>) => ({ id: 'local-new' })),
			update: vi.fn(async (_args: Record<string, unknown>) => ({ id: 'local-updated' })),
			delete: vi.fn(async (_args: Record<string, unknown>) => ({ id: 'local-deleted' })),
		};
	}

	it('product.created upserts with sync data, password pair and no verification email for non-auth', async () => {
		const flexicms = makeFlexicmsMock();
		await handleWebhooks({
			config: makeConfig({ collections: [syncCollection] }),
			event: makeEvent('product.created', {
				id: 'prod_new',
				object: 'product',
				name: 'Shopper',
				description: 'New product',
			}),
			flexicms: flexicms as never,
			pluginConfig: pluginConfig(),
			req: {} as never,
			stripe: {} as never,
		});

		expect(flexicms.find).toHaveBeenCalledWith({
			collection: 'products',
			limit: 1,
			pagination: false,
			where: { stripeID: { equals: 'prod_new' } },
		});
		expect(flexicms.create).toHaveBeenCalledTimes(1);
		const createArgs = flexicms.create.mock.calls[0][0] as {
			collection: string;
			data: Record<string, unknown>;
			disableVerificationEmail?: boolean;
		};
		expect(createArgs.collection).toBe('products');
		expect(createArgs.data).toMatchObject({
			name: 'Shopper',
			description: 'New product',
			stripeID: 'prod_new',
			skipSync: true,
		});
		expect(createArgs.data.password).toBeTypeOf('string');
		expect(createArgs.data.passwordConfirm).toBe(createArgs.data.password);
		expect(createArgs.disableVerificationEmail).toBeUndefined();
	});

	it('product.updated updates an existing document and skips nested changes', async () => {
		const flexicms = makeFlexicmsMock();
		flexicms.find.mockResolvedValueOnce({ docs: [{ id: 'local-existing', stripeID: 'prod_remote' }] });
		await handleWebhooks({
			config: makeConfig({ collections: [syncCollection] }),
			event: makeEvent('product.updated', {
				id: 'prod_remote',
				object: 'product',
				name: 'Changed',
				description: 'Remote copy',
			}),
			flexicms: flexicms as never,
			pluginConfig: pluginConfig(),
			req: {} as never,
			stripe: {} as never,
		});
		expect(flexicms.update).toHaveBeenCalledWith({
			id: 'local-existing',
			collection: 'products',
			data: {
				name: 'Changed',
				description: 'Remote copy',
				stripeID: 'prod_remote',
				skipSync: true,
			},
		});

		const nestedFlexicms = makeFlexicmsMock();
		await handleWebhooks({
			config: makeConfig({ collections: [syncCollection] }),
			event: makeEvent('product.updated', {
				id: 'price_remote',
				object: 'price',
			}),
			flexicms: nestedFlexicms as never,
			pluginConfig: pluginConfig(),
			req: {} as never,
			stripe: {} as never,
		});
		expect(nestedFlexicms.find).not.toHaveBeenCalled();
		expect(nestedFlexicms.update).not.toHaveBeenCalled();
	});

	it('ignores events whose resource singular does not match a sync config', async () => {
		const flexicms = makeFlexicmsMock();
		await handleWebhooks({
			config: makeConfig({ collections: [syncCollection] }),
			event: makeEvent('customer.created', {
				id: 'cus_1',
				object: 'customer',
				email: 'a@example.test',
			}),
			flexicms: flexicms as never,
			pluginConfig: pluginConfig(),
			req: {} as never,
			stripe: {} as never,
		});
		expect(flexicms.find).not.toHaveBeenCalled();
	});

	it('product.deleted deletes the matching local document', async () => {
		const flexicms = makeFlexicmsMock();
		flexicms.find.mockResolvedValueOnce({ docs: [{ id: 'local-existing', stripeID: 'prod_remote' }] });
		await handleWebhooks({
			config: makeConfig({ collections: [syncCollection] }),
			event: makeEvent('product.deleted', {
				id: 'prod_remote',
				object: 'product',
			}),
			flexicms: flexicms as never,
			pluginConfig: pluginConfig(),
			req: {} as never,
			stripe: {} as never,
		});
		expect(flexicms.delete).toHaveBeenCalledWith({
			id: 'local-existing',
			collection: 'products',
		});
	});

	it('auth collections update by email, or create with random password and disable verification email', async () => {
		const authCollection = makeCollection({
			slug: 'customers',
			auth: true,
			fields: [
				{ name: 'email', type: 'email' },
				{ name: 'name', type: 'text' },
			],
		});
		const authSync: SyncConfig = {
			collection: 'customers',
			stripeResourceType: 'customers',
			stripeResourceTypeSingular: 'customer',
			fields: [
				{ fieldPath: 'email', stripeProperty: 'email' },
				{ fieldPath: 'name', stripeProperty: 'name' },
			],
		};
		const authConfig = makeConfig({ collections: [authCollection] });

		const existingFlexicms = makeFlexicmsMock();
		existingFlexicms.find.mockResolvedValueOnce({ docs: [] });
		existingFlexicms.find.mockResolvedValueOnce({
			docs: [{ id: 'auth-existing', email: 'new@example.test' }],
		});
		await handleWebhooks({
			config: authConfig,
			event: makeEvent('customer.created', {
				id: 'cus_created',
				object: 'customer',
				email: 'new@example.test',
				name: 'New customer',
			}),
			flexicms: existingFlexicms as never,
			pluginConfig: pluginConfig({ sync: [authSync] }),
			req: {} as never,
			stripe: {} as never,
		});
		expect(existingFlexicms.update).toHaveBeenCalledWith({
			id: 'auth-existing',
			collection: 'customers',
			data: {
				email: 'new@example.test',
				name: 'New customer',
				stripeID: 'cus_created',
				skipSync: true,
			},
		});
		expect(existingFlexicms.create).not.toHaveBeenCalled();

		const createFlexicms = makeFlexicmsMock();
		createFlexicms.find.mockResolvedValueOnce({ docs: [] });
		createFlexicms.find.mockResolvedValueOnce({ docs: [] });
		await handleWebhooks({
			config: authConfig,
			event: makeEvent('customer.created', {
				id: 'cus_created_2',
				object: 'customer',
				email: 'brand-new@example.test',
				name: 'Brand new',
			}),
			flexicms: createFlexicms as never,
			pluginConfig: pluginConfig({ sync: [authSync] }),
			req: {} as never,
			stripe: {} as never,
		});
		const createArgs = createFlexicms.create.mock.calls[0][0] as {
			collection: string;
			data: Record<string, unknown>;
			disableVerificationEmail?: boolean;
		};
		expect(createArgs.collection).toBe('customers');
		expect(createArgs.data).toMatchObject({
			email: 'brand-new@example.test',
			name: 'Brand new',
			stripeID: 'cus_created_2',
			skipSync: true,
		});
		expect(createArgs.data.password).toBeTypeOf('string');
		expect(createArgs.data.passwordConfirm).toBe(createArgs.data.password);
		expect(createArgs.disableVerificationEmail).toBe(true);
	});

	it('swallows sync write errors after logging them', async () => {
		const flexicms = makeFlexicmsMock();
		flexicms.find.mockResolvedValueOnce({ docs: [] });
		flexicms.create.mockRejectedValueOnce(new Error('db down'));
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		await expect(
			handleWebhooks({
				config: makeConfig({ collections: [syncCollection] }),
				event: makeEvent('product.created', {
					id: 'prod_bad',
					object: 'product',
					name: 'Bad',
				}),
				flexicms: flexicms as never,
				pluginConfig: pluginConfig({ logs: true }),
				req: {} as never,
				stripe: {} as never,
			}),
		).resolves.toBeUndefined();
		expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('Error creating new document'));
		errorSpy.mockRestore();
	});
});
