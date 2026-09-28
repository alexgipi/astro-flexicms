# Plan Hooks Overview — FlexiCMS

- **Última actualización:** 2026-09-27
- **Estado:** implementado y verificado. Fases 1–5 completadas; los hooks de colección, global, campo y el `afterError` raíz se ejecutan desde la capa de operaciones. Ver `spec.md` (DoD) y `tasks.md`.
- **Referencia:** `../../../docs/hooks/overview.md`
- **Depende de:** `../context/`

## Estado actual

- `FieldHooks`, `CollectionHooks` y `GlobalHooks` están definidos en `src/lib/flexi/types.ts`.
- El ejecutor común (`runHooks` en `src/lib/hooks/`) es sequential y async-aware, y se invoca desde la capa de operaciones de `src/lib/local-api/operations.ts`; REST delega en ella.
- El contexto por operación está aislado y disponible como `req.context` / `args.context`.
- `req.flexicms` está inyectado en access y hooks (`buildHookRequest`, `buildAccessRequest`).
- Los hooks de auth de colección y el `afterError` raíz están conectados.
- Verificación: `scripts/hooks-overview-test.ts` (26 ✓) y `scripts/context-test.ts` (28 ✓).

## Enfoque

1. Fijar el contrato común de `HookContext` y argumentos.
2. Crear un ejecutor secuencial y async-aware.
3. Integrarlo en una capa de operaciones reutilizable por REST.
4. Conectar colecciones, globals y fields sin duplicar lógica.
5. Añadir smoke tests para orden, transformación, errores y aislamiento.

## Decisiones

- Server-side only.
- Hooks definidos como arrays y ejecutados en serie.
- Los errores cancelan la operación.
- Local API, GraphQL, plugins y jobs quedan fuera de alcance (ver `spec.md` § Fuera de alcance).
- Se implementan los hooks de auth de colección y el root `afterError`.
- `req.flexicms` es el nombre canónico.

## Riesgos

- Integrar hooks directamente en cada ruta produciría divergencias; debe existir un ejecutor común.
- `afterRead` no puede reintroducir campos eliminados por access/hidden.
- Los hooks nested necesitan respetar `siblingData` y paths.
- Los efectos secundarios no awaited no deben confundirse con operaciones transaccionales.

## Orden sugerido

1. `../context/` ✔
2. ejecutor común y tipos compartidos ✔
3. `../collections/` ✔
4. `../globals/` ✔
5. `../fields/` ✔
6. verificación REST y regresión de access ✔
