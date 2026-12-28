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

export const createNewInStripe = async (args: HookArgs): Promise<Record<string, unknown>> => {
	const { collection, data, operation, pluginConfig, req } = args;

	const { logs, sync } = pluginConfig || {};

	const flexicms = req?.flexicms;

	const dataRef = data || {};

	if (process.env.NODE_ENV === 'test') {
		dataRef.stripeID = 'test';
		return dataRef;
	}

	if (flexicms) {
		if (data?.skipSync) {
			logInfo(pluginConfig, `Bypassing collection-level hooks.`);
		} else {
			// initialize as 'false' so that all FlexiCMS events sync to Stripe
			// then conditionally set to 'true' for events that originate from webhooks
			// this will prevent webhook events from triggering an unnecessary sync / infinite loop
			dataRef.skipSync = false;

			const collectionSlug = collection?.slug;
			const syncConfig = sync?.find((conf) => conf.collection === collectionSlug);

			if (syncConfig) {
				const syncedFields = getSyncedFields({
					data: dataRef,
					fields: syncConfig.fields,
					source: 'payload',
				});

				const stripe = createStripeClient(pluginConfig?.stripeSecretKey || '');
				const resource = (stripe as any)[syncConfig.stripeResourceType];

				if (operation === 'update') {
					if (logs) {
						console.info(
							`A '${collectionSlug}' document has changed in FlexiCMS with ID: '${data?.id}', syncing with Stripe...`,
						);
					}

					// NOTE: the Stripe document will be created here if no stripeID exists
					if (!dataRef.stripeID) {
						try {
							const stripeResource = await resource?.create(syncedFields);

							if (logs) {
								console.info(
									`Successfully created new '${syncConfig.stripeResourceType}' resource in Stripe with ID: '${stripeResource.id}'.`,
								);
							}

							dataRef.stripeID = stripeResource.id;

							// NOTE: this is to prevent sync in the "beforeChange" hook
							dataRef.skipSync = true;
						} catch (error: unknown) {
							const msg = error instanceof Error ? error.message : error;
							logError(pluginConfig, `- Error creating Stripe document: ${msg}`);
						}
					}
				}

				if (operation === 'create') {
					if (logs) {
						console.info(
							`A new '${collectionSlug}' document was created in FlexiCMS with ID: '${data?.id}', syncing with Stripe...`,
						);
					}

					try {
						if (logs) {
							console.info(
								`- Creating new '${syncConfig.stripeResourceType}' resource in Stripe...`,
							);
						}

						const stripeResource = await resource?.create(syncedFields);

						if (logs) {
							console.info(
								`Successfully created new '${syncConfig.stripeResourceType}' resource in Stripe with ID: '${stripeResource.id}'.`,
							);
						}

						dataRef.stripeID = stripeResource.id;

						// IMPORTANT: this is to prevent sync in the "beforeChange" hook
						dataRef.skipSync = true;
					} catch (error: unknown) {
						const msg = error instanceof Error ? error.message : error;
						throw new APIError(
							`Failed to create new '${syncConfig.stripeResourceType}' resource in Stripe: ${msg}`,
						);
					}
				}
			}
		}
	}

	return dataRef;
};
