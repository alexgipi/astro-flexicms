# Plan Alta inicial del usuario Admin — FlexiCMS

- **Última actualización:** 2026-12-09 (ajuste R3.5: login directo tras el alta sin verificación)
- **Estado:** implementado (fases 1–4 + ajuste R3.5 completadas).
- **Referencia:** `spec.md`.
- **Depende de:** `../auth/`, `../../authentication/` y `../../local-api/`.

## Implementación

- **R1:** `getFirstUserState()` en `packages/core/src/auth/first-user.ts` (export `@flexicms/core/auth/first-user`): resuelve la colección con `getAdminUserCollection()` y cuenta vía Local API con `overrideAccess` (default), sin depender del `read` público.
- **R2:** `packages/astro/src/pages/admin/login.astro` redirige con 302 a `/admin/create-first-user` solo durante el estado vacío (conservando un `?redirect=` válido); la ruta nueva `packages/astro/src/pages/admin/create-first-user.astro` se cierra tras el bootstrap (redirige a `/admin` con acceso admin o a `/admin/login`) y responde 404 sin colección de auth. El middleware solo añade la ruta a `PUBLIC_ADMIN_PATHS` y las dos rutas (página y endpoint) se registran en los injectors de la integración (`src/injector/admin.ts` y `src/injector/api.ts`).
- **R3:** form dinámico con `buildFormMeta` + `FieldRenderer` (mismos componentes del form de documento), filtrando `join` e internos, con Email/Password/Confirm requeridos por defecto (`FirstUserForm.svelte`, cabecera con `auth.createFirstUserTitle`/`auth.createFirstUserDescription` en los 4 idiomas). La creación va al endpoint acotado `packages/astro/src/pages/api/admin/create-first-user.ts`. **Ajuste R3.5:** sin `auth.verify`, el mismo endpoint inicia sesión tras crear (`getFlexicms().login` + `setTokenCookie`, paridad con `loginOperation`) y `FirstUserForm.svelte` redirige directo al `redirect` en lugar de pasar por `/admin/login`; con verificación no se fija cookie y se muestra el aviso de verificación pendiente.
- **R4:** `createFirstUser()` re-verifica el vacío en servidor, serializa los intentos por slug dentro del proceso y ejecuta check + create dentro de `db.transaction` cuando el adapter la implementa (con instancia acotada al `db` de la transacción); sin transacción (Mongo), recheck inmediato documentado como limitación.

## Riesgos y decisiones (estado final)

- **Check-then-create:** resuelto por doble vía: serialización por slug en el proceso (cadena de promises) + transacción del adapter con recheck interno para instancias/ réplicas. Para una garantía estricta multi-instancia en Postgres se recomienda `transactionOptions` con aislamiento serializable; en Mongo (sin `transaction`, spec `database/transactions` pendiente) la ventana restante queda cubierta por el recheck + índice único de email, y se documenta como limitación.
- **Access Control:** el alta usa `overrideAccess` solo para el create del bootstrap; el acceso posterior al Admin sigue pasando por `operation: 'admin'` (probado con `access.admin: () => false`).
- **Campos de auth:** el payload del cliente se filtra server-side (`firstUserWritableFields`) excluyendo `join`, `hidden`/`writeProtected` e internos (`_verified`, `apiKey`, …); `prepareAuthWriteData` del pipeline vuelve a limpiar y hashea la contraseña. El `username` inyectado (obligatorio) se deriva del email cuando falta, igual que `createOperation`.
- **Auth opcional:** sin colección de auth, GET responde 404 y POST 404; el Admin sin auth conserva su comportamiento.
- **Último usuario eliminado:** sin marca persistente de bootstrap, eliminar todos los usuarios reactiva el setup (criterio de estado actual, fuera de alcance).
