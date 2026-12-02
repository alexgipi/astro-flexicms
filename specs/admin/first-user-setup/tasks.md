# Tasks Alta inicial del usuario Admin — FlexiCMS

- **Estado:** propuesta; pendiente de implementación.

## Fase 0 — Contrato y planificación ✅

- [x] `specs/admin/first-user-setup/spec.md`
- [x] `specs/admin/first-user-setup/plan.md`
- [x] `specs/admin/first-user-setup/tasks.md`
- [x] Registrar la propuesta en `specs/README.md`.

## Fase 1 — Detección de colección vacía

- [ ] Reutilizar `getAdminUserCollection()` y comprobar el estado vacío en servidor sin depender del read público.
- [ ] Definir una consulta eficiente y consistente con los adapters soportados.
- [ ] Mantener intacto el comportamiento si no hay colección de auth para el Admin.

## Fase 2 — Rutas y formulario de alta

- [ ] Redirección desde `/admin/login`: si la colección admin está vacía, `302` a `/admin/create-first-user` (conservando `?redirect=` válido); sin cambios en el middleware ni en el resto de rutas.
- [ ] Añadir `/admin/create-first-user` con aspecto forgot-password: `AuthLayout` **sin logo**, cabecera (título + descripción) y form, con estados de carga, validación y error.
- [ ] Claves i18n nuevas en `@flexicms/translations` (`auth.createFirstUserTitle` = `Welcome`, `auth.createFirstUserDescription` = `To begin, create your first user.`) con valores en `en`/`es`/`ca`/`fr`.
- [ ] Form dinámico desde los campos de la colección de usuario con los mismos componentes del form de documento; excluir campos `join` e internos (`hidden`/`writeProtected`); Email/Password/Confirm Password requeridos por defecto (validación de coincidencia con `auth.passwordMismatch`); el resto requerido solo con `required: true`.
- [ ] Impedir que una visita directa al alta muestre el formulario cuando ya existe un usuario.
- [ ] Cubrir auth.verify y el flujo de login tras la creación.

## Fase 3 — Creación segura del primer usuario

- [ ] Implementar una operación de bootstrap server-side que vuelva a verificar el estado vacío.
- [ ] Reutilizar validación, hooks y hash de contraseña del pipeline auth de FlexiCMS.
- [ ] No ampliar el CRUD genérico ni omitir Access Control para las solicitudes posteriores.
- [ ] Garantizar como máximo un alta inicial ante solicitudes concurrentes y documentar límites por adapter.

## Fase 4 — Verificación

- [ ] Tests con colección vacía/no vacía, `admin.user` explícito/fallback y ausencia de colección admin.
- [ ] Tests de creación, password, hooks, validación, verify, Access Control y visitas directas posteriores.
- [ ] Test concurrente de bootstrap; comprobar que no se crea más de un usuario.
- [ ] Pruebas HTTP de redirects y regresión en `/api/*`.
- [ ] Ejecutar tests específicos, `pnpm exec tsc --noEmit` y `pnpm astro build`.
