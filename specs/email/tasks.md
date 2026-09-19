# Tasks Email — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-17
- **Estado: 100% implementado**

## Fase 1 — Monorepo (E1–E3, G3)

- [x] `pnpm-workspace.yaml`: añadir `packages: ['packages/*']` (mantener `allowBuilds`)
- [x] Crear `packages/email-nodemailer/` y `packages/email-resend/` con `package.json` esqueleto (`private: true`, `type: module`, `exports` → `./src/index.ts`)
- [x] App `package.json`: `"@flexicms/email-nodemailer": "workspace:*"` y `"@flexicms/email-resend": "workspace:*"` en `dependencies`
- [x] `pnpm install` y verificar link de workspace

## Fase 2 — Contrato core (A1–A4, G1)

- [x] `src/lib/flexi/types.ts`: `EmailAttachment`, `EmailMessage` (sustituye `SendEmailArgs`: añade `from?`, `replyTo?`, `cc?`, `bcc?`, `attachments?`), `EmailAdapter`
- [x] Sustituir `FlexiCmsConfig.sendEmail` por `email?: EmailAdapter`
- [x] Sustituir los exports de `SendEmailArgs` por `EmailMessage`/`EmailAdapter` en `src/lib/flexi/index.ts`

## Fase 3 — Validación (A5, G5)

- [x] `src/lib/flexi/config-helpers.ts`: si `email` presente → `defaultFromAddress` y `defaultFromName` no vacíos

## Fase 4 — Integración auth (D1–D4, G4)

- [x] `src/lib/auth/email.ts`: `sendEmail` resuelve `config.email` → `adapter.sendEmail(message)`; `from` lo compone el adapter; else dev default (log `[flexicms:email]`)
- [x] Verificar que `sendVerificationEmail`/`sendForgotPasswordEmail` no cambian (F2–F4 intactos)

## Fase 5 — `@flexicms/email-nodemailer` (B1–B6, G2)

- [x] `packages/email-nodemailer/package.json`: deps `nodemailer`, devDeps `@types/node`, `exports` → `src/index.ts`
- [x] `packages/email-nodemailer/tsconfig.json` + script `typecheck`
- [x] `src/index.ts`: tipos estructurales (`EmailAdapter`/`EmailMessage`) y `nodemailerAdapter(options)`
- [x] `transportOptions` → `nodemailer.createTransport` (B2); `transport` propio (B3)
- [x] Dev default ethereal: crear cuenta de test al primer envío y loguear credenciales (B4)
- [x] `from` compuesto `"<name> <address>"` + override `message.from` (B5)
- [x] Attachments directos a Nodemailer (streams/Buffers/paths/cid) (B6)

## Fase 6 — `@flexicms/email-resend` (C1–C5, G2)

- [x] `packages/email-resend/package.json`: dep `resend`, devDeps `@types/node`, `exports` → `src/index.ts`
- [x] `packages/email-resend/tsconfig.json` + script `typecheck`
- [x] `src/index.ts`: `resendAdapter({ defaultFromAddress, defaultFromName, apiKey })` vía REST (C1–C2)
- [x] `content` Buffer → base64 (C3); `path` como URL remota (C4)
- [x] `from` compuesto + override (C5)

## Fase 7 — Verificación (E5, DoD)

- [x] Script `typecheck` raíz (app + packages); `pnpm install` limpio
- [x] Smoke test runtime: resolución de ambos paquetes por nombre, guard de `apiKey`, dispatch a adapter y dev log
- [x] Flujo auth: `sendEmail` dispatcha al adapter con `config.email`; sin él, log `[flexicms:email]` (F1 intacto)
- [x] Typecheck por paquete + raíz en verde (nodemailer, resend, app)
- [x] Actualizar F1 de `specs/authentication/spec.md` apuntando a este spec como contrato de email
- [x] Verificar `docs/email/overview.md` como referencia Payload sin cambios (no tocar)

## Notas de verificación

- `pnpm --filter @flexicms/email-nodemailer typecheck`; lo mismo para `@flexicms/email-resend`.
- En CI/offline, no usar ethereal (requiere red); usar un `transport` mock.
- El adaptador resend no debe cargar el SDK si el usuario no lo usa (import lazy/opcional) — se cumple porque los adapters viven en paquetes separados (`packages/`); la app solo bundlea el package que se importa en la config.
- Enviar de verdad requiere red: ethereal (crea cuenta y loguea credenciales + preview) o SMTP real; resend requiere apiKey y red.