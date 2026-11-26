import assert from 'node:assert/strict';

import Stripe from 'stripe';
import { stripePlugin, stripeProxy } from '@flexicms/plugin-stripe';

import { defineConfig, type DatabaseAdapter, type FlexiCmsConfig, type FlexiCmsRequest } from '@flexicms/core/flexi';
import { matchCustomPath } from '@flexicms/core/api/custom-endpoints';
import { createStripePlugin } from './plugin';
import { createStripeProxy } from './stripe-api';

const WEBHOOK_SECRET = 'whsec_test_signature_secret';
const API_KEY = 'sk_test_not_a_real_secret';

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

function makeConfig(overrides: Partial<FlexiCmsConfig> = {}): FlexiCmsConfig {
	return {
		name: 'stripe-plugin-test',
		db: conformingDb,
		collections: [{ slug: 'pages', labels: { singular: 'Page', plural: 'Pages' }, fields: [] }],
		endpoints: [],
		...overrides,
	};
}

function makeRequest(
	path: string,
	options: { body?: string; headers?: HeadersInit; method?: string; user?: Record<string, unknown> | null } = {},
	config = makeConfig(),
): FlexiCmsRequest {
	const request = new Request(`https://cms.example/api${path}`, {
		method: options.method ?? 'POST',
		...(options.body !== undefined ? { body: options.body } : {}),
		headers: options.headers,
	});
	return Object.assign(request, {
		flexicms: {} as FlexiCmsRequest['flexicms'],
		user: options.user ?? null,
		routeParams: {},
		config,
	}) as FlexiCmsRequest;
}

function endpoint(config: FlexiCmsConfig, path: string, method: 'get' | 'post' = 'post') {
	const found = config.endpoints?.find((candidate) => candidate.path === path && candidate.method === method);
	assert.ok(found, `Expected ${method.toUpperCase()} ${path} endpoint`);
	return found;
}

function signedEvent(type = 'payment_intent.succeeded'): { payload: string; signature: string } {
	const timestamp = Math.floor(Date.now() / 1000);
	const payload = JSON.stringify({
		id: 'evt_offline_test',
		object: 'event',
		api_version: '2025-01-27.acacia',
		created: timestamp,
		data: { object: { id: 'pi_offline_test', object: 'payment_intent' } },
		livemode: false,
		pending_webhooks: 1,
		request: { id: null, idempotency_key: null },
		type,
	});
	const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET, timestamp });
	return { payload, signature };
}

async function captureConsoleLogs(operation: () => Promise<void>): Promise<string> {
	const captured: string[] = [];
	const original = {
		log: console.log,
		info: console.info,
		warn: console.warn,
		error: console.error,
		debug: console.debug,
	};
	const collect = (...args: unknown[]) => captured.push(args.map(String).join(' '));
	console.log = collect;
	console.info = collect;
	console.warn = collect;
	console.error = collect;
	console.debug = collect;
	try {
		await operation();
	} finally {
		console.log = original.log;
		console.info = original.info;
		console.warn = original.warn;
		console.error = original.error;
		console.debug = original.debug;
	}
	return captured.join('\n');
}

async function run(): Promise<void> {
	let passed = 0;
	const test = async (name: string, runTest: () => void | Promise<void>) => {
		await runTest();
		passed += 1;
		console.log(`  PASS ${name}`);
	};

	console.log('\n[@flexicms/plugin-stripe] configuración y webhooks');

	await test('deshabilitado no crea cliente ni exige credenciales', () => {
		let clientCreated = false;
		const plugin = createStripePlugin(
			{ enabled: false, webhooks: { endpointSecret: '' } },
			() => {
				clientCreated = true;
				throw new Error('should not create a client');
			},
		);
		const input = makeConfig();
		assert.equal(plugin(input), input);
		assert.equal(clientCreated, false);
	});

	await test('sin capacidades Stripe no crea cliente y registra la ruta diagnóstica', () => {
		let clientCreated = false;
		const plugin = createStripePlugin({ stripeSecretKey: API_KEY }, () => {
			clientCreated = true;
			throw new Error('should not create a client');
		});
		const input = makeConfig();
		const effective = plugin(input);
		assert.notEqual(effective, input);
		assert.deepEqual(effective.endpoints?.map(({ method, path }) => ({ method, path })), [
			{ method: 'get', path: '/stripe/hello' },
		]);
		assert.equal(clientCreated, false);
	});

	await test('GET /api/stripe/hello responde texto exacto sin credenciales Stripe', async () => {
		const effective = defineConfig({ ...makeConfig(), plugins: [stripePlugin({})] });
		const hello = endpoint(effective, '/stripe/hello', 'get');
		assert.equal(matchCustomPath(effective.endpoints, 'get', ['stripe', 'hello'])?.endpoint, hello);
		const response = await hello.handler(makeRequest('/stripe/hello', { method: 'GET' }, effective));
		assert.equal(response.status, 200);
		assert.equal(response.headers.get('content-type'), 'text/plain; charset=utf-8');
		assert.equal(await response.text(), 'Hello stripe');
	});

	await test('plugin público compone un webhook y conserva endpoints previos', async () => {
		const existing = { path: '/health', method: 'get' as const, handler: () => new Response('ok') };
		let handledType: string | undefined;
		let genericHandlerCalled = false;
		const effective = defineConfig({
			...makeConfig({ endpoints: [existing] }),
			plugins: [
				stripePlugin({
					stripeSecretKey: API_KEY,
					webhooks: {
						endpointSecret: WEBHOOK_SECRET,
						handler: () => { genericHandlerCalled = true; },
						handlers: { 'payment_intent.succeeded': async ({ event }) => {
							await Promise.resolve();
							handledType = event.type;
						} },
					},
				}),
			],
		});
		assert.equal(matchCustomPath(effective.endpoints, 'post', ['stripe', 'webhooks'])?.endpoint.path, '/stripe/webhooks');
		const signed = signedEvent();
		const response = await endpoint(effective, '/stripe/webhooks').handler(
			makeRequest('/stripe/webhooks', {
				body: signed.payload,
				headers: { 'stripe-signature': signed.signature },
			}, effective),
		);
		assert.equal(response.status, 200);
		assert.deepEqual(await response.json(), { received: true });
		assert.equal(handledType, 'payment_intent.succeeded');
		assert.equal(genericHandlerCalled, false);
		assert.equal(effective.endpoints?.[0], existing);
		assert.equal(effective.endpoints?.some(({ path }) => path === '/stripe/rest'), false);
		assert.equal('plugins' in effective, false);
		assert.equal(JSON.stringify(effective).includes(API_KEY), false);
		assert.equal(JSON.stringify(effective).includes(WEBHOOK_SECRET), false);
	});

	await test('firma inválida devuelve 400 sin ejecutar handlers', async () => {
		let handlerCalled = false;
		const effective = defineConfig({
			...makeConfig(),
			plugins: [stripePlugin({
				stripeSecretKey: API_KEY,
				webhooks: { endpointSecret: WEBHOOK_SECRET, handler: () => { handlerCalled = true; } },
			})],
		});
		const signed = signedEvent();
		const response = await endpoint(effective, '/stripe/webhooks').handler(
			makeRequest('/stripe/webhooks', {
				body: signed.payload,
				headers: { 'stripe-signature': Stripe.webhooks.generateTestHeaderString({
					payload: signed.payload,
					secret: 'whsec_wrong_secret',
					timestamp: Math.floor(Date.now() / 1000),
				}) },
			}, effective),
		);
		assert.equal(response.status, 400);
		assert.equal(handlerCalled, false);
	});

	await test('evento firmado sin handler se reconoce; handler fallido provoca retry sin filtrar error', async () => {
		const noHandler = defineConfig({
			...makeConfig(),
			plugins: [stripePlugin({ stripeSecretKey: API_KEY, webhooks: { endpointSecret: WEBHOOK_SECRET } })],
		});
		const unhandled = signedEvent('customer.updated');
		const accepted = await endpoint(noHandler, '/stripe/webhooks').handler(
			makeRequest('/stripe/webhooks', { body: unhandled.payload, headers: { 'stripe-signature': unhandled.signature } }, noHandler),
		);
		assert.equal(accepted.status, 200);

		const failing = defineConfig({
			...makeConfig(),
			plugins: [stripePlugin({
				stripeSecretKey: API_KEY,
				logs: true,
				webhooks: { endpointSecret: WEBHOOK_SECRET, handler: () => { throw new Error(`leak ${API_KEY}`); } },
			})],
		});
		const signed = signedEvent();
		const logs = await captureConsoleLogs(async () => {
			const rejected = await endpoint(failing, '/stripe/webhooks').handler(
				makeRequest('/stripe/webhooks', { body: signed.payload, headers: { 'stripe-signature': signed.signature } }, failing),
			);
			assert.equal(rejected.status, 500);
			const failureBody = await rejected.text();
			assert.equal(failureBody.includes(API_KEY), false);
			assert.equal(failureBody.includes(WEBHOOK_SECRET), false);
			assert.equal(failureBody.includes('leak'), false);
		});
		assert.equal(logs.includes(API_KEY), false);
		assert.equal(logs.includes(WEBHOOK_SECRET), false);
	});

	console.log('\n[@flexicms/plugin-stripe] REST allowlist, autorización y colisiones');

	await test('REST ejecuta solo un método permitido tras access y entrega sus argumentos', async () => {
		const calls: unknown[][] = [];
		const fakeStripe = {
			webhooks: {},
			products: {
				_makeRequest: () => undefined,
				list: async (...args: unknown[]) => { calls.push(args); return { data: [{ id: 'prod_test' }] }; },
			},
		} as unknown as Stripe;
		const plugin = createStripePlugin({
			stripeSecretKey: API_KEY,
			rest: { allowedMethods: ['products.list'], access: ({ req }) => req.user?.role === 'admin' },
		}, () => fakeStripe);
		const effective = defineConfig({ ...makeConfig(), plugins: [plugin] });
		const restEndpoint = endpoint(effective, '/stripe/rest');
		const response = await restEndpoint.handler(makeRequest('/stripe/rest', {
			body: JSON.stringify({ stripeMethod: 'products.list', stripeArgs: [{ limit: 1 }] }),
			user: { role: 'admin' },
		}, effective));
		assert.equal(response.status, 200);
		assert.deepEqual(calls, [[{ limit: 1 }]]);
		assert.deepEqual(await response.json(), { status: 200, data: { data: [{ id: 'prod_test' }] } });
	});

	await test('REST y stripeProxy admiten recursos anidados como checkout.sessions.create', async () => {
		const publicConfig = defineConfig({
			...makeConfig(),
			plugins: [stripePlugin({
				stripeSecretKey: API_KEY,
				rest: { allowedMethods: ['checkout.sessions.create'], access: () => true },
			})],
		});
		assert.equal(endpoint(publicConfig, '/stripe/rest').method, 'post');

		const calls: unknown[][] = [];
		const fakeStripe = {
			webhooks: {},
			checkout: {
				sessions: {
					_makeRequest: () => undefined,
					create: async (...args: unknown[]) => {
						calls.push(args);
						return { id: 'cs_offline', url: 'https://checkout.stripe.test/session' };
					},
				},
			},
		} as unknown as Stripe;
		const stripeArgs = [{ mode: 'payment', line_items: [{ price: 'price_server', quantity: 1 }] }];
		const effective = defineConfig({
			...makeConfig(),
			plugins: [createStripePlugin({
				stripeSecretKey: API_KEY,
				rest: { allowedMethods: ['checkout.sessions.create'], access: () => true },
			}, () => fakeStripe)],
		});
		const response = await endpoint(effective, '/stripe/rest').handler(makeRequest('/stripe/rest', {
			body: JSON.stringify({ stripeMethod: 'checkout.sessions.create', stripeArgs }),
		}, effective));
		assert.equal(response.status, 200);
		assert.deepEqual(calls, [stripeArgs]);
		assert.equal((await response.json() as { status: number; data: { id: string } }).data.id, 'cs_offline');

		const proxy = await createStripeProxy({
			stripeSecretKey: API_KEY,
			stripeMethod: 'checkout.sessions.create',
			stripeArgs,
		}, () => fakeStripe);
		assert.equal(proxy.status, 200);
		assert.equal((proxy.data as { id: string }).id, 'cs_offline');
		assert.equal(typeof stripeProxy, 'function');
	});

	await test('REST deniega guest, métodos fuera de allowlist y opciones de cuenta/host del cliente', async () => {
		let calls = 0;
		const fakeStripe = {
			webhooks: {},
			products: { _makeRequest: () => undefined, list: async () => { calls += 1; return {}; } },
			customers: { _makeRequest: () => undefined, list: async () => { calls += 1; return {}; } },
		} as unknown as Stripe;
		const effective = defineConfig({
			...makeConfig(),
			plugins: [createStripePlugin({
				stripeSecretKey: API_KEY,
				rest: { allowedMethods: ['products.list'], access: ({ req }) => Boolean(req.user) },
			}, () => fakeStripe)],
		});
		assert.equal(effective.endpoints?.some(({ path }) => path === '/stripe/webhooks'), false);
		const restEndpoint = endpoint(effective, '/stripe/rest');
		const unauthorized = await restEndpoint.handler(makeRequest('/stripe/rest', {
			body: JSON.stringify({ stripeMethod: 'products.list' }),
		}, effective));
		assert.equal(unauthorized.status, 403);
		assert.deepEqual(await unauthorized.json(), { status: 403, message: 'Stripe request is not authorized' });
		const blocked = await restEndpoint.handler(makeRequest('/stripe/rest', {
			body: JSON.stringify({ stripeMethod: 'customers.list' }),
			user: { id: 'user' },
		}, effective));
		assert.equal(blocked.status, 400);
		assert.deepEqual(await blocked.json(), { status: 400, message: 'Stripe method is not allowed' });
		const injectedOptions = await restEndpoint.handler(makeRequest('/stripe/rest', {
			body: JSON.stringify({ stripeMethod: 'products.list', stripeArgs: [{}, { stripeAccount: 'acct_attacker' }] }),
			user: { id: 'user' },
		}, effective));
		assert.equal(injectedOptions.status, 400);
		const prototypePayload = await restEndpoint.handler(makeRequest('/stripe/rest', {
			body: JSON.stringify({
				stripeMethod: 'products.list',
				stripeArgs: [{ metadata: { nested: { constructor: { prototype: { polluted: true } } } } }],
			}),
			user: { id: 'user' },
		}, effective));
		assert.equal(prototypePayload.status, 400);
		assert.equal(calls, 0);
	});

	await test('errores del SDK se sanitizan y no filtran claves', async () => {
		const fakeStripe = {
			webhooks: {},
			products: {
				_makeRequest: () => undefined,
				list: async () => { throw new Error(`sdk error ${API_KEY}`); },
			},
		} as unknown as Stripe;
		const effective = defineConfig({
			...makeConfig(),
			plugins: [createStripePlugin({
				stripeSecretKey: API_KEY,
				logs: true,
				rest: { allowedMethods: ['products.list'], access: () => true },
			}, () => fakeStripe)],
		});
		const logs = await captureConsoleLogs(async () => {
			const response = await endpoint(effective, '/stripe/rest').handler(makeRequest('/stripe/rest', {
				body: JSON.stringify({ stripeMethod: 'products.list' }),
			}, effective));
			assert.equal(response.status, 502);
			const body = await response.text();
			assert.equal(body.includes(API_KEY), false);
			assert.equal(body.includes(WEBHOOK_SECRET), false);
		});
		assert.equal(logs.includes(API_KEY), false);
		assert.equal(logs.includes(WEBHOOK_SECRET), false);
	});

	await test('falla en config ante método desconocido, método interno y colisión de ruta', () => {
		const fakeStripe = { webhooks: {}, products: {} } as unknown as Stripe;
		assert.throws(() => defineConfig({
			...makeConfig(),
			plugins: [createStripePlugin({
				stripeSecretKey: API_KEY,
				rest: { allowedMethods: ['products.notARealMethod'], access: () => true },
			}, () => fakeStripe)],
		}), /Método Stripe desconocido/);
		assert.throws(() => defineConfig({
			...makeConfig(),
			plugins: [stripePlugin({
				stripeSecretKey: API_KEY,
				rest: { allowedMethods: ['webhooks.constructEvent'], access: () => true },
			})],
		}), /Método Stripe desconocido/);

		const existing = { path: '/stripe/:action', method: 'post' as const, handler: () => new Response() };
		assert.throws(() => defineConfig({
			...makeConfig({ endpoints: [existing] }),
			plugins: [stripePlugin({ stripeSecretKey: API_KEY, rest: { allowedMethods: ['products.list'], access: () => true } })],
		}), /Colisión de endpoint POST \/stripe\/rest/);

		const helloCollision = { path: '/stripe/:action', method: 'get' as const, handler: () => new Response() };
		assert.throws(() => defineConfig({
			...makeConfig({ endpoints: [helloCollision] }),
			plugins: [stripePlugin({})],
		}), /Colisión de endpoint GET \/stripe\/hello/);
	});

	await test('también detecta colisión con endpoint scoped de una colección', () => {
		const config = makeConfig({
			collections: [{
				slug: 'stripe',
				label: 'Stripe',
				fields: [],
				endpoints: [{ path: '/webhooks', method: 'post', handler: () => new Response() }],
			}],
		});
		assert.throws(() => defineConfig({
			...config,
			plugins: [stripePlugin({
				stripeSecretKey: API_KEY,
				webhooks: { endpointSecret: WEBHOOK_SECRET },
			})],
		}), /Colisión de endpoint POST \/stripe\/webhooks/);
	});

	console.log(`Stripe plugin: ${passed} tests pasaron.`);
}

void run().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
