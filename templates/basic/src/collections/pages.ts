import type { Collection } from "@flexicms/core/flexi/types";
import { generatePreviewPath } from "../utilities/generatePreviewPath";

const pages: Collection = {
  slug: "pages",
  labels: { singular: "Page", plural: "Pages" },
  versions: { drafts: { autosave: {interval: 300} } },
  access: {
    read: ({ req }) => req.user
      ? true
      : { or: [{ _status: { equals: "published" } }, { _status: { exists: false } }] },
  },
  admin: {
    useAsTitle: "title",
    group: {
      en: "Content",
      es: "Contenido",
      ca: "Contingut",
    },
    // admin/preview: el enlace y el iframe de Live Preview comparten el mismo
    // funnel `/preview` (estilo Payload); el funnel redirige a la ruta real
    // (`/<slug>?draft=true`), que resuelve el borrador con la sesión.
    preview: (doc, { locale }) =>
      generatePreviewPath({
        collection: "pages",
        slug: typeof doc.slug === "string" ? doc.slug : null,
        locale,
      }),
  },
  fields: [
    {
      name: "title",
      type: "text",
      label: "Title",
      required: true,
      localized: true,
      // field-ai (spec specs/ai/field-ai R8.1): built-ins de texto + ask +
      // una acción custom con input (popover prompt + Generar) y una built-in
      // desactivada. Sin AI_GATEWAY_API_KEY el plugin no se aplica y la config
      // no muestra acciones de IA.
      ai: {
        enabled: true,
        actions: {
          shorten: false,
          ask: {
            enabled: true,
            label: {
              en: "Ask AI about the title",
              es: "Preguntar a la IA sobre el título",
            },
          },
          seoTitle: {
            label: { en: "Suggest SEO title", es: "Sugerir título SEO" },
            description:
              "Generate a concise SEO title from the current title and keywords.",
            scopes: ["field"],
            input: [
              {
                name: "keywords",
                type: "text",
                label: { en: "Keywords", es: "Palabras clave" },
                required: true,
                placeholder: "fibonacci, secuencia, matemáticas",
              },
            ],
            prompt:
              "Generate one concise SEO title (max 60 characters) for the page title in {{field}} using these keywords: {{input}}. Return only the title.",
          },
        },
      },
    },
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
    {
      name: "rich_body",
      type: "richText",
      label: "Rich body",
      blockReferences: ["richContent", "imageBlock"],
      // field-ai + richtext-editing R7.1: built-ins inline del editor con una
      // instrucción propia del sitio.
      ai: {
        enabled: true,
        instructions:
          "Mantén un tono cercano y claro, coherente con el contenido del sitio; no inventes datos ni enlaces.",
      },
      admin: {
        initBlocksCollapsed: true,
      }
    },
    { name: "compact", type: "checkbox", label: "Diseño compacto" },
    {
      name: "sections",
      type: "blocks",
      label: "Secciones",
      labels: { singular: "Sección", plural: "Secciones" },
      blockReferences: ["richContent", "imageBlock"],
      // blocks: [
      //   {
      //     slug: "featuredCategory",
      //     fields: [{
      //       name: "name",
      //       type: "text",
      //     }]
      //   },
      //   {
      //     slug: "featuredPost",
      //     fields: [{
      //       name: "name",
      //       type: "text",
      //     }]
      //   }
      // ],
      admin: {
        initCollapsed: true,
      }
      // filterOptions: ({ siblingData }) =>
      //   siblingData.compact === true ? ["imageBlock"] : true,
    },
    {
      name: "links",
      type: "array",
      maxRows: 2,
      fields: [
        {
          name: "href",
          type: "text",
          required:true,
        },
        {
          name: "label",
          type: "text"
        }
      ],
      admin: {
        initCollapsed: true,
      }
    },
    {
      type: "collapsible",
      label: ({ data }) => data?.aux_title || {
        es: "Contenido auxiliar",
        en: "Auxiliar content"
      },
      admin: { initCollapsed: true },
      fields: [
        { name: "aux_title", type: "text", label: "Título auxiliar" },
        { name: "aux_note", type: "textarea", label: "Nota auxiliar" },
      ],
    },
    {
      name: "enabled",
      type: "checkbox",
      label: {
        es: "Activo",
        en: "Enabled"
      }
    },
    {
      name: 'type',
      type: 'select',
      defaultValue: 'lowImpact',
      label: 'Type',
      options: [
        {
          label: 'None',
          value: 'none',
        },
        {
          label: 'High Impact',
          value: 'highImpact',
        },
        {
          label: 'Medium Impact',
          value: 'mediumImpact',
        },
        {
          label: 'Low Impact',
          value: 'lowImpact',
        },
      ],
      required: true,
    },
    {
      name: "category",
      type: "radio",
      label: "Category",
      options: [
        { label: "Noticias", value: "news" },
        { label: "Guías", value: "guides" },
        { label: "Reseñas", value: "reviews" },
      ],
      admin: { layout: "vertical" },
    },
    {
      name: "tags",
      type: "select",
      label: "Tags",
      hasMany: true,
      options: [
        { label: "Guía", value: "guide" },
        { label: "Tutorial", value: "tutorial" },
        { label: "Referencia", value: "reference" },
      ],
    },
    {
      name: "metadata",
      type: "json",
      label: "Metadata",
      defaultValue: {},
    },
    {
      name: "snippet",
      type: "code",
      label: "Snippet",
      admin: { language: "typescript" },
    },
    {
      name: "featured_image",
      type: "upload",
      label: "Featured Image",
      relationTo: "media",
      admin: {
        description: "This image will be used as the featured image for the page.",
      },
    },
    {
      name: "related_content",
      type: "relationship",
      label: "Related content",
      relationTo: ["posts", "pages"],
      hasMany: true,
      admin: {
        description: "Select related posts and pages to display on this page.",
      },
    }
  ],
};

export default pages;
