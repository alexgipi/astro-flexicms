# Tasks Alta inicial del usuario Admin — FlexiCMS

- **Estado:** implementado (fases 1–4 + ajuste R3.5 completadas).

## Fase 0 — Contrato y planificación ✅

- [x] `specs/admin-panel/first-user-setup/spec.md`
- [x] `specs/admin-panel/first-user-setup/plan.md`
- [x] `specs/admin-panel/first-user-setup/tasks.md`
- [x] Registrar la propuesta en `specs/README.md`.

## Fase 1 — Detección de colección vacía ✅

- [x] Reutilizar `getAdminUserCollection()` y comprobar el estado vacío en servidor sin depender del read público (`getFirstUserState()`, `packages/core/src/auth/first-user.ts`).
- [x] Definir una consulta eficiente y consistente con los adapters soportados (Local API `count` con `overrideAccess`, que además garantiza el esquema).
- [x] Mantener intacto el comportamiento si no hay colección de auth para el Admin (`collection: undefined`, sin bootstrap).

## Fase 2 — Rutas y formulario de alta ✅

- [x] Redirección desde `/admin/login`: si la colección admin está vacía, `302` a `/admin/create-first-user` (conservando `?redirect=` válido); sin cambios de guarda en el resto de rutas (solo `PUBLIC_ADMIN_PATHS` en el middleware).
- [x] Añadir `/admin/create-first-user` con aspecto forgot-password: `AuthLayout` **sin logo**, cabecera (título + descripción) y form, con estados de carga, validación y error (`create-first-user.astro` + `FirstUserForm.svelte`).
- [x] Claves i18n nuevas en `@flexicms/translations` (`auth.createFirstUserTitle` = `Welcome`, `auth.createFirstUserDescription` = `To begin, create your first user.`) con valores en `en`/`es`/`ca`/`fr` (+ `auth.createFirstUserFailed`).
- [x] Form dinámico desde los campos de la colección de usuario con los mismos componentes del form de documento (`buildFormMeta` + `FieldRenderer`); excluir campos `join` e internos (`hidden`/`writeProtected`); Email/Password/Confirm Password requeridos por defecto (validación de coincidencia con `auth.passwordMismatch`); el resto requerido solo con `required: true`.
- [x] Impedir que una visita directa al alta muestre el formulario cuando ya existe un usuario (redirect a `/admin` o `/admin/login`; 404 sin colección auth).
- [x] Cubrir auth.verify y el flujo de sesión tras la creación (sin sesión antes de verificar; sesión iniciada directamente, sin pasar por login, cuando no hay verificación — ajuste R3.5).

## Fase 3 — Creación segura del primer usuario ✅

- [x] Implementar una operación de bootstrap server-side que vuelva a verificar el estado vacío (`createFirstUser()`, endpoint `POST /api/admin/create-first-user`).
- [x] Reutilizar validación, hooks y hash de contraseña del pipeline auth de FlexiCMS (`createOperation` vía instancia acotada a la transacción).
- [x] No ampliar el CRUD genérico ni omitir Access Control para las solicitudes posteriores (endpoint dedicado; `operation: 'admin'` intacto).
- [x] Garantizar como máximo un alta inicial ante solicitudes concurrentes y documentar límites por adapter (serialización por slug en el proceso + `db.transaction` con recheck; limitación documentada para adapters sin transacción).

## Fase 4 — Verificación ✅

- [x] Tests con colección vacía/no vacía, `admin.user` explícito/fallback y ausencia de colección admin (`test/astro/integration/first-user.int.spec.ts`).
- [x] Tests de creación, password, hooks, validación, verify, Access Control y visitas directas posteriores.
- [x] Test concurrente de bootstrap; comprobar que no se crea más de un usuario.
- [x] Pruebas HTTP de redirects y regresión en `/api/*` (`test/astro/ssr/first-user-setup.spec.ts`, live condicional con `TEST_LIVE`).
- [x] Ejecutar tests específicos (`pnpm test:first-user`), `pnpm exec tsc --noEmit` y `pnpm --dir templates/basic build`.

## Fase 5 — Ajuste R3.5: login directo tras el alta ✅

- [x] `packages/astro/src/pages/api/admin/create-first-user.ts`: sin `verifyRequired`, iniciar sesión server-side (`getFlexicms().login` con email/username + password recibidos) y fijar la cookie con `setTokenCookie` (paridad con `loginOperation`); con verificación no se fija cookie.
- [x] `FirstUserForm.svelte`: al éxito sin verificación, `window.location.assign(redirect)` (antes pasaba por `/admin/login`); el flujo verify-pending y el 403/404 → login se conservan.
- [x] Tests: `first-user.int.spec.ts` (las credenciales del alta sirven para `flexicms.login` sin verificación) y `first-user-setup.spec.ts` (endpoint: login condicionado a `!verifyRequired` + `setTokenCookie`; form: redirect directo y sin `loginHref`).
