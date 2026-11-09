import type { FlexiCmsConfig, Collection, CollectionField } from '@flexicms/core/flexi/types';

export const fieldsTestConfig: FlexiCmsConfig = {
	name: 'fields-int-test',
	db: {} as FlexiCmsConfig['db'],
	collections: [
		{
			slug: 'pages',
			labels: { singular: 'Page', plural: 'Pages' },
			fields: [
				{ name: 'title', type: 'text', label: 'Title', required: true },
				{ name: 'slug', type: 'text', label: 'Slug', unique: true },
			],
		} as Collection,
	],
};

export const fieldsFixture = {
	config: fieldsTestConfig,
	collection: fieldsTestConfig.collections[0] as Collection,
	fields: (fieldsTestConfig.collections[0] as Collection).fields as CollectionField[],
};
