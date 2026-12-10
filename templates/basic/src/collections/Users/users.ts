import type { Collection, CollectionHooks } from "@flexicms/core/flexi/types";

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

const isAdminUser = (user: Record<string, unknown> | null | undefined): boolean =>
  user?.role === "admin";

const users: Collection = {
  slug: "users",
  labels: { singular: "User", plural: "Users" },
  versions: {
    maxPerDoc: 50
  },
  hooks: usersHooks,
  access: {
    create: () => true,
    read: ({ req }) =>
      isAdminUser(req.user)
        ? true
        : req.user?.id
          ? { id: { equals: String(req.user.id) } }
          : false,
    update: ({ req }) =>
      isAdminUser(req.user)
        ? true
        : req.user?.id
          ? { id: { equals: String(req.user.id) } }
          : false,
    delete: ({ req }) => isAdminUser(req.user),
    admin: ({ req }) => isAdminUser(req.user),
  },
  auth: {
    // verify: {
    //   generateEmailHTML: ({ req, token, user }) =>
    //     emailLayout({
    //       title: `¡Bienvenido${userName(user) ? `, ${userName(user)}` : ""}!`,
    //       content: `<p>Confirma tu dirección de email para activar tu cuenta:</p>
    //            <p style="text-align:center;margin:24px 0;">
    //              <a href="${emailBase(req)}/auth/verify/${token}" style="background:#18181b;color:#ffffff;padding:12px 20px;border-radius:6px;text-decoration:none;font-weight:bold;">Confirmar email</a>
    //            </p>
    //            <p style="font-size:13px;color:#71717a;">Si el botón no funciona, copia y pega este enlace: ${emailBase(req)}/auth/verify/${token}</p>`,
    //     }),
    //   generateEmailSubject: ({ user }) =>
    //     userName(user)
    //       ? `Bienvenido a FlexiCMS, ${userName(user)}`
    //       : "Bienvenido a FlexiCMS",
    // },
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
    group: {
      en: "Users",
      es: "Usuarios",
      ca: "Usuaris",
    },
    description: {
      en: 'Users are the individuals who can log in to your application. They can have different roles and permissions, which determine what they can access and modify within the system.',
      es: 'Los usuarios son las personas que pueden iniciar sesión en tu aplicación. Pueden tener diferentes roles y permisos, que determinan a qué pueden acceder y modificar dentro del sistema.',
    }
  },
  // defaultPopulate: {
  //   name: true,
  //   avatar: true
  // },
  fields: [
    {
      name: 'name',
      type: 'text',
      required: true,
    },
    {
      name: 'surname',
      type: "text"
    },
    {
      name: 'userSurname',
      type: 'text'
    },
    {
      type: 'group',
      name: 'address',
      fields: [
        {
          name: 'city',
          type: "text"
        },
        {
          name: 'postal_code',
          type: 'number'
        }
      ]
    },
    {
      name: "payment_methods",
      type: "array",
      label: {
        es: "Metodos de pago",
        en: "Payment methods"
      },
      labels: {
        singular: {
          es: "Metodo de pago",
          en: "Payment method"
        },
        plural: {
          es: "Metodos de pago",
          en: "Payment methods"
        }
      },
      fields: [
        {
          name: "provider",
          type: "text",
        }
      ]
    },
    {
      name: "role",
      type: "select",
      label: "Role",
      defaultValue: "customer",
      options: [
        { label: "Admin", value: "admin" },
        { label: "Customer", value: "customer" },
      ],
      access: {
        create: ({ req }) => isAdminUser(req.user),
        update: ({ req }) => isAdminUser(req.user),
      },
    },
    {
      name: "pendingEmail",
      type: "email",
      label: "Email pendiente de confirmar",
      hidden: true,
      writeProtected: true,
      access: { create: () => false, update: () => false },
    },
    {
      name: "emailChangeTokenHash",
      type: "text",
      label: "Email change token hash",
      hidden: true,
      writeProtected: true,
      access: { create: () => false, update: () => false },
    },
    {
      name: "emailChangeExpiresAt",
      type: "date",
      label: "Email change token expiration",
      hidden: true,
      writeProtected: true,
      access: { create: () => false, update: () => false },
    },
    {
      name: "addresses",
      type: "array",
      label: "Direcciones",
      labels: {
        singular: {
          es: "Dirección",
          en: "Address",
          ca: "Adreça"
        },
        plural: {
          es: "Direcciones",
          en: "Addresses",
          ca: "Adreces"
        }
      },
      fields: [
        { name: "label", type: "text", label: "Etiqueta" },
        { name: "addressLine1", type: "text", label: "Dirección", required: true },
        { name: "addressLine2", type: "text", label: "Piso, puerta, etc." },
        { name: "city", type: "text", label: "Ciudad", required: true },
        { name: "postalCode", type: "text", label: "Código postal", required: true },
        { name: "country", type: "text", label: "País", required: true },
      ],
    },
    {
      name: "marketingOptIn",
      type: "checkbox",
      label: "Acepta recibir comunicaciones de marketing por email",
      defaultValue: false,
    },
  ],
};

export default users;
