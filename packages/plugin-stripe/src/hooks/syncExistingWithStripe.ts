import type { Collection, CollectionHookArgs } from '@flexicms/core/flexi/types';
import { APIError } from '@flexicms/core/local-api/errors';

import { createStripeClient } from '../stripeClient';
import type { StripePluginConfig } from '../types';
import { getSyncedFields } from '../utilities/deepen';
import { logError, logInfo } from '../utilities/logging';

type HookArgs = CollectionHookArgs & {
	collection: Collection;
	pluginConfig?: StripePluginConfig;
};

export const syncExistingWithStripe = async (args: HookArgs): Promise<Record<string, unknown>> => {
	const { collection, data, operation, pluginConfig } = args;

	const { logs, sync } = pluginConfig || {};

	const collectionSlug = collection?.slug;
	const dataRef = data || {};

	if (process.env.NODE_ENV !== 'test' && !dataRef.skipSync) {
		const syncConfig = sync?.find((conf) => conf.collection === collectionSlug);

		if (syncConfig) {
			if (operation === 'update') {
				// combine all fields of this object and match their respective values within the document
				const syncedFields = getSyncedFields({
					data: dataRef,
					fields: syncConfig.fields,
					source: 'payload',
				});

				if (logs) {
					console.info(
						`A '${collectionSlug}' document has changed in FlexiCMS with ID: '${args.originalDoc?.id}', syncing with Stripe...`,
					);
				}

				if (!dataRef.stripeID) {
					// NOTE: the "beforeValidate" hook populates this
					if (logs) {
						console.error(`- There is no Stripe ID for this document, skipping.`);
					}
				} else {
					if (logs) {
						console.info(`- Syncing to Stripe resource with ID: '${dataRef.stripeID}'...`);
					}

					try {
						const stripe = createStripeClient(pluginConfig?.stripeSecretKey || '');
						const stripeResource = await (stripe as any)[syncConfig?.stripeResourceType]?.update(
							dataRef.stripeID,
							syncedFields,
						);

						if (logs) {
							console.info(
								`Successfully synced Stripe resource with ID: '${stripeResource.id}'.`,
							);
						}
					} catch (error: unknown) {
						const msg = error instanceof Error ? error.message : error;
						throw new APIError(
							`Failed to sync document with ID: '${dataRef.id}' to Stripe: ${msg}`,
						);
					}
				}
			}
		}
	}

	// Set back to 'false' so that all changes continue to sync to Stripe
	dataRef.skipSync = false;

	return dataRef;
};
