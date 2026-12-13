import type { Collection } from "@flexicms/core/flexi/types";

const pages: Collection = {
  slug: "pages",
  labels: { singular: "Page", plural: "Pages" },
  versions: { drafts: { autosave: true } },
  access: {
    read: ({ req }) => req.user
      ? true
      : { or: [{ _status: { equals: "published" } }, { _status: { exists: false } }] },
  },
  admin: {
    group: {
      en: "Content",
      es: "Contenido",
      ca: "Contingut",
    },
    // admin/preview: enlace directo a la vista de borrador del frontend.
    preview: (doc, { locale }) => {
      const query = locale ? `?locale=${encodeURIComponent(locale)}` : "";
      return `/preview/pages/${encodeURIComponent(String(doc.id))}${query}`;
    },
  },
  fields: [
    { name: "title", type: "text", label: "Title", required: true, localized: true },
    {
      type: "ui",
      label: "Ayuda",
      admin: {
        description:
          "El <strong>slug</strong> se autogenera del título. Puedes editarlo a mano desactivando la autogeneración. <a href=\"https://docs.astro.build\" target=\"_blank\">Docs</a>",
        className: "pages-slug-hint",
        style: { "border-left": "3px solid #2563eb" },
      },
    },
    {
      name: "slug",
      type: "slug",
      label: "Slug",
      useAsSlug: "title",
      lockName: "slug_locked",
      disableUnique: true,
      maxLength: 120,
      required: true,
      unique: true,
    },
    { name: "body", type: "textarea", label: "Body" },
    { name: "rich_body", type: "richText", label: "Rich body" },
    { name: "compact", type: "checkbox", label: "Diseño compacto" },
    {
      name: "sections",
      type: "blocks",
      label: "Secciones",
      labels: { singular: "Sección", plural: "Secciones" },
      blockReferences: ["richContent", "imageBlock"],
      // filterOptions: ({ siblingData }) =>
      //   siblingData.compact === true ? ["imageBlock"] : true,
    },
  ],
};

export default pages;
