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
import { weatherTool } from "./src/ai/weather";
import { productTools } from "./src/ai/tools";
import {
  TEMPLATE_ASSISTANT_INSTRUCTIONS,
} from "./src/ai/product-flow-instructions";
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

// AI: opt-in por variable de entorno. Sin AI_GATEWAY_API_KEY el plugin no se
// activa y el build funciona sin claves. Modelo servido por Vercel AI Gateway
// (mismo default que el harness live de evals; AI_GATEWAY_MODEL lo sobrescribe).
const aiAssistants: NonNullable<NonNullable<Parameters<typeof aiPlugin>[0]>["assistants"]> = {};
if (process.env.AI_GATEWAY_API_KEY) {
  const model = process.env.AI_GATEWAY_MODEL ?? "deepseek/deepseek-v4.1-flash-1214";

  aiAssistants.admin = {
    model,
    // Guion base + recipes ecommerce app-level (spec specs/ecommerce/ai-product-flows/ R4).
    instructions: TEMPLATE_ASSISTANT_INSTRUCTIONS,
    // Built-ins `content_*` (spec specs/ai/predefined-tools): lectura activa
    // por defecto (`content_describe`, `content_find`, `content_findTrash` si
    // hay colecciones con trash, `content_findByID`, `content_findGlobal`,
    // `content_count` con { totalDocs, trashedDocs }, `content_findDistinct`) y
    // restore/restoreMany/emptyTrash + delete permanente con delete: true, con
    // widget e instrucciones por defecto sin configurar nada. Ejemplos:
    //   contentTools: false, // desactiva todas las tools content_*
    //   contentTools: { write: true, delete: false, collections: ["posts"], globals: "*" },
    //     // write/delete requieren aprobación del usuario en el chat
    //   adminTools: false, // desactiva admin_read_form_fields / admin_set_form_fields / ...
    //   adminTools: { navigate: false }, // flags individuales (planos)
    contentTools: {
      read: true,
      write: true,
      delete: true,
      collections: ["posts", "pages", "media", "products", "product_categories", "variants", "variantTypes", "variantOptions", "users"],
      globals: "*",
    },
    // Recipes de dominio app-level (specs/ecommerce/ai-product-flows/): variantes y categorías.
    tools: { weather: weatherTool, ...productTools },
    toolWidgets: {
      generateProductVariants: {
        component: "/src/ai/widgets/ProductVariantsWidget.svelte",
        responseInstructions:
          "The generated variants table is already shown to the user. Briefly confirm how many variants were created and skipped; do not repeat the table and do not mention widgets, UI or tool internals.",
      },
      weather: {
        component: "/src/ai/widgets/WeatherWidget.svelte",
        // Opcional: sustituye la instrucción por defecto para la respuesta final.
        // Con `modelOutput: "full"` (default) el modelo SÍ recibe los datos
        // reales de la tool y puede responder de forma natural sin inventar.
        responseInstructions:
          "Responde de forma natural usando solo los datos reales de la tool si hay datos, si no hay no des datos. No menciones widgets ni interfaces ni inventes datos.",
        // `modelOutput` default `'full'` respeta el `toModelOutput`/output de la
        // tool; `'confirmation'` envía al modelo solo una confirmación compacta
        // SIN los datos (no lo uses si quieres que mencione valores).
        modelOutput: "confirmation",
      },
      // Override de un widget built-in (solo `responseInstructions`/`modelOutput`
      // conservan el widget por defecto; `false` vuelve al chip genérico):
      // content_find: {
      //   component: "/src/ai/widgets/CustomFindWidget.svelte",
      //   responseInstructions: "Resume solo los títulos más relevantes.",
      // },
      // content_count: false,
    },
    maxSteps: 20
  };
}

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
    stripePlugin({ stripeSecretKey: process.env.STRIPE_SECRET_KEY ?? "" }),
    ...(aiAssistants.admin ? [aiPlugin({ assistants: aiAssistants })] : []),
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
