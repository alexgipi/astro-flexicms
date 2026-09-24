# Plan Hooks Overview — FlexiCMS

- **Estado:** no implementado; los tipos de field hooks existen, pero no hay ejecución centralizada.
- **Referencia:** `../../../docs/hooks/overview.md`
- **Depende de:** `../context/`

## Estado actual

- `FieldHooks` está definido en `src/lib/flexi/types.ts`.
- Los hooks no se ejecutan todavía en el pipeline REST.
- Las rutas REST combinan directamente parsing, access, validación, casting y persistencia.
- No existe un ejecutor común de lifecycle hooks.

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
- No implementar todavía Local API ni jobs.
- Se implementan los hooks de auth de colección y el root `afterError`.
- `req.flexicms` es el nombre canónico.

## Riesgos

- Integrar hooks directamente en cada ruta produciría divergencias; debe existir un ejecutor común.
- `afterRead` no puede reintroducir campos eliminados por access/hidden.
- Los hooks nested necesitan respetar `siblingData` y paths.
- Los efectos secundarios no awaited no deben confundirse con operaciones transaccionales.

## Orden sugerido

1. `../context/`
2. ejecutor común y tipos compartidos
3. `../collections/`
4. `../globals/`
5. `../fields/`
6. verificación REST y regresión de access
