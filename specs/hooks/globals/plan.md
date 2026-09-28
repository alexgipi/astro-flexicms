# Plan Global Hooks — FlexiCMS

- **Última actualización:** 2026-09-27
- **Estado:** implementado y verificado. Ver `../overview/`, `../context/` y `../../access-control/`.
- **Referencia:** `../../../docs/hooks/globals.md`
- **Depende de:** `../overview/`, `../context/`, `../../access-control/`

## Estado actual

- `Global` expone `GlobalHooks` en `src/lib/flexi/types.ts`.
- Globals tienen GET y POST (upsert) en `src/pages/api/globals/[global].ts`, que delegan en `findGlobal`/`updateGlobal` de la capa común; ahí se ejecutan los hooks de lectura y actualización.
- El ejecutor y el contexto son los mismos de collection hooks (`src/lib/hooks/`).
- Access control de globals y campos protegidos se respetan: `afterRead` no puede reintroducir campos eliminados.
- Verificación: `scripts/global-hooks-test.ts`.

## Enfoque

1. Añadir `GlobalHooks` al contrato de `Global`.
2. Integrar lifecycle de lectura y actualización singleton.
3. Reutilizar ejecutor y contexto de collection hooks.
4. Aplicar transformaciones antes de persistir y después de leer.

## Riesgos

- Un global no tiene CRUD completo: solo read/update en la API actual.
- `afterRead` debe respetar access y fields protegidos.
- La actualización debe conservar comportamiento upsert existente.

## Orden sugerido

1. Tipos. ✔
2. Hooks de GET. ✔
3. Hooks de POST. ✔
4. Errores, access y regresión de upsert. ✔
