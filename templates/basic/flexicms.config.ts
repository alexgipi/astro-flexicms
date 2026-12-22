import {
  defineConfig,
  addLocalesToRequestFromData,
  headersWithCors,
} from "@flexicms/core/flexi";
import { mongoAdapter } from "@flexicms/db/mongo";
import { postgresAdapter } from "@flexicms/db/postgres";
import { nodemailerAdapter } from "@flexicms/email-nodemailer";
import { stripePlugin } from "@flexicms/plugin-stripe";
import { messagesPlugin } from "@flexicms/plugin-messages";
import { aiPlugin } from "@flexicms/plugin-ai";
import { groq } from "@ai-sdk/groq";
import { contentTools } from "@flexicms/ai/server";
import { setThemeColorsTool } from "./src/ai/client-tools";
import { en } from "@flexicms/translations/languages/en";
import { es } from "@flexicms/translations/languages/es";
import { ca } from "@flexicms/translations/languages/ca";
import posts from "./src/collections/posts";
import { generatePreviewPath } from "./src/utilities/generatePreviewPath";
import users from "./src/collections/Users/users";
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

const flexicmsSecret = process.env.FLEXICMS_SECRET;
if (!flexicmsSecret) {
  throw new Error("FLEXICMS_SECRET is required; set it in your .env file or deployment environment.");
}

// AI (spec specs/ai/): opt-in por variable de entorno. Sin GROQ_API_KEY el
// plugin no se activa y el build funciona sin claves. Admin y web usan el
// mismo proveedor (Groq).
const aiAssistants: NonNullable<NonNullable<Parameters<typeof aiPlugin>[0]>["assistants"]> = {};
if (process.env.GROQ_API_KEY) {
  const model = groq(process.env.GROQ_MODEL ?? "openai/gpt-oss-120b");

  aiAssistants.admin = {
    model,
    instructions:
      "Eres el asistente interno de FlexiCMS. Usa las tools content_* para consultar y editar contenido respetando los permisos del administrador.",
    tools: contentTools({
      collections: ["posts", "pages"],
      globals: ["site_settings"],
      operations: ["find", "findByID", "count", "update", "getGlobal"],
    }),
    limits: { maxSteps: 6, requestsPerMinute: 20, maxInputChars: 4000 },
    ui: {
      suggestions: [
        "Lista los últimos posts",
        "Resume el contenido de la página de inicio",
      ],
    },
  };

  aiAssistants.site = {
    model,
    instructions:
      "Eres un asistente de edición visual para personal del sitio. Puedes consultar contenido permitido y aplicar cambios visuales con set_theme_colors.",
    tools: [
      ...contentTools({
        collections: ["posts", "pages"],
        globals: ["site_settings"],
        operations: ["find", "findByID", "count", "getGlobal"],
        scope: "site",
      }),
      setThemeColorsTool,
    ],
    limits: { maxSteps: 4, requestsPerMinute: 10, maxInputChars: 2000 },
  };
}

/** La superficie web de ejemplo solo se muestra si el asistente site está configurado. */
export const siteAiEnabled = Boolean(aiAssistants.site);

export default defineConfig({
  name: "FlexiCMS",
  admin: {
    user: "users",
    i18n: {
      fallbackLanguage: "en",
      supportedLanguages: { en, es, ca },
    },
    // live-preview (spec `specs/live-preview/`): habilita el botón/panel en la
    // vista de edición de las colecciones listadas. Misma ruta funnel que
    // `admin.preview` de `pages` (estilo Payload): `/preview` valida la sesión
    // y redirige a la ruta real con `?draft=true` (modo server-side); devolver
    // `null` (p. ej. sin slug) oculta el panel.
    livePreview: {
      url: ({ data, locale }) =>
        generatePreviewPath({
          collection: "pages",
          slug: typeof data.slug === "string" ? data.slug : null,
          locale,
        }),
      collections: ["pages"],
    },
    components: {
      // header: "/src/admin-custom-components/CustomHeader.svelte",
      // Nav: "/src/admin-custom-components/Nav/Nav.svelte",
      actions: [
        "/src/admin-custom-components/HeaderActions.svelte",
      ],
      beforeDashboard: "/src/admin-custom-components/BeforeDashboard/BeforeDashboard.svelte",
      afterDashboard: "/src/admin-custom-components/AfterDashboard.svelte",
      beforeNavLinks: [
        "/src/admin-custom-components/BeforeNavLinks.svelte",
      ],
      afterNavLinks: [
        "/src/admin-custom-components/AfterNavLinks.svelte",
      ],
      settingsMenu: [
        "/src/admin-custom-components/SettingsMenuLink.svelte",
        "/src/admin-custom-components/SettingsMenuInfo.svelte",
      ],
      logout: {
        Button: "/src/admin-custom-components/LogoutButton.svelte",
      },
      graphics: {
        Icon: "/src/admin-custom-components/GraphicsIcon.svelte",
        // Logo: "/src/admin-custom-components/GraphicsLogo.svelte",
      },
      beforeLogin: [
        "/src/admin-custom-components/BeforeLogin.svelte",
      ],
      // afterLogin: [
      //   "/src/admin-custom-components/AfterLogin.svelte",
      // ]
    }
  },
  localization: {
      locales: ["en", "es"],           // o objetos: { code: "es", label: "Español", rtl: false }
      defaultLocale: "en",
      // fallback: true (default),
      // filterAvailableLocales: ({ req, locales }) => locales,  // opcional (R4)
  },
  secret: flexicmsSecret,
  serverURL: process.env.SERVER_URL,
  db: process.env.FLEXICMS_DB_TYPE === "mongodb"
    ? mongoAdapter({ url: process.env.DATABASE_URL })
    : postgresAdapter({
        pool: {
          connectionString: process.env.DATABASE_URL,
        },
        idType: "uuid",
      }),
  defaultDepth: 2,
  plugins: [
    // messagesPlugin(),
    stripePlugin({}),
    ...(aiAssistants.admin || aiAssistants.site
      ? [aiPlugin({ assistants: aiAssistants })]
      : []),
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
        {
          name: "media_file_upload",
          type: "upload",
          label: "Archivo multimedia",
          relationTo: "media",
          maxDepth: 2,
        },
        {
          name: "media_file_relationship",
          type: "relationship",
          label: "Archivo multimedia (relación)",
          relationTo: "media",
        },
        { name: "url", type: "text", label: "URL", required: true },
        { name: "alt", type: "text", label: "Alt" },
        { name: "caption", type: "text", label: "Caption" },
      ],
    },
  ],
  email: nodemailerAdapter({
    defaultFromAddress: process.env.SMTP_USER ?? "noreply@example.com",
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
    users,
    pages,
    posts,
    productCategories,
    media,
    variants,
    variantTypes,
    variantOptions,
    products,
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
    {
      slug: "header",
      label: "Header",
      access: { read: () => true },
      fields: [
        {
          name: "logo",
          type: "text",
          label: "Logo URL",
        },
      ]
    }
  ],
});
