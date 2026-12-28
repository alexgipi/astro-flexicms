import type { StripeWebhookHandler, SyncConfig } from '../types';
import { logError, logInfo } from '../utilities/logging';

type HandleDeleted = (
	args: {
		resourceType: string;
		syncConfig: SyncConfig;
	} & Parameters<StripeWebhookHandler>[0],
) => Promise<void>;

export const handleDeleted: HandleDeleted = async (args) => {
	const { event, flexicms, pluginConfig, resourceType, syncConfig } = args;

	const collectionSlug = syncConfig?.collection;

	const {
		id: stripeID,
		object: eventObject, // use this to determine if this is a nested field
	}: any = event?.data?.object || {};

	// if the event object and resource type don't match, this deletion was not top-level
	const isNestedDelete = eventObject !== resourceType;

	if (isNestedDelete) {
		logInfo(
			pluginConfig,
			`- This deletion occurred on a nested field of ${resourceType}. Nested fields are not yet supported.`,
		);
	}

	if (!isNestedDelete) {
		logInfo(
			pluginConfig,
			`- A '${resourceType}' resource was deleted in Stripe, now deleting '${collectionSlug}' document in FlexiCMS with Stripe ID: '${stripeID}'...`,
		);

		try {
			const flexicmsQuery = await flexicms.find({
				collection: collectionSlug,
				limit: 1,
				pagination: false,
				where: {
					stripeID: {
						equals: stripeID,
					},
				},
			});

			const foundDoc = flexicmsQuery.docs[0] as Record<string, unknown> | undefined;

			if (!foundDoc) {
				logInfo(
					pluginConfig,
					`- Nothing to delete, no existing document found with Stripe ID: '${stripeID}'.`,
				);
			}

			if (foundDoc) {
				logInfo(pluginConfig, `- Deleting FlexiCMS document with ID: '${foundDoc.id}'...`);

				try {
					await flexicms.delete({
						id: foundDoc.id as string,
						collection: collectionSlug,
					});

					// NOTE: the `afterDelete` hook will trigger, which will attempt to delete the document from Stripe and safely error out
					// There is no known way of preventing this from happening. In other hooks we use the `skipSync` field, but here the document is already deleted.
					logInfo(
						pluginConfig,
						`- Successfully deleted FlexiCMS document with ID: '${foundDoc.id}'.`,
					);
				} catch (error: unknown) {
					const msg = error instanceof Error ? error.message : error;
					logError(pluginConfig, `Error deleting document: ${msg}`);
				}
			}
		} catch (error: unknown) {
			const msg = error instanceof Error ? error.message : error;
			logError(pluginConfig, `Error deleting document: ${msg}`);
		}
	}
};
