import {
  defineConfig,
  addDataAndFileToRequest,
  addLocalesToRequestFromData,
  headersWithCors,
  type CollectionHooks,
} from "./src/lib/flexi";
import { postgresAdapter } from "./src/lib/db";
import { nodemailerAdapter } from "@flexicms/email-nodemailer";
import { stripePlugin } from "@flexicms/plugin-stripe";
import { messagesPlugin } from "@flexicms/plugin-messages";

try {
  process.loadEnvFile();
} catch (err) {
  if ((err as { code?: string }).code !== "ENOENT") throw err;
}

const emailBase = (req?: Request): string => {
  if (req) return new URL(req.url).origin;
  return (process.env.SERVER_URL ?? "").replace(/\/+$/, "");
};

const userName = (user: Record<string, unknown>): string =>
  typeof user.name === "string" ? user.name : "";

const emailLayout = (opts: {
  title: string;
  content: string;
  footer?: string;
}): string => `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
  </head>
  <body style="margin:0;padding:0;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;color:#27272a;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:24px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:8px;overflow:hidden;border:1px solid #e4e4e7;">
            <tr>
              <td style="background:#18181b;color:#ffffff;padding:20px 24px;font-size:18px;font-weight:bold;">FlexiCMS</td>
            </tr>
            <tr>
              <td style="padding:24px;">
                <h1 style="margin:0 0 16px;font-size:22px;color:#18181b;">${opts.title}</h1>
                <div style="font-size:15px;line-height:1.7;">${opts.content}</div>
              </td>
            </tr>
            <tr>
              <td style="background:#fafafa;padding:16px 24px;font-size:12px;color:#a1a1aa;border-top:1px solid #f4f4f5;">
                ${opts.footer ?? "Recibiste este email porque tienes una cuenta en FlexiCMS. Si no lo solicitaste, ignóralo."}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

const recordUploadHookPhase = (
  context: Record<string, unknown> | undefined,
  operation: string | undefined,
  phase: string,
): string[] => {
  if (!context || (operation !== "create" && operation !== "update")) return [];
  const trace = Array.isArray(context.uploadHookTrace) ? context.uploadHookTrace as string[] : [];
  trace.push(`${operation}:${phase}`);
  context.uploadHookTrace = trace;
  return trace;
};

const uploadsHttpHooks: CollectionHooks = {
  beforeOperation: [({ context, operation }) => { recordUploadHookPhase(context, operation, "beforeOperation"); }],
  beforeValidate: [({ context, data, operation }) => {
    recordUploadHookPhase(context, operation, "beforeValidate");
    return data && typeof data.alt === "string" ? { ...data, alt: `validated:${data.alt}` } : data;
  }],
  beforeChange: [({ context, data, operation }) => {
    recordUploadHookPhase(context, operation, "beforeChange");
    if (typeof data?.alt === "string" && data.alt.startsWith("validated:hook-failure-")) {
      throw new Error("simulated upload beforeChange hook failure");
    }
    return data && typeof data.alt === "string" ? { ...data, alt: `changed:${data.alt}` } : data;
  }],
  afterChange: [({ context, doc, operation }) => {
    const trace = recordUploadHookPhase(context, operation, "afterChange");
    return doc ? { ...doc, hookTrace: trace } : doc;
  }],
};

// ============================================================
// Hooks temporales de prueba — posts
// ============================================================
const postsHooks: CollectionHooks = {
  beforeOperation: [
    ({ operation, args }) => {
      console.log("[posts:hook] beforeOperation", operation, JSON.stringify(args));
    },
  ],
  beforeValidate: [
    ({ data }) => {
      const d = { ...(data ?? {}) };
      if (typeof d.title === "string") d.title = d.title.trim();
      return d;
    },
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
      console.log("[posts:hook] beforeRead", String(doc?.id), JSON.stringify(query));
      return doc;
    },
  ],
  afterRead: [({ doc }) => (doc ? { ...doc, hooked_after_read: true } : undefined)],
  afterChange: [
    ({ doc, previousDoc, req }) => {
      console.log({req: req?.flexicms});
    return ({
      ...(doc ?? {}),
      hooked_after_change: true,
      ...(previousDoc?.title !== undefined ? { hooked_prev_title: previousDoc.title } : {}),
    })},
  ],
  beforeDelete: [({ id }) => console.log("[posts:hook] beforeDelete", id)],
  afterDelete: [({ id }) => console.log("[posts:hook] afterDelete", id)],
  afterOperation: [({ operation, result }) => console.log("[posts:hook] afterOperation", operation, result)],
  afterError: [
    ({ error, result }) => {
      console.log("[posts:hook] afterError", error?.message);
      return result;
    },
  ],
};

// ============================================================
// Hooks temporales de prueba — users (auth)
// ============================================================
const usersHooks: CollectionHooks = {
  beforeLogin: [({ user }) => console.log("[users:hook] beforeLogin", String(user?.id))],
  afterLogin: [({ user }) => console.log("[users:hook] afterLogin", String(user?.id))],
  afterLogout: [() => console.log("[users:hook] afterLogout")],
  afterMe: [({ user }) => console.log("[users:hook] afterMe", String(user?.id))],
  me: [
    ({ user }) => {
      console.log("[users:hook] me", String(user?.id));
      return undefined;
    },
  ],
  afterRefresh: [() => console.log("[users:hook] afterRefresh")],
  refresh: [
    ({ user }) => {
      console.log("[users:hook] refresh", String(user?.id));
      return undefined;
    },
  ],
  afterForgotPassword: [
    ({ args }) => console.log("[users:hook] afterForgotPassword", String((args as { email?: string })?.email)),
  ],
};

export default defineConfig({
  name: "FlexiCMS",
  secret: process.env.FLEXICMS_SECRET ?? "flexicms-development-secret",
  serverURL: process.env.SERVER_URL,
  db: postgresAdapter({
    pool: {
      connectionString:
        process.env.DATABASE_URL ??
        "postgres://postgres:Play69!!@127.0.0.1:5432/flexicms",
    },
    idType: "uuid",
  }),
  defaultDepth: 2,
  plugins: [
    messagesPlugin(),
    stripePlugin({})
  ],
  blocks: [
    {
      slug: "richContent",
      labels: {
        singular: "Contenido enriquecido",
        plural: "Contenido enriquecido",
      },
      fields: [
        {
          name: "content",
          type: "textarea",
          label: "Contenido",
          required: true,
        },
        {
          name: "style",
          type: "select",
          label: "Estilo",
          defaultValue: "body",
          options: [
            { label: "Cuerpo", value: "body" },
            { label: "Destacado", value: "highlight" },
          ],
        },
      ],
    },
    {
      slug: "imageBlock",
      labels: { singular: "Imagen", plural: "Imágenes" },
      fields: [
        { name: "url", type: "text", label: "URL", required: true },
        { name: "alt", type: "text", label: "Alt" },
        { name: "caption", type: "text", label: "Caption" },
      ],
    },
  ],
  email: nodemailerAdapter({
    defaultFromAddress: process.env.SMTP_USER ?? "alexgp895@gmail.com",
    defaultFromName: "FlexiCMS",
    transportOptions: {
      host: process.env.SMTP_HOST ?? "smtp.gmail.com",
      port: Number(process.env.SMTP_PORT ?? 587),
      secure: false,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    },
  }),
  endpoints: [
    {
      path: "/hello/:name",
      method: "get",
      handler: async (req) =>
        Response.json({
          message: `hi ${req.routeParams.name as string}`,
          flexicms: typeof req.flexicms?.find,
        }),
    },
    {
      path: "/hello",
      method: "post",
      handler: async (req) => {
        await addLocalesToRequestFromData(req);
        return Response.json(
          { data: req.data, locale: req.locale ?? null },
          { headers: headersWithCors({ headers: new Headers(), req }) },
        );
      },
    },
  ],
  collections: [
    {
      slug: "posts",
      label: "Posts",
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
        useAsTitle: "title",
        defaultColumns: ["id", "title", "published", "author"],
      },
      fields: [
        { name: "title", type: "text", label: "Title", required: true },
        { name: "slug", type: "slug", label: "Slug", required: true },
        {
          name: "subtitle",
          type: "text",
          label: "Subtitle",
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
          filterOptions: { mimeType: { equals: "image/png" } },
        },
        {
          name: "post_asset",
          type: "upload",
          label: "Documento del post",
          relationTo: ["media", "uploads-field-readonly-media", "uploads-field-hooks-media"],
          maxDepth: 1,
          displayPreview: false,
          filterOptions: ({ operation }) =>
            operation === "update" ? true : { alt: { equals: "picker-allowed" } },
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
            { name: "aux_title", type: "text", label: "Título auxiliar" },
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
                { name: "seo_title", type: "text", label: "Título SEO" },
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
          name: "address",
          type: "group",
          label: "Dirección",
          fields: [
            { name: "street", type: "text", label: "Calle" },
            { name: "city", type: "text", label: "Ciudad", required: true },
            { name: "zip", type: "text", label: "CP" },
          ],
        },
        {
          name: "location",
          type: "point",
          label: "Ubicación",
          admin: { description: "Coordenadas [longitud, latitud]" },
        },
      ],
    },
    {
      slug: "users",
      label: "Users",
      hooks: usersHooks,
      auth: {
        verify: {
          generateEmailHTML: ({ req, token, user }) =>
            emailLayout({
              title: `¡Bienvenido${userName(user) ? `, ${userName(user)}` : ""}!`,
              content: `<p>Confirma tu dirección de email para activar tu cuenta:</p>
              <p style="text-align:center;margin:24px 0;">
                <a href="${emailBase(req)}/admin/verify/${token}" style="background:#18181b;color:#ffffff;padding:12px 20px;border-radius:6px;text-decoration:none;font-weight:bold;">Confirmar email</a>
              </p>
              <p style="font-size:13px;color:#71717a;">Si el botón no funciona, copia y pega este enlace: ${emailBase(req)}/admin/verify/${token}</p>`,
            }),
          generateEmailSubject: ({ user }) =>
            userName(user)
              ? `Bienvenido a FlexiCMS, ${userName(user)}`
              : "Bienvenido a FlexiCMS",
        },
        forgotPassword: {
          generateEmailHTML: ({ req, token, user }) =>
            emailLayout({
              title: "Restablece tu contraseña",
              content: `<p>Hola${userName(user) ? `, ${userName(user)}` : ""}! Recibimos una solicitud para restablecer tu contraseña.</p>
              <p style="text-align:center;margin:24px 0;">
                <a href="${emailBase(req)}/admin/reset/${token}" style="background:#18181b;color:#ffffff;padding:12px 20px;border-radius:6px;text-decoration:none;font-weight:bold;">Restablecer contraseña</a>
              </p>
              <p style="font-size:13px;color:#71717a;">Si el botón no funciona, copia y pega este enlace: ${emailBase(req)}/admin/reset/${token}</p>`,
            }),
          generateEmailSubject: () => "FlexiCMS — Restablece tu contraseña",
        },
      },
      admin: {
        useAsTitle: "email",
        defaultColumns: ["id", "email", "username", "name", "role"],
      },
      // defaultPopulate: {
      //   name: true,
      //   avatar: true
      // },
      fields: [
        { name: "name", type: "text", label: "Name", required: true },
        {
          name: "email",
          type: "email",
          label: "Email",
          required: true,
          unique: true,
          admin: { placeholder: "tu@correo.com", autoComplete: "email" },
        },
        { name: "role", type: "text", label: "Role" },
        {
          name: "avatar",
          type: "relationship",
          label: "Avatar",
          relationTo: "media",
        },
        {
          name: "user_comments",
          type: "join",
          label: "User Comments",
          collection: "comments",
          on: "author",
          defaultLimit: 5,
          maxDepth: 0,
          defaultSort: "-createdAt",
          admin: { defaultColumns: ["title", "body", "createdAt"] },
        },
        {
          name: "user_notes",
          type: "join",
          label: "User Notes",
          collection: "internal_notes",
          on: "owner",
          defaultLimit: 10,
          maxDepth: 1,
        },
      ],
    },
    {
      slug: "comments",
      label: "Comments",
      access: { read: () => true },
      fields: [
        { name: "title", type: "text", label: "Title", required: true },
        { name: "body", type: "textarea", label: "Body" },
        {
          name: "author",
          type: "relationship",
          label: "Author",
          relationTo: "users",
          maxDepth: 1,
        },
      ],
    },
    {
      slug: "internal_notes",
      label: "Internal Notes",
      access: { read: () => true },
      fields: [
        { name: "body", type: "textarea", label: "Body" },
        // Fixture: campo con field access de solo lectura denegada (local-api L18
        // `findDistinct` no puede revelar valores de un campo no legible).
        { name: "code", type: "text", label: "Code", access: { read: () => false } },
        {
          name: "owner",
          type: "relationship",
          label: "Owner",
          relationTo: "users",
        },
      ],
    },
    {
      slug: "media",
      label: "Media",
      access: { read: () => true },
      upload: {
        // hideRemoveFile: true,
        imageSizes: {
          thumbnail: { width: 400, height: 400, fit: "cover" },
          card: { width: 800, height: 600, fit: "cover" },
        },
        adminThumbnail: "thumbnail",
      },
      fields: [
        { name: "alt", type: "text", label: "Alt", required: true },
        { name: "caption", type: "text", label: "Caption" },
      ],
    },
    // Fixture de integración: valida que el dispatcher HTTP respete read access en uploads.
    {
      slug: "uploads-http-private-media",
      label: "Uploads HTTP Private Media",
      access: { read: () => false, admin: () => false },
      upload: { staticDir: "uploads/uploads-http-private-media" },
      hooks: uploadsHttpHooks,
      fields: [
        { name: "alt", type: "text" },
        { name: "hookTrace", type: "json" },
      ],
    },
    // Fixture de integración: el picker oculta la subida nueva cuando el destino
    // no permite `create`, y `uploads-field-readonly-media` no admite multipart.
    {
      slug: "uploads-field-readonly-media",
      label: "Uploads Field Readonly Media",
      access: { read: () => true, create: () => false },
      upload: { staticDir: "uploads/uploads-field-readonly-media" },
      fields: [{ name: "alt", type: "text", label: "Alt", required: true }],
    },
    // Fixture de integración: la subida rápida del picker reutiliza el create normal,
    // por lo que los hooks del destino se ejecutan igual que por Local API o REST.
    {
      slug: "uploads-field-hooks-media",
      label: "Uploads Field Hooks Media",
      access: { read: () => true },
      upload: { staticDir: "uploads/uploads-field-hooks-media" },
      hooks: uploadsHttpHooks,
      fields: [
        { name: "alt", type: "text", label: "Alt", required: true },
        { name: "hookTrace", type: "json" },
      ],
    },
    {
      slug: "pages",
      label: "Pages",
      access: { read: () => true },
      fields: [
        { name: "title", type: "text", label: "Title", required: true },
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
          checkboxName: "slug_generateSlug",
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
          filterOptions: ({ siblingData }) =>
            siblingData.compact === true ? ["imageBlock"] : true,
        },
      ],
    },
    {
      slug: "products",
      label: "Products",
      access: { read: () => true },
      fields: [
        { name: "title", type: "text", label: "Title", required: true },
        { name: "slug", type: "slug", label: "Slug", required: true },
        { name: "body", type: "textarea", label: "Body" },
      ],
    },
    {
      slug: "places",
      label: "Places",
      access: { read: () => true },
      fields: [
        { name: "title", type: "text", label: "Title", required: true },
        {
          name: "address",
          type: "group",
          label: "Dirección",
          fields: [
            { name: "street", type: "text", label: "Calle" },
            {
              name: "location",
              type: "point",
              label: "Ubicación (group)",
              admin: { description: "Point dentro de un group (geo-nested)" },
            },
            {
              name: "branches",
              type: "array",
              label: "Sucursales (group > array)",
              fields: [
                { name: "branch", type: "text", label: "Sucursal" },
                {
                  name: "location",
                  type: "point",
                  label: "Ubicación (group > array)",
                  admin: { description: "Point en group > array (geo-nested)" },
                },
              ],
            },
          ],
        },
        {
          name: "services",
          type: "array",
          label: "Servicios",
          fields: [
            { name: "name", type: "text", label: "Nombre", required: true },
            {
              name: "location",
              type: "point",
              label: "Ubicación (array)",
              admin: { description: "Point dentro de una fila de array (geo-nested)" },
            },
          ],
        },
        {
          name: "layout",
          type: "blocks",
          label: "Layout",
          blocks: [
            {
              slug: "spot",
              labels: { singular: "Spot", plural: "Spots" },
              fields: [
                { name: "label", type: "text", label: "Etiqueta" },
                {
                  name: "location",
                  type: "point",
                  label: "Ubicación (block)",
                  admin: { description: "Point dentro de un block (geo-nested)" },
                },
              ],
            },
            {
              slug: "note",
              labels: { singular: "Nota", plural: "Notas" },
              fields: [{ name: "text", type: "text", label: "Texto" }],
            },
          ],
        },
      ],
    },
    {
      slug: "product_categories",
      label: "Product Categories",
      access: { 
        read: () => true 
      },
      fields: [
        { name: "title", type: "text", label: "Title", required: true },
        { name: "slug", type: "slug", label: "Slug", required: true },
        { name: "body", type: "textarea", label: "Body" },
      ],
    },
  ],
  globals: [
    {
      slug: "site_settings",
      label: "Site Settings",
      access: { read: () => true },
      endpoints: [
        {
          path: "/export",
          method: "get",
          handler: async (req) => Response.json({ global: req.flexicms?.config?.name }),
        },
      ],
      fields: [
        {
          name: "company_name",
          type: "text",
          label: "Company Name",
          required: true,
          admin: { placeholder: "Mi empresa" },
        },
        {
          name: "tagline",
          type: "text",
          label: "Tagline",
          maxLength: 60,
          defaultValue: "Hecho con FlexiCMS",
        },
        {
          name: "featured_user",
          type: "relationship",
          label: "Featured User",
          relationTo: "users",
        },
      ],
    },
  ],
});
