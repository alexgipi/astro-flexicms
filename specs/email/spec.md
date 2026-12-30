# Spec Email — FlexiCMS

- **Referencia:** `docs/email/overview.md` (Payload): adapters `@payloadcms/email-nodemailer` y `@payloadcms/email-resend`, contrato de configuración, envío con adjuntos.
- **Ámbito:** Subsistema de email completo: contrato de config `email` (adapter), paquetes oficiales `@flexicms/email-nodemailer` y `@flexicms/email-resend` (workspace local, publicados en lockstep según la línea **Distribución**), y la integración con auth (verify / forgot-password, requisitos F1–F4 de `../authentication/spec.md`).
- **Última actualización:** 2026-12-30
- **Estado:** 100% implementado (contrato `email`, paquetes `@flexicms/email-nodemailer` y `@flexicms/email-resend`, integración con auth, typecheck en verde). Ver `plan.md` y `tasks.md`.
- **Distribución:** los paquetes `@flexicms/email-nodemailer` y `@flexicms/email-resend` se publican en lockstep con el resto según [`../distribution/npm-packages/spec.md`](../distribution/npm-packages/spec.md).

## Requisitos

### 1. Configuración — contrato `email` en base config

- **A1** `FlexiCmsConfig.email?: EmailAdapter` — reemplaza el `sendEmail` actual (`sendEmail?: (args) => ...`). Sin `email`, FlexiCMS mantiene el dev default actual: log a consola en cada envío (comportamiento actual de F1).
- **A2** `EmailAdapter`:
  - `defaultFromAddress` (string, requerido) — parte dirección del `From`.
  - `defaultFromName` (string, requerido) — parte nombre del `From`.
  - `sendEmail(message: EmailMessage): Promise<void>` — envío real del correo.
- **A3** `EmailMessage` (evolución de `SendEmailArgs`):
  - `to` (string), `subject` (string).
  - `html?`, `text?` — cuerpo (al menos uno).
  - `from?` (string | `{ name, address }`) — override del default compuesto por el adapter.
  - `replyTo?`, `cc?`, `bcc?` — soporte según adapter.
  - `attachments?`: `EmailAttachment[]` = `{ filename?, content? (Buffer | string base64), path? (ruta local | URL), contentType?, cid? }` — mapeo según adapter (ver B6, C3, C4).
- **A4** El `from` por defecto se compone en el adapter como `"<defaultFromName> <defaultFromAddress>"`; el mensaje puede sobrescribirlo con `from`.
- **A5** Validación de config: si `email` está presente, `defaultFromAddress` y `defaultFromName` no vacíos; el resto de validaciones específicas del adapter (`apiKey` de resend) se hacen en la fábrica del paquete, no en core.

### 2. Paquete — `@flexicms/email-nodemailer`

- **B1** `nodemailerAdapter(options)` devuelve un `EmailAdapter`. Opciones:
  - `defaultFromAddress` (requerido), `defaultFromName` (requerido).
  - `transport?` — transporter Nodemailer ya creado por el usuario (`nodemailer.createTransport(...)`).
  - `transportOptions?` — objeto que configura el transporter que el adapter crea internamente (SMTP, SendGrid, etc.).
- **B2** `transportOptions` → `nodemailer.createTransport(transportOptions)` (soporta SMTP, SendGrid y cualquier transporte Nodemailer).
- **B3** `transport` — transporte aportado por el usuario; no aplica `transportOptions`.
- **B4** Dev default: si no se pasa ni `transport` ni `transportOptions`, se usa el servicio [ethereal.email](https://ethereal.email): se crea una cuenta de test en el primer envío y se logean las credenciales a consola (como Payload).
- **B5** `from` compuesto `"<defaultFromName> <defaultFromAddress>"`; override por `message.from` (acepta `{ name, address }` → `"name <address>"`).
- **B6** Attachments: `content` (Buffer/stream) y `path` (ruta local) pasados directamente a Nodemailer; soporta streams, Buffers, URLs y `cid` para imágenes inline. `content` como string se interpreta como contenido en crudo.

### 3. Paquete — `@flexicms/email-resend`

- **C1** `resendAdapter(options)` devuelve un `EmailAdapter`. Opciones:
  - `defaultFromAddress` (requerido), `defaultFromName` (requerido).
  - `apiKey` (requerido) — API key del dashboard de Resend.
- **C2** Envío vía REST API de Resend (paquete `resend`). Preferido para serverless (Vercel) por ser mucho más ligero que el adapter de Nodemailer.
- **C3** Attachments con `content`: Resend espera Base64; si `content` es un `Buffer`, el adapter lo convierte a base64.
- **C4** Attachments con `path`: URL remota que Resend fetcha él mismo.
- **C5** `from` compuesto igual que B5 (y override con `message.from`).

### 4. Integración con auth — `src/lib/auth/email.ts` (F1–F4 de `specs/authentication`)

- **D1** `sendEmail(config, args)` resuelve `config.email`; si existe, llama a `adapter.sendEmail(message)` (sin `from`, lo compone el adapter); si no, devuelve al dev default (log a consola).
- **D2** `sendVerificationEmail` y `sendForgotPasswordEmail` no cambian su lógica ni templates; pasan `{ to, subject, html }` al helper `sendEmail`.
- **D3** Las URLs de los emails (verification / reset) siguen usando `serverURL` o el `req` inferido (sin cambios, F4).
- **D4** La validación de config (A5) cubre el nuevo `email`; las opciones `verify.generateEmailHTML` / `forgotPassword.generateEmailHTML` y sus subject no se ven afectadas.

### 5. Monorepo — estructura de paquetes

- **E1** `pnpm-workspace.yaml` define `packages: ['packages/*']` (manteniendo `allowBuilds`).
- **E2** Cada paquete (`packages/email-nodemailer/`, `packages/email-resend/`) es un package real: `package.json` con `name`, `version`, `type: module`, `exports` apuntando al TS fuente (`./src/index.ts`) y sus dependencias propias (`nodemailer` + `@types/nodemailer`; `resend`). Originalmente `private: true` sin `publishConfig`; desde `../distribution/npm-packages/` (F0–F7) son publicables en lockstep con `publishConfig` a `dist`.
- **E3** La app declara ambos como deps `workspace:*` y los consume por nombre (`import { nodemailerAdapter } from '@flexicms/email-nodemailer'`), idéntico al uso de paquetes publicados.
- **E4** Los tipos de contrato (`EmailAdapter`, `EmailMessage`) se definen de forma autoritativa en `src/lib/flexi/types.ts` y se reflejan estructuralmente en cada paquete (sin dependencia runtime entre paquetes y la app). `spec.md` es la referencia de sincronía.
- **E5** Cada paquete dispone de `tsconfig` y script `typecheck`; hay un `typecheck` raíz que cubre app + packages.

## Criterios de aceptación (Definition of Done)

- [x] A1–A5: Contrato `email` adapter en `FlexiCmsConfig`, `EmailAdapter` y `EmailMessage`; validación; dev default conservado.
- [x] B1–B6: `@flexicms/email-nodemailer` completo (transport, transportOptions, ethereal dev, `from`, attachments).
- [x] C1–C5: `@flexicms/email-resend` completo (apiKey, base64, URL remote, `from`).
- [x] D1–D4: Auth usa el adapter; verify/forgot intactos.
- [x] E1–E5: Monorepo pnpm funcional; la app importa los paquetes por nombre vía `workspace:*`.
- [x] `pnpm install` y `typecheck` raíz pasan; smoke test con `nodemailerAdapter()` (ethereal logea credenciales) y `resendAdapter` (apiKey).
- [x] F1 de `../authentication/spec.md` apuntando a este spec como contrato de email.

## Fuera de alcance

- `flexicms.sendEmail(...)` (acceso programático global vía Local API) ya está implementado en `../local-api/`; su contrato pertenece a esa spec, no a esta.
- Múltiples transportes simultáneos / envío masivo vía hook — se documenta como posible pero no se implementa (ver `docs/email/overview.md` § Using multiple mail providers).
- Migración de los db adapters (`packages/db/src/postgres.ts`, `mongo.ts`) a packages — queda para un spec futuro de `@flexicms/db-*`.
- Publicación real a npm (dist, `publishConfig`, changesets) — fuera del alcance original de esta spec; ejecutada y verificada en `../distribution/npm-packages/` (F7).
- GraphQL.

## Desviaciones del contrato

- `config.email` con adapter (Payload 3) adoptado sobre el `config.sendEmail` que se elimina; Payload solo soporta adapter.
- Dev default sin adapter: log a consola (consistente con el estado actual de F1). Payload logea un warning en startup y en cada intento; FlexiCMS logea solo en el envío.
- Paquetes consumidos en el workspace desde TS fuente (`exports → src/index.ts`); el tarball publicado apunta a `dist` (`../distribution/npm-packages/`).
- Nombres FlexiCMS (`@flexicms/...`) vs `@payloadcms/...`.
