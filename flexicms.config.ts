import { defineConfig } from "./src/lib/flexi";
import { postgresAdapter } from "./src/lib/db";
import { nodemailerAdapter } from "@flexicms/email-nodemailer";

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
  blocks: [
    {
      slug: "richContent",
      labels: { singular: "Contenido enriquecido", plural: "Contenido enriquecido" },
      fields: [
        { name: "content", type: "textarea", label: "Contenido", required: true },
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
  collections: [
    {
      slug: "posts",
      label: "Posts",
      access: { read: () => true },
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
            /^[a-z0-9\s]+$/i.test(String(value ?? "")) || "Solo letras y números",
        },
        {
          name: "body",
          type: "textarea",
          label: "Body",
          admin: { placeholder: "Escribe el contenido", rows: 6 },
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
                { name: "title", type: "text", label: "Título", required: true },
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
      ],
    },
    {
      slug: "users",
      label: "Users",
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
            userName(user) ? `Bienvenido a FlexiCMS, ${userName(user)}` : "Bienvenido a FlexiCMS",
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
        useAsTitle: "name",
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
      ],
    },
    {
      slug: "media",
      label: "Media",
      access: { read: () => true },
      fields: [
        { name: "name", type: "text", label: "Name" },
        { name: "filename", type: "text", label: "Filename" },
        { name: "mimeType", type: "text", label: "MIME Type" },
      ],
    },
    {
      slug: "pages",
      label: "Pages",
      access: { read: () => true },
      fields: [
        { name: "title", type: "text", label: "Title", required: true },
        { name: "slug", type: "slug", label: "Slug", required: true, unique: true },
        { name: "body", type: "textarea", label: "Body" },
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
      slug: "product_categories",
      label: "Product Categories",
      access: { read: () => true },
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
          name: "featured_post",
          type: "relationship",
          label: "Featured Post",
          relationTo: "posts",
        },
      ],
    },
  ],
});
