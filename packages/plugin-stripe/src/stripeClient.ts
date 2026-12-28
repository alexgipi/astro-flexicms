import Stripe from 'stripe';

/** Payload 3.x pins this Stripe API version for hooks, proxy and webhooks. */
export const STRIPE_API_VERSION = '2022-08-01' as Stripe.LatestApiVersion;

export interface StripeAppInfo {
	name: string;
	url?: string;
}

/** Single server-side Stripe client factory (keeps tests offline via module mock). */
export function createStripeClient(stripeSecretKey: string, appInfo?: StripeAppInfo): Stripe {
	return new Stripe(stripeSecretKey, {
		apiVersion: STRIPE_API_VERSION,
		...(appInfo ? { appInfo } : {}),
	});
}
