import { beforeEach, describe, expect, it, vi } from 'vitest';
import Stripe from 'stripe';

import { defineConfig } from '@flexicms/core/flexi';
import { stripePlugin } from '../src/index';
import {
	API_KEY,
	WEBHOOK_SECRET,
	getEndpoint,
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

const realStripe = new Stripe('sk_test_dummy_for_webhooks_only');

function signedEvent(
	type = 'payment_intent.succeeded',
	object: Record<string, unknown> = { id: 'pi_offline_test', object: 'payment_intent' },
	eventId = 'evt_offline_test',
): { payload: string; signature: string } {
	const timestamp = Math.floor(Date.now() / 1000);
	const payload = JSON.stringify({
		id: eventId,
		object: 'event',
		api_version: '2025-01-27.acacia',
		created: timestamp,
		data: { object },
		livemode: false,
		pending_webhooks: 1,
		request: { id: null, idempotency_key: null },
		type,
	});
	const signature = Stripe.webhooks.generateTestHeaderString({
		payload,
		secret: WEBHOOK_SECRET,
		timestamp,
	});
	return { payload, signature };
}

async function waitFor(predicate: () => boolean, timeout = 1000): Promise<void> {
	const start = Date.now();
	while (!predicate()) {
		if (Date.now() - start > timeout) throw new Error('Timed out waiting for webhook processing');
		await new Promise((resolve) => setTimeout(resolve, 5));
	}
}

describe('stripe webhooks endpoint', () => {
	beforeEach(() => {
		createStripeClientMock.mockReset();
		createStripeClientMock.mockReturnValue({ webhooks: realStripe.webhooks });
	});

	it('always registers POST /stripe/webhooks and acknowledges without processing when no secret is set', async () => {
		const config = defineConfig({
			...makeConfig(),
			plugins: [stripePlugin({ stripeSecretKey: API_KEY })],
		});
		expect(getEndpoint(config, '/stripe/webhooks').method).toBe('post');

		const signed = signedEvent();
		const response = await getEndpoint(config, '/stripe/webhooks').handler(
			makeRequest('/stripe/webhooks', {
				body: signed.payload,
				headers: { 'stripe-signature': signed.signature },
				config,
				flexicms: makeFlexicms(),
			}),
		);
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ received: true });
		expect(createStripeClientMock).not.toHaveBeenCalled();
	});

	it('acknowledges missing signature and rejects invalid signatures with 400', async () => {
		const config = defineConfig({
			...makeConfig(),
			plugins: [
				stripePlugin({
					stripeSecretKey: API_KEY,
					stripeWebhooksEndpointSecret: WEBHOOK_SECRET,
					webhooks: () => {
						throw new Error('must not run');
					},
				}),
			],
		});

		const missing = await getEndpoint(config, '/stripe/webhooks').handler(
			makeRequest('/stripe/webhooks', {
				body: signedEvent().payload,
				config,
				flexicms: makeFlexicms(),
			}),
		);
		expect(missing.status).toBe(200);
		expect(await missing.json()).toEqual({ received: true });

		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const signed = signedEvent();
		const invalid = await getEndpoint(config, '/stripe/webhooks').handler(
			makeRequest('/stripe/webhooks', {
				body: signed.payload,
				headers: {
					'stripe-signature': Stripe.webhooks.generateTestHeaderString({
						payload: signed.payload,
						secret: 'whsec_wrong',
						timestamp: Math.floor(Date.now() / 1000),
					}),
				},
				config,
				flexicms: makeFlexicms(),
			}),
		);
		expect(invalid.status).toBe(400);
		expect(await invalid.json()).toEqual({ received: true });
		expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('Error constructing Stripe event'));
		errorSpy.mockRestore();
	});

	it('returns immediately and runs function handlers asynchronously with Payload args', async () => {
		let received: Record<string, unknown> | undefined;
		let finished = false;
		let release!: () => void;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		const config = defineConfig({
			...makeConfig(),
			plugins: [
				stripePlugin({
					stripeSecretKey: API_KEY,
					stripeWebhooksEndpointSecret: WEBHOOK_SECRET,
					webhooks: async (args) => {
						received = args;
						await gate;
						finished = true;
					},
				}),
			],
		});
		const signed = signedEvent();
		const flexicms = makeFlexicms();
		const response = await getEndpoint(config, '/stripe/webhooks').handler(
			makeRequest('/stripe/webhooks', {
				body: signed.payload,
				headers: { 'stripe-signature': signed.signature },
				config,
				flexicms,
			}),
		);
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ received: true });
		expect(received).toBeUndefined();

		await waitFor(() => received !== undefined);
		expect(received?.config).toBe(config);
		expect(received?.flexicms).toBe(flexicms);
		expect((received?.event as Stripe.Event).type).toBe('payment_intent.succeeded');
		expect(received?.stripe).toBeTruthy();
		expect(received?.req).toBeTruthy();
		expect(received?.pluginConfig).toMatchObject({
			stripeSecretKey: API_KEY,
			stripeWebhooksEndpointSecret: WEBHOOK_SECRET,
		});
		release();
		await waitFor(() => finished);
	});

	it('dispatches map handlers by exact event type', async () => {
		const called: string[] = [];
		const config = defineConfig({
			...makeConfig(),
			plugins: [
				stripePlugin({
					stripeSecretKey: API_KEY,
					stripeWebhooksEndpointSecret: WEBHOOK_SECRET,
					webhooks: {
						'payment_intent.succeeded': ({ event }) => {
							called.push(event.type);
						},
						'customer.updated': ({ event }) => {
							called.push(event.type);
						},
					},
				}),
			],
		});
		const signed = signedEvent('payment_intent.succeeded');
		const response = await getEndpoint(config, '/stripe/webhooks').handler(
			makeRequest('/stripe/webhooks', {
				body: signed.payload,
				headers: { 'stripe-signature': signed.signature },
				config,
				flexicms: makeFlexicms(),
			}),
		);
		expect(response.status).toBe(200);
		await waitFor(() => called.length === 1);
		expect(called).toEqual(['payment_intent.succeeded']);
	});
});
