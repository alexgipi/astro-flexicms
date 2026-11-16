import type { Collection } from '@flexicms/core/flexi/types';
import { prepareVariantType, preventDeleteVariantType } from '@flexicms/core/commerce/product-variations';

const variantTypes: Collection = {
	slug: 'variantTypes',
	labels: { singular: 'Variant type', plural: 'Variant types' },
	access: { read: () => true },
	hooks: {
		beforeValidate: [prepareVariantType],
		beforeDelete: [preventDeleteVariantType],
	},
	admin: {
		useAsTitle: 'label',
		defaultColumns: ['label', 'name'],
		group: {
		  en: 'Catalog',
			es: 'Catálogo',
      ca: 'Catàleg',
		}
	},
	fields: [
		{ name: 'label', type: 'text', label: 'Label', required: true },
		{ name: 'name', type: 'text', label: 'Name', required: true, unique: true },
		{
			name: 'options',
			type: 'join',
			label: 'Options',
			collection: 'variantOptions',
			on: 'variantType',
			defaultLimit: 100,
			maxDepth: 2,
			admin: { defaultColumns: ['label', 'value'] },
		},
		// Storefront presentation extension retained from the existing app.
		{
			name: 'displayAs',
			type: 'select',
			label: 'Display as',
			defaultValue: 'dropdown',
			options: [
				{ label: 'Dropdown', value: 'dropdown' },
				{ label: 'Buttons', value: 'buttons' },
				{ label: 'Swatches', value: 'swatches' },
			],
		},
	],
};

export default variantTypes;
