# Plan Plugin Messages — FlexiCMS

- **Última actualización:** 2026-10-28
- **Estado:** completado y verificado; `@flexicms/plugin-messages` compone la colección (slug configurable) y sus campos mediante el pipeline existente.
- **Referencia:** `spec.md`.
- **Depende de:** `../spec.md`, `../../fields/relationship/spec.md` y `../../fields/text/spec.md`.

## Estado actual

- El core ya aplica plugins síncronos durante `defineConfig` (`src/lib/flexi/index.ts`).
- Los tipos de campo `relationship` y `textarea` están disponibles en `src/lib/flexi/types.ts`.
- `packages/plugin-messages/src/plugin.ts` añade la colección y falla explícitamente ante un slug `messages` existente.
- `packages/plugin-messages/src/plugin.test.ts` verifica la composición, la preservación de la entrada, el conflicto y la validación de la relación a `users`.

## Brechas

No quedan brechas pendientes dentro del alcance de esta spec. El plugin solo compone configuración; no implementa comportamiento runtime de mensajes.

## Enfoque aplicado

1. `packages/plugin-messages/src/index.ts` exporta `messagesPlugin()` como factory `FlexiCmsPlugin`.
2. `packages/plugin-messages/src/plugin.ts` añade la colección definida en `spec.md` sin mutar el config y rechaza el slug duplicado.
3. La suite offline cubre composición con `defineConfig`, el prerrequisito `users` mediante `validateConfig` y preservación de la configuración.

## Verificación

- `pnpm --filter @flexicms/plugin-messages typecheck`
- `pnpm test:plugin-messages`
- `pnpm typecheck`
- `pnpm test`
- `pnpm build`

## Fuera de enfoque

- Cambiar el core o introducir nuevas APIs para plugins.
- Crear endpoints, hooks, access, migraciones o lógica funcional de mensajes.
