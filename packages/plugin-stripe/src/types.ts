import type Stripe from 'stripe';

import type { FlexiCmsConfig, FlexiCmsRequest } from '@flexicms/core/flexi/types';
import type { FlexiCms } from '@flexicms/core/local-api/types';

export type StripeWebhookHandler<T = any> = (args: {
	config: FlexiCmsConfig;
	event: T;
	flexicms: FlexiCms;
	pluginConfig?: StripePluginConfig;
	req: FlexiCmsRequest;
	stripe: Stripe;
}) => Promise<void> | void;

export type StripeWebhookHandlers = {
	[webhookName: string]: StripeWebhookHandler;
};

export type FieldSyncConfig = {
	fieldPath: string;
	stripeProperty: string;
};

export type SyncConfig = {
	collection: string;
	fields: FieldSyncConfig[];
	stripeResourceType: 'customers' | 'products';
	stripeResourceTypeSingular: 'customer' | 'product';
};

export type StripeRESTAccess = (args: { req: FlexiCmsRequest }) => boolean | Promise<boolean>;

export type StripeRESTConfig = {
	access?: StripeRESTAccess;
	allowedMethods: readonly string[];
};

export type StripePluginConfig = {
	isTestKey?: boolean;
	logs?: boolean;
	rest?: StripeRESTConfig;
	stripeSecretKey: string;
	stripeWebhooksEndpointSecret?: string;
	sync?: SyncConfig[];
	webhooks?: StripeWebhookHandler | StripeWebhookHandlers;
};

export type SanitizedStripePluginConfig = {
	rest?: StripeRESTConfig;
	sync: SyncConfig[];
} & Omit<StripePluginConfig, 'rest' | 'sync'>;

export type StripeProxy = (args: {
	stripeArgs: any[];
	stripeMethod: string;
	stripeSecretKey: string;
}) => Promise<{
	data?: any;
	message?: string;
	status: number;
}>;
