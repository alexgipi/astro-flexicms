import type {
	Collection,
	Endpoint,
	FlexiCmsConfig,
	FlexiCmsPlugin,
} from '@flexicms/core/flexi/types';

import { getFields } from './fields/getFields';
import { createNewInStripe } from './hooks/createNewInStripe';
import { deleteFromStripe } from './hooks/deleteFromStripe';
import { syncExistingWithStripe } from './hooks/syncExistingWithStripe';
import { stripeREST } from './routes/rest';
import { stripeWebhooks } from './routes/webhooks';
import type { SanitizedStripePluginConfig, StripePluginConfig } from './types';
import { sanitizeStripeRESTConfig } from './utilities/sanitizeStripeRESTConfig';

export { stripeProxy } from './utilities/stripeProxy';

export const stripePlugin = (incomingStripeConfig: StripePluginConfig) => {
	const plugin: FlexiCmsPlugin = (config: FlexiCmsConfig): FlexiCmsConfig => {
		const { collections } = config;

		// set config defaults here
		const pluginConfig: SanitizedStripePluginConfig = {
			...incomingStripeConfig,
			rest: sanitizeStripeRESTConfig({ rest: incomingStripeConfig?.rest }),
			sync: incomingStripeConfig?.sync || [],
		};

		const nextCollections = (collections ?? []).map((collection) => {
			const { hooks: existingHooks } = collection;

			const syncConfig = pluginConfig.sync?.find((sync) => sync.collection === collection.slug);

			if (!syncConfig) {
				return collection;
			}

			const fields = getFields({
				collection,
				pluginConfig,
				syncConfig,
			});

			const updatedCollection: Collection = {
				...collection,
				fields,
				hooks: {
					...(existingHooks || {}),
					afterDelete: [
						...(existingHooks?.afterDelete || []),
						(args) =>
							deleteFromStripe({
								...args,
								collection: updatedCollection,
								pluginConfig,
							}),
					],
					beforeChange: [
						...(existingHooks?.beforeChange || []),
						(args) =>
							syncExistingWithStripe({
								...args,
								collection: updatedCollection,
								pluginConfig,
							}),
					],
					beforeValidate: [
						...(existingHooks?.beforeValidate || []),
						(args) =>
							createNewInStripe({
								...args,
								collection: updatedCollection,
								pluginConfig,
							}),
					],
				},
			};

			return updatedCollection;
		});

		const endpoints: Endpoint[] = [...(config?.endpoints || [])];

		const effectiveConfig: FlexiCmsConfig = {
			...config,
			collections: nextCollections,
			endpoints,
		};

		endpoints.push({
			handler: async (req) => {
				const res = await stripeWebhooks({
					config: effectiveConfig,
					pluginConfig,
					req,
				});

				return res;
			},
			method: 'post',
			path: '/stripe/webhooks',
		});

		if (pluginConfig.rest) {
			endpoints.push({
				handler: async (req) => {
					const res = await stripeREST({
						pluginConfig,
						req,
					});

					return res;
				},
				method: 'post',
				path: '/stripe/rest',
			});
		}

		return effectiveConfig;
	};

	return Object.assign(plugin, { slug: '@flexicms/plugin-stripe' });
};
