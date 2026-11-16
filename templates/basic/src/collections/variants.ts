import type { Collection } from '@flexicms/core/flexi/types';
import { prepareVariant } from '@flexicms/core/commerce/product-variations';

const validateEuroCents = (value: unknown): true | string => {
	if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) return true;
	const parsed = typeof value === 'number' ? value : Number(value);
	if (!Number.isSafeInteger(parsed)) return 'El importe debe ser un entero en céntimos de EUR.';
	return parsed >= 0 ? true : 'El importe no puede ser negativo.';
};

const validateInventory = (value: unknown): true | string => {
	if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) return true;
	const parsed = typeof value === 'number' ? value : Number(value);
	if (!Number.isSafeInteger(parsed)) return 'Las existencias deben ser un número entero.';
	return parsed >= 0 ? true : 'Las existencias no pueden ser negativas.';
};

const variants: Collection = {
	slug: 'variants',
	labels: { singular: 'Variant', plural: 'Variants' },
	versions: { drafts: { autosave: true } },
	access: { read: () => true },
	hooks: {
	  beforeValidate: [prepareVariant],
		beforeChange: [
      ({ data }:any) => {
        data.inventory = 100
        console.log({data: data})
        return data;
      },
    ],
	},
	admin: {
		useAsTitle: 'title',
		defaultColumns: ['title', 'product', 'options', 'inventory', 'priceInEUR', 'active'],
		group: {
		  en: 'Catalog',
			es: 'Catálogo',
      ca: 'Catàleg',
		}
	},
	fields: [
		{
			name: 'title',
			type: 'text',
			label: 'Title',
			admin: {
				description: 'Se genera en vivo a partir del producto y las opciones seleccionadas.',
				readOnly: true,
			},
		},
		{
			name: 'product',
			type: 'relationship',
			label: 'Product',
			relationTo: 'products',
			required: true,
			index: true,
			maxDepth: 0,
			admin: { position: 'sidebar', readOnly: true },
		},
		{
			name: 'options',
			type: 'relationship',
			label: 'Variant options',
			relationTo: 'variantOptions',
			hasMany: true,
			required: true,
			maxDepth: 1,
			admin: {
			  // components: {
					// Field: "/src/custom-fields/CustomField.svelte"
			  // }
			}
		},
		{
			name: 'inventory',
			type: 'number',
			label: 'Inventory',
			defaultValue: 0,
			min: 0,
			validate: validateInventory,
		},
		{
		  name: 'priceInEUREnabled',
			type: 'checkbox',
			label: 'Enable EUR price',
			admin: {
			  components: {
					Field: "/src/custom-fields/CustomCheckbox.svelte"
				}
			}
		},
		{
			name: 'priceInEUR',
			type: 'number',
			label: 'Price (EUR cents)',
			min: 0,
			validate: validateEuroCents,
			admin: {
				description: 'Importe en céntimos; 1890 representa 18,90 €.',
				condition: (_data, siblingData) => Boolean(siblingData.priceInEUREnabled),
			},
		},
		{
			name: 'sku',
			type: 'text',
			label: 'SKU',
			required: true,
			unique: true,
		},
		{
			name: 'compareAtPriceInEUR',
			type: 'number',
			label: 'Compare-at price (EUR cents)',
			min: 0,
			validate: validateEuroCents,
		},
		{ name: 'active', type: 'checkbox', label: 'Active', defaultValue: true },
		{ name: 'barcode', type: 'text', label: 'Barcode' },
		{
			name: 'image',
			type: 'upload',
			label: 'Variant image',
			relationTo: 'media',
			displayPreview: true,
			maxDepth: 1,
		},
		{ name: 'combinationKey', type: 'text', label: 'Internal combination key', hidden: true, unique: true },
	],
};

export default variants;
