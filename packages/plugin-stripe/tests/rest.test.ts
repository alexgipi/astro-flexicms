import { beforeEach, describe, expect, it, vi } from 'vitest';

import { defineConfig } from '@flexicms/core/flexi';
import { stripePlugin, stripeProxy } from '../src/index';
import { stripeREST } from '../src/routes/rest';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
import {
	API_KEY,
	getEndpoint,
	makeCollection,
	makeConfig,
	makeFlexicms,
	makeRequest,
} from './test-helpers';

const createStripeClientMock = vi.hoisted(() => vi.fn());

vi.mock('../src/stripeClient', async (importOriginal) => {
	const actual = await importOriginal<typeof import('../src/stripeClient')>();
	return {
		...actual,
		createStripeClient: (...args: unknown[]) => createStripeClientMock(...args),
	};
});

function restRequest(
	path: string,
	options: {
		body?: unknown;
		rawBody?: string;
		headers?: HeadersInit;
		user?: Record<string, unknown> | null;
		config: FlexiCmsConfig;
	},
) {
	const body = options.rawBody ?? JSON.stringify(options.body ?? {});
	return makeRequest(path, {
		body,
		headers: { 'content-type': 'application/json', ...(options.headers ?? {}) },
		user: options.user,
		config: options.config,
		flexicms: makeFlexicms(),
	});
}

function configWithRest(rest: Parameters<typeof stripePlugin>[0]['rest'], extra: Partial<FlexiCmsConfig> = {}) {
	const defaultUsers = makeCollection({
		slug: 'users',
		auth: true,
		fields: [{ name: 'email', type: 'email' }],
	});
	const collections = extra.collections ?? [makeCollection(), defaultUsers];
	return defineConfig({
		...makeConfig({ admin: { user: 'users' }, ...extra, collections }),
		plugins: [stripePlugin({ stripeSecretKey: API_KEY, rest })],
	});
}

describe('stripeProxy', () => {
	beforeEach(() => {
		createStripeClientMock.mockReset();
	});

	it('calls nested Stripe methods and returns Payload result shapes', async () => {
		const calls: unknown[][] = [];
		const fakeStripe = {
			products: {
				list: async function (this: unknown, ...args: unknown[]) {
					calls.push([this, ...args]);
					return [{ id: 'prod_1' }];
				},
			},
		};
		createStripeClientMock.mockReturnValue(fakeStripe);

		const result = await stripeProxy({
			stripeSecretKey: API_KEY,
			stripeMethod: 'products.list',
			stripeArgs: [{ limit: 1 }],
		});
		expect(result).toEqual({ status: 200, data: [{ id: 'prod_1' }] });
		expect(calls[0][0]).toBe(fakeStripe.products);
		expect(calls[0][1]).toEqual({ limit: 1 });
		expect(createStripeClientMock).toHaveBeenCalledWith(
			API_KEY,
			expect.objectContaining({ name: expect.any(String) }),
		);
	});

	it('converts Stripe call errors into status 404 message results', async () => {
		createStripeClientMock.mockReturnValue({
			products: {
				list: async () => {
					throw new Error('stripe exploded');
				},
			},
		});
		const result = await stripeProxy({
			stripeSecretKey: API_KEY,
			stripeMethod: 'products.list',
			stripeArgs: [],
		});
		expect(result).toEqual({
			status: 404,
			message: 'A Stripe API error has occurred: Error: stripe exploded',
		});
	});

	it('validates method and args with Payload error messages', async () => {
		createStripeClientMock.mockReturnValue({ products: { list: async () => [] } });
		await expect(
			stripeProxy({ stripeSecretKey: API_KEY, stripeMethod: 42 as never, stripeArgs: [] }),
		).rejects.toThrow('You must provide a Stripe method to call.');
		await expect(
			stripeProxy({ stripeSecretKey: API_KEY, stripeMethod: 'products.missing', stripeArgs: [] }),
		).rejects.toThrow(
			"The provided Stripe method of 'products.missing' is not a part of the Stripe API.",
		);
		await expect(
			stripeProxy({
				stripeSecretKey: API_KEY,
				stripeMethod: 'products.list',
				stripeArgs: { limit: 1 } as never,
			}),
		).rejects.toThrow("Argument 'stripeArgs' must be an array.");
	});
});

describe('stripeREST endpoint', () => {
	beforeEach(() => {
		createStripeClientMock.mockReset();
		createStripeClientMock.mockReturnValue({
			products: { list: async (...args: unknown[]) => ({ args }) },
		});
	});

	it('returns 401 for anonymous requests before calling Stripe', async () => {
		const config = configWithRest({ allowedMethods: ['products.list'] });
		const response = await getEndpoint(config, '/stripe/rest').handler(
			restRequest('/stripe/rest', {
				body: { stripeMethod: 'products.list', stripeArgs: [] },
				config,
			}),
		);
		expect(response.status).toBe(401);
		expect(await response.json()).toEqual({ message: 'Unauthorized' });
		expect(createStripeClientMock).not.toHaveBeenCalled();
	});

	it('uses default admin access and denies users from other auth collections', async () => {
		const users = makeCollection({
			slug: 'users',
			auth: true,
			fields: [{ name: 'email', type: 'email' }],
		});
		const customers = makeCollection({
			slug: 'customers',
			auth: true,
			fields: [{ name: 'email', type: 'email' }],
		});
		const config = configWithRest(
			{ allowedMethods: ['products.list'] },
			{ admin: { user: 'users' }, collections: [users, customers] },
		);

		const allowed = await getEndpoint(config, '/stripe/rest').handler(
			restRequest('/stripe/rest', {
				body: { stripeMethod: 'products.list', stripeArgs: [{ limit: 1 }] },
				user: { id: 'u1', collection: 'users' },
				config,
			}),
		);
		expect(allowed.status).toBe(200);
		expect(await allowed.json()).toEqual({ status: 200, data: { args: [{ limit: 1 }] } });

		const denied = await getEndpoint(config, '/stripe/rest').handler(
			restRequest('/stripe/rest', {
				body: { stripeMethod: 'products.list', stripeArgs: [] },
				user: { id: 'c1', collection: 'customers' },
				config,
			}),
		);
		expect(denied.status).toBe(403);
		expect(await denied.json()).toEqual({ message: 'Forbidden' });
	});

	it('respects admin access on the admin collection', async () => {
		const users = makeCollection({
			slug: 'users',
			auth: true,
			fields: [{ name: 'email', type: 'email' }],
			access: { admin: ({ req }) => req.user?.role === 'admin' },
		});
		const config = configWithRest(
			{ allowedMethods: ['products.list'] },
			{ admin: { user: 'users' }, collections: [users] },
		);

		const denied = await getEndpoint(config, '/stripe/rest').handler(
			restRequest('/stripe/rest', {
				body: { stripeMethod: 'products.list', stripeArgs: [] },
				user: { id: 'u1', role: 'editor', collection: 'users' },
				config,
			}),
		);
		expect(denied.status).toBe(403);

		const allowed = await getEndpoint(config, '/stripe/rest').handler(
			restRequest('/stripe/rest', {
				body: { stripeMethod: 'products.list', stripeArgs: [] },
				user: { id: 'u1', role: 'admin', collection: 'users' },
				config,
			}),
		);
		expect(allowed.status).toBe(200);
	});

	it('uses custom access and returns 500 when access throws', async () => {
		const access = vi.fn(async () => true);
		const config = configWithRest({ allowedMethods: ['products.list'], access });
		const response = await getEndpoint(config, '/stripe/rest').handler(
			restRequest('/stripe/rest', {
				body: { stripeMethod: 'products.list', stripeArgs: [] },
				user: { id: 'u1' },
				config,
			}),
		);
		expect(response.status).toBe(200);
		expect(access).toHaveBeenCalledWith({ req: expect.any(Object) });

		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const failing = configWithRest({
			allowedMethods: ['products.list'],
			access: async () => {
				throw new Error('custom access exploded');
			},
		});
		const failed = await getEndpoint(failing, '/stripe/rest').handler(
			restRequest('/stripe/rest', {
				body: { stripeMethod: 'products.list', stripeArgs: [] },
				user: { id: 'u1' },
				config: failing,
			}),
		);
		expect(failed.status).toBe(500);
		expect(await failed.json()).toEqual({ message: 'Internal server error' });
		errorSpy.mockRestore();
	});

	it('rejects unlisted/malformed methods and non-array args with 400 Invalid request', async () => {
		const config = configWithRest({ allowedMethods: ['products.list'] });
		const user = { id: 'u1', collection: 'users' };
		const cases = [
			{ stripeMethod: 'products.create', stripeArgs: [] },
			{ stripeMethod: 'products.*', stripeArgs: [] },
			{ stripeMethod: '', stripeArgs: [] },
			{ stripeMethod: 123, stripeArgs: [] },
			{ stripeMethod: 'products.list', stripeArgs: { limit: 1 } },
		];
		for (const body of cases) {
			const response = await getEndpoint(config, '/stripe/rest').handler(
				restRequest('/stripe/rest', { body, user, config }),
			);
			expect(response.status).toBe(400);
			expect(await response.json()).toEqual({ message: 'Invalid request' });
		}
		expect(createStripeClientMock).not.toHaveBeenCalled();
	});

	it('returns 500 for invalid JSON and when the handler is invoked while disabled', async () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const config = configWithRest({ allowedMethods: ['products.list'] });
		const user = { id: 'u1', collection: 'users' };

		const invalidJson = await getEndpoint(config, '/stripe/rest').handler(
			restRequest('/stripe/rest', {
				rawBody: '{not json',
				user,
				config,
			}),
		);
		expect(invalidJson.status).toBe(500);
		expect(await invalidJson.json()).toEqual({ message: 'Internal server error' });

		const disabled = await stripeREST({
			pluginConfig: { stripeSecretKey: API_KEY, sync: [] },
			req: restRequest('/stripe/rest', {
				body: { stripeMethod: 'products.list', stripeArgs: [] },
				user,
				config,
			}),
		});
		expect(disabled.status).toBe(500);
		expect(await disabled.json()).toEqual({ message: 'Internal server error' });
		errorSpy.mockRestore();
	});

	it('returns the proxy status and message (404 on Stripe API error)', async () => {
		createStripeClientMock.mockReturnValue({
			products: {
				list: async () => {
					throw new Error('stripe exploded');
				},
			},
		});
		const config = configWithRest({ allowedMethods: ['products.list'] });
		const response = await getEndpoint(config, '/stripe/rest').handler(
			restRequest('/stripe/rest', {
				body: { stripeMethod: 'products.list', stripeArgs: [] },
				user: { id: 'u1', collection: 'users' },
				config,
			}),
		);
		expect(response.status).toBe(404);
		expect(await response.json()).toEqual({
			status: 404,
			message: 'A Stripe API error has occurred: Error: stripe exploded',
		});
	});
});
