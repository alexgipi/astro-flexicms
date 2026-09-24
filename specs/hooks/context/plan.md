# Plan Hook Context — FlexiCMS

- **Estado:** implementado (tipos, contexto aislado por operación y ejecutor mínimo `runHooks`).
- **Referencia:** `../../../docs/hooks/context.md`
- **Depende de:** `../overview/`

## Estado actual

- `HookContext`/`RequestContext` viven en `src/lib/flexi/context.ts`; `FieldHookArgs` y `AfterErrorHookArgs` ya los usan.
- `buildAccessRequest(..., context)` propaga el mismo objeto a access y hooks; `req.flexicms` y `req.user` están tipados.
- Las rutas REST, el middleware y `auth/operations` crean un contexto nuevo al iniciar cada operación.
- `runHooks` (ejecutor secuencial y async-aware) garantiza contexto único, `req.context` compartido y propagación de errores.
- La integración de la ejecución de hooks en el lifecycle REST queda para `../overview/`, `../collections/`, `../globals/` y `../fields/`.

## Enfoque

1. Introducir `HookContext` como objeto aislado por operación.
2. Añadirlo a los argumentos de collection/global/field hooks.
3. Propagar `req.flexicms`, `req.user` y `req.context` cuando existan.
4. Excluir contexto de persistencia, serialización y respuestas.

## Riesgos

- Compartir una referencia global causaría fugas entre requests.
- Heredar implícitamente contexto en operaciones anidadas puede provocar loops.
- Tipar el contexto demasiado pronto limitaría hooks de usuario.

## Orden sugerido

1. Tipos públicos.
2. Creación por operación.
3. Propagación en el ejecutor.
4. Tests de aislamiento y comunicación entre hooks.
