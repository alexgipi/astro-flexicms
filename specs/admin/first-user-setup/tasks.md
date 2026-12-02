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

## Fase 2 — Rutas y formulario de setup

- [ ] Añadir `/admin/create-first-user` reutilizando o reproduciendo el formulario de login (`AuthLayout`, mismos estilos/estructura) con estados de carga, validación y error.
- [ ] Adaptar el middleware: redirigir al setup solo si la colección admin está vacía; conservar login/guard en el resto de los casos.
- [ ] Impedir que una visita directa al setup muestre el formulario cuando ya existe un usuario.
- [ ] Cubrir campos requeridos, auth.verify y el flujo de login tras la creación.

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
