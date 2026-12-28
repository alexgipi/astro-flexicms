import type { Collection, Field } from '@flexicms/core/flexi/types';

import type { SanitizedStripePluginConfig } from '../types';

interface Args {
	collection: Collection;
	pluginConfig: SanitizedStripePluginConfig;
	syncConfig: {
		stripeResourceType: string;
	};
}

export const getFields = ({ collection, pluginConfig, syncConfig }: Args): Field[] => {
	const stripeIDField: Field = {
		name: 'stripeID',
		type: 'text',
		access: {
			create: () => false,
			update: () => false,
		},
		admin: {
			position: 'sidebar',
			readOnly: true,
		},
		label: 'Stripe ID',
		saveToJWT: true,
	};

	const skipSyncField: Field = {
		name: 'skipSync',
		type: 'checkbox',
		access: {
			create: () => false,
			update: () => false,
		},
		admin: {
			position: 'sidebar',
			readOnly: true,
		},
		label: 'Skip Sync',
	};

	const docUrlField: Field = {
		name: 'docUrl',
		type: 'ui',
		admin: {
			position: 'sidebar',
			link: {
				valuePath: 'stripeID',
				hrefPrefix: `https://dashboard.stripe.com/${
					pluginConfig.isTestKey ? 'test/' : ''
				}${syncConfig.stripeResourceType}/`,
				label: 'View in Stripe',
			},
		},
	};

	return [...collection.fields, stripeIDField, skipSyncField, docUrlField];
};
