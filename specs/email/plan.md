# Plan Email — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`).

- **Última actualización:** 2026-09-17
- **Estado: 100% implementado** — monorepo `packages/*`, adapters `@flexicms/email-nodemailer` y `@flexicms/email-resend`, contrato `config.email`, integración auth y typecheck en verde. Brechas G1–G6 cerradas (ver `tasks.md`).

## Estado actual (implementado)

- `FlexiCmsConfig.sendEmail?: (args: SendEmailArgs) => Promise<void> | void` (`src/lib/flexi/types.ts`), con `SendEmailArgs = { to, subject, html?, text? }`.
- Helper `sendEmail(config, args)` en `src/lib/auth/email.ts`: usa `config.sendEmail` o logea a consola (`[flexicms:email]`).
- `sendVerificationEmail` / `sendForgotPasswordEmail` (F2/F3) ya resuelven `serverURL`/`req` (F4) y pasan `{ to, subject, html }` al helper.
- `specs/authentication/spec.md` F1 declara "docs/email no existe" — el contrato será este spec.
- `pnpm-workspace.yaml` existe pero solo con `allowBuilds`; sin `packages/*` ni packages de email.

## Brechas frente al contrato

| #   | Brecha                                                              | Requisito | Prerrequisito            |
| --- | ------------------------------------------------------------------- | --------- | ------------------------ |
| G1  | No existe `email` adapter en config; `SendEmailArgs` no tiene adjuntos ni `from` | A1–A5     | —                     |
| G2  | No existen packages `@flexicms/email-nodemailer` y `@flexicms/email-resend` | B1–B6, C1–C5 | G3 (workspace)      |
| G3  | `pnpm-workspace.yaml` sin `packages/*` ni deps `workspace:*` en la app | E1–E3     | —                     |
| G4  | `src/lib/auth/email.ts` no consume el adapter (`config.email`)      | D1–D4     | G1                     |
| G5  | Sin validación de `email` en config                                  | A5        | G1                     |
| G6  | Sin `typecheck` por paquete ni raíz                                  | E5        | G3                     |

## Enfoque de implementación (por capas)

1. **Capa monorepo** — `pnpm-workspace.yaml`: añadir `packages: ['packages/*']`. Declarar en la app `"@flexicms/email-nodemailer"` y `"@flexicms/email-resend"` como `workspace:*` en `dependencies` (E1, E3). `pnpm install` para enlazar.
2. **Capa contrato** — `src/lib/flexi/types.ts`: sustituir `SendEmailArgs` por `EmailMessage` (añade `from?`, `replyTo?`, `cc?`, `bcc?`, `attachments?` y el tipo `EmailAttachment`), definir `EmailAdapter`, y `FlexiCmsConfig.email?: EmailAdapter` reemplazando `sendEmail` (A1–A4). Ajustar exports de `src/lib/flexi/index.ts`.
3. **Capa validación** — `src/lib/flexi/config-helpers.ts`: si `email` presente, comprobar `defaultFromAddress`/`defaultFromName` no vacíos (A5).
4. **Capa paquete nodemailer** — `packages/email-nodemailer/` con `package.json` (`exports → src/index.ts`, deps `nodemailer`, devDeps `@types/nodemailer`, `private: true`, `type: module`), `tsconfig.json`, `src/index.ts` con `nodemailerAdapter(options)` y tipos estructurales. Ethereal como dev default (B4).
5. **Capa paquete resend** — `packages/email-resend/` ídem, deps `resend`, `resendAdapter({ defaultFromAddress, defaultFromName, apiKey })` con conversión Buffer→base64 (C3) y URL remota (C4).
6. **Capa integración** — `src/lib/auth/email.ts`: `sendEmail` resuelve `config.email` → `adapter.sendEmail(message)`; else dev default (log consola). Verify/forgot intactos (D1–D4).
7. **Capa verificación** — scripts `typecheck` en app y packages (E5); smoke test funcional.

## Orden sugerido

1. G3 (monorepo) → 2. G1/G5 (contrato + validación) → 3. G4 (integración auth) → 4. G2 (paquetes) → 5. G6 (typecheck).

## Dependencias a añadir

- `packages/email-nodemailer`: `nodemailer`, `@types/nodemailer` (dev).
- `packages/email-resend`: `resend`.
- App: sin deps nuevas (solo links `workspace:*`).

## Riesgos

- **Tipos duplicados estructuralmente**: `EmailAdapter`/`EmailMessage` viven en `types.ts` (fuente de verdad) y se reflejan en cada paquete. Evitar drift revisando contra `spec.md`; el `typecheck` raíz detecta incompatibilidades de asignación en el config.
- **Exports a TS fuente**: Astro/Vite resuelve `exports` → `src/index.ts` sin build. Al publicar a npm se apuntará a `dist` (fuera de alcance).
- **Ethereal**: requiere red al primer envío (crea cuenta de test). En CI sin red, la cobertura debe usar un `transport` mock, no ethereal.
- **Breaking `sendEmail` → `email`**: solo consume `config.email` `src/lib/auth/email.ts`; verify/forgot pasan `{ to, subject, html }` y el adapter compone `from` — no se rompe el flujo auth.
- **`resend` en serverless**: preferido por ser ligero; no requiere Node APIs pesadas. El adapter debe importar el SDK de forma lazy/opcional para no hinchar builds que no lo usan.

## Notas de verificación

- `pnpm install`; `pnpm --filter @flexicms/email-nodemailer typecheck` y lo mismo para resend; `typecheck` raíz.
- Smoke test: `email: nodemailerAdapter()` → log de credenciales ethereal en consola y envío OK; con SMTP real (host/port/auth); `resendAdapter` con apiKey.
- Flujo auth contra postgres: create user con `verify` → email via adapter (o consola sin adapter); forgot-password → email de reset.
- Sin `email` configurado → `[flexicms:email]` log (comportamiento F1 intacto).
