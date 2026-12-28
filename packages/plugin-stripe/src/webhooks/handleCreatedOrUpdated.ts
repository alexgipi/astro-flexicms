import { randomUUID } from 'node:crypto';

import type { StripeWebhookHandler, SyncConfig } from '../types';
import { deepen, getSyncedFields } from '../utilities/deepen';
import { logError, logInfo } from '../utilities/logging';

type HandleCreatedOrUpdated = (
	args: {
		resourceType: string;
		syncConfig: SyncConfig;
	} & Parameters<StripeWebhookHandler>[0],
) => Promise<void>;

export const handleCreatedOrUpdated: HandleCreatedOrUpdated = async (args) => {
	const { config: flexicmsConfig, event, flexicms, pluginConfig, resourceType, syncConfig } = args;

	const stripeDoc: any = event?.data?.object || {};

	const { id: stripeID, object: eventObject } = stripeDoc;

	// NOTE: the Stripe API does not nest fields, everything is an object at the top level
	// if the event object and resource type don't match, this change was not top-level
	const isNestedChange = eventObject !== resourceType;

	if (isNestedChange) {
		logInfo(
			pluginConfig,
			`- This change occurred on a nested field of ${resourceType}. Nested fields are not yet supported in auto-sync but can be manually setup.`,
		);
	}

	if (!isNestedChange) {
		logInfo(pluginConfig, `- A new document was created or updated in Stripe, now syncing to FlexiCMS...`);

		const collectionSlug = syncConfig?.collection;

		const isAuthCollection = Boolean(
			flexicmsConfig?.collections?.find((collection) => collection.slug === collectionSlug)?.auth,
		);

		// First, search for an existing document in FlexiCMS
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

		// combine all properties of the Stripe doc and match their respective fields within the document
		let syncedData = getSyncedFields({
			data: stripeDoc,
			fields: syncConfig.fields,
			source: 'stripe',
		});

		syncedData = deepen({
			...syncedData,
			skipSync: true,
			stripeID,
		});

		if (!foundDoc) {
			logInfo(
				pluginConfig,
				`- No existing '${collectionSlug}' document found with Stripe ID: '${stripeID}', creating new...`,
			);

			// auth docs must use unique emails
			let authDoc: Record<string, unknown> | null = null;

			if (isAuthCollection) {
				try {
					if (stripeDoc?.email) {
						const authQuery = await flexicms.find({
							collection: collectionSlug,
							limit: 1,
							pagination: false,
							where: {
								email: {
									equals: stripeDoc.email,
								},
							},
						});

						authDoc = (authQuery.docs[0] as Record<string, unknown> | undefined) ?? null;

						if (authDoc) {
							logInfo(
								pluginConfig,
								`- Account already exists with e-mail: ${stripeDoc.email}, updating now...`,
							);

							// account exists by email, so update it instead
							try {
								await flexicms.update({
									id: authDoc.id as string,
									collection: collectionSlug,
									data: syncedData,
								});

								logInfo(
									pluginConfig,
									`Successfully updated '${collectionSlug}' document in FlexiCMS with ID: '${authDoc.id}'.`,
								);
							} catch (err: unknown) {
								const msg = err instanceof Error ? err.message : err;
								logError(pluginConfig, `- Error updating existing '${collectionSlug}' document: ${msg}`);
							}
						}
					} else {
						logError(
							pluginConfig,
							`No email was provided from Stripe, cannot create new '${collectionSlug}' document.`,
						);
					}
				} catch (error: unknown) {
					const msg = error instanceof Error ? error.message : error;
					logError(pluginConfig, `Error looking up '${collectionSlug}' document in FlexiCMS: ${msg}`);
				}
			}

			if (!isAuthCollection || (isAuthCollection && !authDoc)) {
				try {
					logInfo(
						pluginConfig,
						`- Creating new '${collectionSlug}' document in FlexiCMS with Stripe ID: '${stripeID}'.`,
					);

					// generate a strong, unique password for the new user
					const password: string = randomUUID();

					await flexicms.create({
						collection: collectionSlug,
						data: {
							...syncedData,
							password,
							passwordConfirm: password,
						},
						disableVerificationEmail: isAuthCollection ? true : undefined,
					});

					logInfo(
						pluginConfig,
						`Successfully created new '${collectionSlug}' document in FlexiCMS with Stripe ID: '${stripeID}'.`,
					);
				} catch (error: unknown) {
					const msg = error instanceof Error ? error.message : error;
					logError(pluginConfig, `Error creating new document in FlexiCMS: ${msg}`);
				}
			}
		} else {
			logInfo(
				pluginConfig,
				`- Existing '${collectionSlug}' document found in FlexiCMS with Stripe ID: '${stripeID}', updating now...`,
			);

			try {
				await flexicms.update({
					id: foundDoc.id as string,
					collection: collectionSlug,
					data: syncedData,
				});

				logInfo(
					pluginConfig,
					`Successfully updated '${collectionSlug}' document in FlexiCMS from Stripe ID: '${stripeID}'.`,
				);
			} catch (error: unknown) {
				const msg = error instanceof Error ? error.message : error;
				logError(pluginConfig, `Error updating '${collectionSlug}' document in FlexiCMS: ${msg}`);
			}
		}
	}
};
