import type { Collection } from "@flexicms/core/flexi/types";

const productCategories: Collection = {
  slug: "product_categories",
  labels: { singular: "Product Category", plural: "Product Categories" },
  access: {
    read: () => true
  },
  admin: {
    useAsTitle: "title",
    group: {
      en: "Content",
      es: "Contenido",
      ca: "Contingut",
    }
  },
  fields: [
    { name: "title", type: "text", label: "Title", required: true },
    { name: "slug", type: "slug", label: "Slug", required: true },
    { name: "body", type: "textarea", label: "Body" },
  ],
};

export default productCategories;
