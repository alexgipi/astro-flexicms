import { addDataAndFileToRequest } from "@flexicms/core/api/custom-endpoints";
import type { Collection, CollectionHooks } from "@flexicms/core/flexi/types";
import { generatePreviewPath } from "../utilities/generatePreviewPath";

const postsHooks: CollectionHooks = {
  beforeOperation: [
    ({ operation, args }) => {
      // console.log("[posts:hook] beforeOperation", operation, JSON.stringify(args));
    },
  ],
  beforeValidate: [
    // ({ data }) => {
    //   const d = { ...(data ?? {}) };
    //   if (typeof d.title === "string") d.title = d.title.trim();
    //   return d;
    // },
  ],
  beforeChange: [
    ({ data }) => {
      const d = { ...(data ?? {}) };
      if (typeof d.title === "string") d.title = d.title.replace(/\s+/g, " ").trim();
      return d;
    },
  ],
  beforeRead: [
    ({ doc, query }) => {
      // console.log("[posts:hook] beforeRead", String(doc?.id), JSON.stringify(query));
      return doc;
    },
  ],
  afterRead: [({ doc }) => (doc ? { ...doc, hooked_after_read: true } : undefined)],
  afterChange: [
    ({ doc, previousDoc, req }) => {
      // console.log({req: req?.flexicms});
    return ({
      ...(doc ?? {}),
      hooked_after_change: true,
      ...(previousDoc?.title !== undefined ? { hooked_prev_title: previousDoc.title } : {}),
    })},
  ],
  beforeDelete: [({ id }) => console.log("[posts:hook] beforeDelete", id)],
  afterDelete: [({ id }) => console.log("[posts:hook] afterDelete", id)],
  afterOperation: [({ operation, result }) => {
     // console.log("[posts:hook] afterOperation", operation, result)
  }],
  afterError: [
    ({ error, result }) => {
      console.log("[posts:hook] afterError", error?.message);
      return result;
    },
  ],
};

const posts: Collection = {
  slug: "posts",
  labels: {
    singular: {
      es: "Artículo",
      en: "Post",
      ca: "Article",
    },
    plural: {
      es: "Artículos",
      en: "Posts",
      ca: "Articles",
    }
  },
  versions: { drafts: { autosave: {interval: 800} } },
  access: { read: () => true },
  hooks: postsHooks,
  endpoints: [
    {
      path: "/:id/tracking",
      method: "get",
      handler: async (req) => {
        const post = await req.flexicms.findByID({
          collection: "posts",
          id: req.routeParams.id as string,
          disableErrors: true,
        });
        return Response.json({ id: req.routeParams.id, exists: Boolean(post) });
      },
    },
    {
      path: "/whoami",
      method: "get",
      handler: async (req) => Response.json({ user: req.user ?? null }),
    },
    {
      path: "/:id/tracking",
      method: "post",
      handler: async (req) => {
        await addDataAndFileToRequest(req);
        return Response.json({ id: req.routeParams.id as string, data: req.data });
      },
    },
  ],
  admin: {
    // live-preview Fase 4: override por entidad (merge root→entity) con el modo
    // client-side del ejemplo; `pages` usa el modo server-side de la raíz.
    // Misma ruta funnel que `admin.preview` (estilo Payload): `/preview` valida
    // la sesión y redirige a `/posts/<slug>?draft=true`, donde vive el hook.
    livePreview: {
      url: ({ data, locale }) =>
        generatePreviewPath({
          collection: "posts",
          slug: typeof data.slug === "string" ? data.slug : null,
          locale,
        }),
      breakpoints: [
        { label: "Mobile", name: "mobile", width: 375, height: 812 },
        { label: "Tablet", name: "tablet", width: 768, height: 1024 },
      ],
    },
    useAsTitle: "title",
    defaultColumns: ["id", "title", "published", "author"],
    group: {
      en: "Content",
      es: "Contenido",
      ca: "Contingut",
    }
  },
  fields: [
    { name: "title", type: "text", label: "Title", required: true },
    { name: "slug", type: "slug", label: "Slug", required: true },
    {
      name: "subtitle",
      type: "text",
      label: { en: "Subtitle", es: "Subtítulo", ca: "Subtítol", fr: "Sous-titre" },
      minLength: 3,
      maxLength: 120,
      admin: {
        placeholder: "Un breve subtitulo",
        description: "Se muestra solo si 'Mostrar subtitulo' esta activo.",
        condition: (data) => data.show_subtitle === true,
      },
    },
    { name: "show_subtitle", type: "checkbox", label: "Mostrar subtitulo" },
    {
      name: "attribution",
      type: "text",
      label: "Attribution",
      defaultValue: () => new Date().getFullYear().toString(),
      validate: (value) =>
        /^[a-z0-9\s]+$/i.test(String(value ?? "")) ||
        "Solo letras y números",
    },
    {
      name: "body",
      type: "textarea",
      label: "Body",
      admin: { placeholder: "Escribe el contenido", rows: 6 },
    },
    {
      name: "post_image",
      type: "upload",
      label: "Imagen del post",
      relationTo: "media",
      hasMany: true,
      maxDepth: 1,
      displayPreview: true,
    },
    // Fixtures de integración: filtro Where estático, `displayPreview` heredado
    // de `UploadConfig`, destino polimórfico y `filterOptions` por operación.
    {
      name: "post_hero",
      type: "upload",
      label: "Portada del post",
      relationTo: "media",
      maxDepth: 1,
      displayPreview: true,
      // filterOptions: { mimeType: { equals: "image/png" } },
    },
    {
      type: "row",
      label: "Datos de la fila",
      fields: [
        { name: "zone", type: "text", label: "Zona", required: true },
        { name: "zone_2", type: "text", label: "Zona 2", required: true },
        { name: "row_note", type: "textarea", label: "Nota de fila" },
      ],
    },
    {
      type: "collapsible",
      label: "Sección auxiliar",
      admin: { initCollapsed: true },
      fields: [
        { name: "aux_title", type: "text", label: "Título auxiliar", required: true },
        { name: "aux_note", type: "textarea", label: "Nota auxiliar" },
      ],
    },
    {
      type: "tabs",
      label: "Organización",
      tabs: [
        {
          name: "seo",
          label: "SEO",
          fields: [
            { name: "seo_title", type: "text", label: "Título SEO", required: true },
            { name: "seo_desc", type: "textarea", label: "Descripción SEO" },
          ],
        },
        {
          label: "Propiedades",
          fields: [
            { name: "prop_id", type: "text", label: "Propiedad ID" },
            { name: "prop_active", type: "checkbox", label: "Activa" },
          ],
        },
      ],
    },
    {
      name: "gallery",
      type: "array",
      label: "Galería",
      labels: { singular: "Imagen", plural: "Imágenes" },
      minRows: 1,
      maxRows: 5,
      admin: {
        addRowLabel: "Añadir imagen",
        isSortable: true,
        initCollapsed: false,
        rowLabel: "alt",
      },
      fields: [
        { name: "url", type: "text", label: "URL", required: true },
        { name: "alt", type: "text", label: "Alt" },
        {
          name: "caption",
          type: "textarea",
          label: "Caption",
          admin: { rows: 2 },
        },
      ],
    },
    {
      name: "layout",
      type: "blocks",
      label: "Layout",
      labels: { singular: "Bloque", plural: "Bloques" },
      minRows: 1,
      maxRows: 8,
      admin: { isSortable: true, initCollapsed: true },
      blocks: [
        {
          slug: "quote",
          labels: { singular: "Cita", plural: "Citas" },
          admin: { group: "Contenido", disableBlockName: true },
          fields: [
            { name: "text", type: "text", label: "Cita", required: true },
            { name: "author", type: "text", label: "Autor" },
          ],
        },
        {
          slug: "cta",
          labels: { singular: "CTA", plural: "CTAs" },
          admin: { group: "Conversión" },
          fields: [
            {
              name: "title",
              type: "text",
              label: "Título",
              required: true,
            },
            {
              name: "button_label",
              type: "text",
              label: "Texto del botón",
              defaultValue: "Más info",
            },
            { name: "url", type: "text", label: "URL" },
          ],
        },
      ],
    },
    {
      name: "status",
      type: "select",
      label: "Status",
      required: true,
      defaultValue: "draft",
      options: [
        { label: "Borrador", value: "draft" },
        { label: "Publicado", value: "published" },
        { label: "Archivado", value: "archived" },
      ],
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
    { name: "published", type: "checkbox", label: "Published" },
    { name: "rating", type: "number", label: "Rating", index: true },
    {
      name: "author",
      type: "relationship",
      hasMany: true,
      label: "Author",
      relationTo: "users",
      maxDepth: 2,
    },
    {
      type: "group",
      label: "SEO",
      fields: [
        { name: "seo_title", type: "text", label: "SEO Title" },
        { name: "seo_description", type: "textarea", label: "SEO Description" },
      ],
    },
    {
      // name: "address",
      type: "group",
      label: "Dirección",
      fields: [
        { name: "street", type: "text", label: "Calle" },
        { name: "city", type: "text", label: "Ciudad", required: true },
        { name: "zip", type: "text", label: "CP" },
        {
          type: "group",
          label: "Grupo anidado",
          fields: [
            { name: "nested_field", type: "text", label: "Nested field" },
          ]
        }
      ],
    },
    {
      type: "tabs",
      tabs: [
        {
          label: "Tab 1",
          fields: [
            {
              name: "tab1Field",
              type: "text",
              admin: {
                description: "This is a field inside Tab 1.",
              }
            }
          ]
        },
        {
          label: "Tab 2",
          fields: [
            {
              name: "tab2Field",
              type: "text",
              admin: {
                description: "This is a field inside Tab 2.",
              }
            }
          ]
        }
      ]
    },
    {
      type: "tabs",
      tabs: [
        {
          label: "Tab A",
          fields: [
            {
              name: "tabAField",
              type: "text",
              admin: {
                description: "This is a field inside Tab A.",
              }
            }
          ]
        },
        {
          label: "Tab B",
          fields: [
            {
              name: "tabBField",
              type: "text",
              admin: {
                description: "This is a field inside Tab B.",
              }
            }
          ]
        }
      ]
    },
    {
      name: "location",
      type: "point",
      label: "Ubicación",
      admin: { description: "Coordenadas [longitud, latitud]" },
    },
  ],
};

export default posts;
