# Tasks Plugin Messages — FlexiCMS

- **Estado:** completado y verificado; `@flexicms/plugin-messages` compone la colección (slug configurable) y sus campos mediante el pipeline existente.

## Fase 1 — Paquete y transformación de configuración

- [x] Crear `packages/plugin-messages` como `@flexicms/plugin-messages`.
- [x] Exportar `messagesPlugin()` como factory del contrato `FlexiCmsPlugin`.
- [x] Añadir `messages` con los campos especificados, preservando el resto de la configuración.
- [x] Rechazar explícitamente una colección preexistente con slug `messages`.

## Fase 2 — Pruebas y documentación de uso

- [x] Añadir pruebas de composición con `defineConfig` para colección y campos (`packages/plugin-messages/src/plugin.test.ts`).
- [x] Probar preservación/no mutación de la configuración y conflicto de slug.
- [x] Verificar que la validación normal informa si falta la colección destino `users`.
- [x] Añadir el script `pnpm test:plugin-messages` y documentar el uso mínimo del plugin (`packages/plugin-messages/README.md`).
- [x] Ejecutar typecheck, prueba específica, suite raíz y build.
