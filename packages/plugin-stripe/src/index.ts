import { createStripePlugin, type StripePluginOptions } from './plugin';

export {
	type StripePluginOptions,
	type StripeRestAccessArgs,
	type StripeRestOptions,
	type StripeWebhookContext,
	type StripeWebhookHandler,
	type StripeWebhooksOptions,
} from './plugin';
export { stripeProxy } from './stripe-api';
export type { StripeProxy, StripeProxyArgs, StripeProxyResult } from './stripe-api';
export type { StripeSyncConfig, StripeSyncFieldMapping, StripeSyncResourceType } from './sync';

/** Creates a server-side Stripe plugin that adds only explicitly configured endpoints. */
export function stripePlugin(options: StripePluginOptions) {
	return createStripePlugin(options);
}
