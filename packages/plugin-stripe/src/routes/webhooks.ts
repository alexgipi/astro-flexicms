import type Stripe from 'stripe';

import type { FlexiCmsConfig, FlexiCmsRequest } from '@flexicms/core/flexi/types';

import { createStripeClient } from '../stripeClient';
import type { StripePluginConfig, StripeWebhookHandlers } from '../types';
import { handleWebhooks } from '../webhooks/index';

type WaitUntil = (promise: Promise<void>) => Promise<void> | void;

const dynamicImport = async <T>(modulePath: string): Promise<T> =>
	import(/* @vite-ignore */ modulePath) as Promise<T>;

export const stripeWebhooks = async (args: {
	config: FlexiCmsConfig;
	pluginConfig: StripePluginConfig;
	req: FlexiCmsRequest;
}): Promise<Response> => {
	const { config, pluginConfig, req } = args;
	let returnStatus = 200;

	const { stripeSecretKey, stripeWebhooksEndpointSecret, webhooks } = pluginConfig;

	if (stripeWebhooksEndpointSecret) {
		const stripe = createStripeClient(stripeSecretKey, {
			name: 'FlexiCMS Stripe Plugin',
		});

		const body = await req.text();
		const stripeSignature = req.headers.get('stripe-signature');

		if (stripeSignature) {
			let event: Stripe.Event | undefined;

			try {
				event = stripe.webhooks.constructEvent(body, stripeSignature, stripeWebhooksEndpointSecret);
			} catch (err: unknown) {
				const msg: string = err instanceof Error ? err.message : JSON.stringify(err);
				console.error(`Error constructing Stripe event: ${msg}`);
				returnStatus = 400;
			}

			if (event) {
				const fireWebhooks = async () => {
					await handleWebhooks({
						config,
						event,
						flexicms: req.flexicms,
						pluginConfig,
						req,
						stripe,
					});

					// Fire external webhook handlers if they exist
					if (typeof webhooks === 'function') {
						await webhooks({
							config,
							event,
							flexicms: req.flexicms,
							pluginConfig,
							req,
							stripe,
						});
					}

					if (webhooks && typeof webhooks === 'object') {
						const webhookEventHandler = (webhooks as StripeWebhookHandlers)[event.type];
						if (typeof webhookEventHandler === 'function') {
							await webhookEventHandler({
								config,
								event,
								flexicms: req.flexicms,
								pluginConfig,
								req,
								stripe,
							});
						}
					}
				};

				/**
				 * Run webhook handlers asynchronously. This allows the request to immediately return a 2xx status code to Stripe without waiting for the webhook handlers to complete.
				 * This is important because Stripe will retry the webhook if it doesn't receive a 2xx status code within the 10-20 second timeout window.
				 *
				 * To do this in Vercel environments, conditionally import the `waitUntil` function from `@vercel/functions`.
				 * If it exists, use it to wrap `fireWebhooks` to ensure it completes after the response is sent.
				 * Otherwise, run `fireWebhooks` directly and void the promise to prevent the response from waiting.
				 * @link https://docs.stripe.com/webhooks#acknowledge-events-immediately
				 */
				void (async () => {
					let waitUntil: WaitUntil = (promise) => promise;

					try {
						const { waitUntil: importedWaitUntil } = await dynamicImport<{
							waitUntil: WaitUntil;
						}>('@vercel/functions');
						waitUntil = importedWaitUntil;
					} catch (_err) {
						// silently fail - @vercel/functions is not installed
					}

					void waitUntil(fireWebhooks());
				})();
			}
		}
	}

	return Response.json(
		{ received: true },
		{
			status: returnStatus,
		},
	);
};
