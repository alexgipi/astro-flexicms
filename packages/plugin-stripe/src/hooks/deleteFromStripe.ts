import type { Collection, CollectionHookArgs } from '@flexicms/core/flexi/types';
import { APIError } from '@flexicms/core/local-api/errors';

import { createStripeClient } from '../stripeClient';
import type { StripePluginConfig } from '../types';

type HookArgs = CollectionHookArgs & {
	collection: Collection;
	pluginConfig?: StripePluginConfig;
};

export const deleteFromStripe = async (args: HookArgs): Promise<void> => {
	const { collection, doc, pluginConfig } = args;

	const { logs, sync } = pluginConfig || {};

	const collectionSlug = collection?.slug;
	const docRef = doc || {};

	if (logs) {
		console.info(
			`Document with ID: '${docRef?.id}' in collection: '${collectionSlug}' has been deleted, deleting from Stripe...`,
		);
	}

	if (process.env.NODE_ENV !== 'test') {
		if (logs) {
			console.info(`- Deleting Stripe document with ID: '${docRef.stripeID}'...`);
		}

		const syncConfig = sync?.find((conf) => conf.collection === collectionSlug);

		if (syncConfig) {
			try {
				const stripe = createStripeClient(pluginConfig?.stripeSecretKey || '');
				const resource = (stripe as any)[syncConfig.stripeResourceType];

				const found = await resource?.retrieve(docRef.stripeID);

				if (found) {
					await resource?.del(docRef.stripeID);
					if (logs) {
						console.info(
							`Successfully deleted Stripe document with ID: '${docRef.stripeID}'.`,
						);
					}
				} else {
					if (logs) {
						console.info(
							`- Stripe document with ID: '${docRef.stripeID}' not found, skipping...`,
						);
					}
				}
			} catch (error: unknown) {
				const msg = error instanceof Error ? error.message : error;
				throw new APIError(
					`Failed to delete Stripe document with ID: '${docRef.stripeID}': ${msg}`,
				);
			}
		}
	}
};
