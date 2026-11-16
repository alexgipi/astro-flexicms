import type { Collection } from '@flexicms/core/flexi/types';
import {
	prepareVariantOption,
	preventDeleteVariantOption,
} from '@flexicms/core/commerce/product-variations';

const variantOptions: Collection = {
	slug: 'variantOptions',
	labels: { singular: 'Variant option', plural: 'Variant options' },
	access: { read: () => true },
	hooks: {
		beforeValidate: [prepareVariantOption],
		beforeDelete: [preventDeleteVariantOption],
	},
	admin: {
		useAsTitle: 'label',
		defaultColumns: ['label', 'value', 'variantType'],
		group: {
		  en: 'Catalog',
			es: 'Catálogo',
      ca: 'Catàleg',
		}
	},
	fields: [
		{
			name: 'variantType',
			type: 'relationship',
			label: 'Variant type',
			relationTo: 'variantTypes',
			required: true,
			maxDepth: 1,
			admin: { readOnly: true },
		},
		{ name: 'label', type: 'text', label: 'Label', required: true },
		{ name: 'value', type: 'text', label: 'Value', required: true },
		// Optional application extensions retained from the previous storefront model.
		{ name: 'swatchColor', type: 'text', label: 'Swatch color' },
		{
			name: 'image',
			type: 'upload',
			label: 'Image',
			relationTo: 'media',
			displayPreview: true,
			maxDepth: 1,
		},
		{ name: 'valueKey', type: 'text', label: 'Internal value key', hidden: true, unique: true },
	],
};

export default variantOptions;
