import type { Collection } from "@flexicms/core/flexi/types";
import {
	validateProductPricing,
	preventDeleteProductWithVariants,
	validateProductVariantTypes,
	validateEuroCents,
	validateInventoryValue,
} from "@flexicms/core/commerce/product-variations";

const products: Collection = {
  slug: "products",
  labels: {
    singular: {
      en: "Product",
      es: "Producto",
      ca: "Producte",
    },
    plural: {
      en: "Products",
      es: "Productos",
      ca: "Productes",
    }
  },
  versions: { drafts: { autosave: true } },
  trash: true,
  orderable: true,
	access: {
  	read: ({req}) => {
 	    return true;
  	},
	},
	hooks: {
		beforeValidate: [validateProductVariantTypes, validateProductPricing],
		beforeDelete: [preventDeleteProductWithVariants],
  },
  admin: {
    useAsTitle: "title",
    defaultColumns: ["title", "slug", "priceInEUR"],
    group: "Ecommerce",
    description: "Products are the items you sell in your store. They can have multiple variants, each with its own options, inventory, and pricing.",
    pagination: {
      defaultLimit: 10,
      limits: [5, 10, 20, 50, 100],
    }
  },
  fields: [
    { name: "title", type: "text", label: "Title", required: true },
    {
      name: "test_field",
      type: "text",
      label: "Test field",
      admin: {
        placeholder: "This is a test field",
        description: "This is a test field for demonstration purposes",
      }
    },
    {
      name: "slug",
      type: "slug",
      label: "Slug",
      required: true,
      unique: true,
      admin: {
        position: "sidebar",
      }
    },
    { name: "body", type: "textarea", label: "Body" },
    {
      name: "categories",
      type: "relationship",
      label: "Categories",
      relationTo: "product_categories",
      hasMany: true,
      maxDepth: 1,
      admin: {
        position: "sidebar",
      }
    },
		{
			// Keep the legacy JSONB column during cutover; it is hidden and immutable
			// through the public API, and is never used by the new variation model.
			name: "options",
			type: "json",
			label: "Legacy variation options",
			hidden: true,
			writeProtected: true,
		},
		{
			name: "inventory",
			type: "number",
			label: "Inventory",
			defaultValue: 0,
			min: 0,
			validate: validateInventoryValue,
			admin: { condition: (data) => !Boolean(data.enableVariants) },
		},
		{
			name: "enableVariants",
			type: "checkbox",
			label: "Enable variants",
			defaultValue: false,
		},
		{
			name: "variantTypes",
			type: "relationship",
			label: "Variant types",
			relationTo: "variantTypes",
			hasMany: true,
			maxDepth: 1,
			admin: { condition: (data) => Boolean(data.enableVariants) },
		},
		{
			name: "variants",
			type: "join",
			label: "Variants",
			collection: "variants",
			on: "product",
			defaultLimit: 100,
			maxDepth: 1,
			orderable: true,
			admin: {
				defaultColumns: ["title", "options", "inventory", "priceInEUR", "active"],
				condition: (data) => Boolean(data.enableVariants) && Array.isArray(data.variantTypes) && data.variantTypes.length > 0,
				// components: {
				//   beforeInput: ["/src/custom-fields/CreateAllVariants.svelte"]
  		//   }
			},
		},
		{
			type: "row",
			fields: [
				{
  				name: "priceInEUREnabled",
  				type: "checkbox",
  				label: "Enable EUR price",
  				defaultValue: false,
  				admin: {
    			 //  components: {
        //       beforeInput: ["/src/custom-fields/BeforeInput.svelte"],
        //       Field: "/src/custom-fields/CustomCheckbox.svelte",
        //       afterInput: ["/src/custom-fields/AfterInput.svelte"]
    				// },
    			},
				},
				{
					name: "priceInEUR",
					type: "number",
					label: "Price (EUR cents)",
					min: 0,
					validate: validateEuroCents,
					admin: {
						description: "Importe en céntimos; 1890 representa 18,90 €.",
						condition: (_data, siblingData) => Boolean(siblingData.priceInEUREnabled),
						// field-components F5–F6: celda custom en el listado y
						// label/error/description custom en el form (solo rama estándar).
						components: {
							Cell: "/src/custom-fields/PriceCell.svelte",
							Label: "/src/custom-fields/PriceLabel.svelte",
							Error: "/src/custom-fields/PriceError.svelte",
							Description: "/src/custom-fields/PriceDescription.svelte",
						},
					},
				},
			],
		},
	],
};

export default products;
