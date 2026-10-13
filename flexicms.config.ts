import {
  defineConfig,
  addLocalesToRequestFromData,
  headersWithCors,
} from "./src/lib/flexi";
import { postgresAdapter } from "./src/lib/db";
import { nodemailerAdapter } from "@flexicms/email-nodemailer";
import { stripePlugin } from "@flexicms/plugin-stripe";
import { messagesPlugin } from "@flexicms/plugin-messages";
import posts from "./src/collections/posts";
import users from "./src/collections/users";
import comments from "./src/collections/comments";
import media from "./src/collections/media";
import pages from "./src/collections/pages";
import products from "./src/collections/products";
import productCategories from "./src/collections/product-categories";
import variantTypes from "./src/collections/variant-types";
import variantOptions from "./src/collections/variant-options";
import variants from "./src/collections/variants";

try {
  process.loadEnvFile();
} catch (err) {
  if ((err as { code?: string }).code !== "ENOENT") throw err;
}

export default defineConfig({
  name: "FlexiCMS",
  admin: { user: "users" },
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
    posts,
    users,
    comments,
    media,
    pages,
    products,
    productCategories,
    variantTypes,
    variantOptions,
    variants,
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
