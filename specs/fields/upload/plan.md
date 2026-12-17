# Plan Upload Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`).

- **Última actualización:** 2026-09-26
- **Estado:** tipo/config, persistencia, populate, UI Admin y verificación implementados. El modal recoge los campos requeridos con control compatible y bloquea los tipos complejos; `unique` con `hasMany` se rechaza durante la validación de config. No quedan pendientes en este scope.
- **Prerrequisitos:** core de uploads (`../../upload/spec.md`) y contrato Local API (`../../local-api/spec.md`).

## Estado actual

- `UploadFieldType` declara `relationTo`, `hasMany`, `minRows`, `maxRows`, `maxDepth`, `filterOptions`, `displayPreview` y las opciones Admin; la config cliente se serializa/sanitiza.
- `validateConfig` comprueba que los destinos existan y tengan uploads habilitados.
- Persistencia/casting y validación soportan referencias simples, polimórficas y `hasMany`; populate respeta depth y `access.read`.
- El endpoint/picker aplica access y `filterOptions`. El Admin permite selección existente, single/multi, orden, límites, preview y subida nueva con file picker/drag-and-drop.
- El preview del valor actual consulta primero el objeto que ya viene populado (`initialValue`/`value`), y solo hidrata referencias que contienen ID. La consulta de opciones de la galería no debe bloquear el render de ese objeto.
- La subida nueva usa `POST /api/{target}` con `file` y `_payload` formado por los campos requeridos editables recogidos en el modal. Reutiliza create normal, access, hooks, validación y storage. Si el upload creado no supera `filterOptions`, queda sin referencia en el field, pero el documento/archivo creado no se revierte.
- Existen `test/core/unit/upload-field-config.unit.spec.ts`, `test/core/unit/upload-field-runtime.unit.spec.ts` y `test/astro/ssr/upload-field-component-check.spec.ts` para config/serialización, runtime y contrato estático del admin.
- `test/core/integration/upload-field-local-api.int.spec.ts` cubre el pipeline Local API con una `MemoryDatabase` y storage temporal: formas single/polimórfica/`hasMany`, `minRows`/`maxRows`, `filterOptions` por operación, lectura denegada del destino, `update` por `id` y por `where`, globals y borrado de referencia sin tocar el storage.
- `test/upload/upload-field-http.int.spec.ts` cubre el endpoint de opciones y el create multipart del destino: `Where` y función por operación, `createFields`, `canCreate`, `displayPreview`, `validateSelected`, búsqueda, previews, hooks, `access.create` denegado y serving con `?size=`.
- El populate resuelve uploads del nivel superior, de contenedores presentacionales y de `group`/`array`/`blocks`/`richText`; respeta `maxDepth` (default `0`) y `depth` sin consumir niveles por entrar en contenedores (`test/core/unit/nested-populate.unit.spec.ts`).
- El bloqueo de campos requeridos complejos es definitivo: no se implementarán controles para ellos en este scope.

## Brechas

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| — | Sin brechas abiertas. Las limitaciones de populate anidado y de campos requeridos complejos están documentadas en `spec.md` como decisiones, no como trabajo pendiente. |

## Enfoque

1. **Implementado — Tipo y configuración:** mantener `UploadFieldType`, el union `ClientField`, sanitización/serialización y la validación de destinos alineados.
2. **Implementado — Persistencia/populate:** conservar las formas single, polimórfica y `hasMany`, `filterOptions`, depth y access read.
3. **Implementado — Admin base:** mantener picker/modal, selección existente, preview inmediato desde el objeto populado, fallback de hidratación, subida nueva y validación previa a añadir la referencia.
4. **Implementado — Subida con datos requeridos:** el endpoint devuelve los campos requeridos con control compatible y el modal los manda en `_payload`; los tipos complejos se bloquean con un mensaje que dirige a la colección destino.
5. **Implementado — Contrato `unique`/`hasMany`:** se rechaza la combinación durante la validación de configuración.
6. **Implementado — Verificación:** Local API (`test:upload-field:local-api`), HTTP (`test:upload-field:http`), runtime/config (`test:upload-field`) y checks de compilación de los componentes.

## Verificación

```
pnpm test:upload-field            # config, runtime y componentes
pnpm test:upload-field:local-api  # pipeline Local API con MemoryDatabase
pnpm test:upload-field:http       # endpoint de opciones y create multipart (requiere el dev server)
pnpm typecheck
```

Los tests HTTP requieren el dev server (`astro dev --background`) y la base de datos configurada; no hay cobertura de navegador, así que el comportamiento visual del picker/modal se verifica con los checks de compilación de `svelte/compiler` y con las aserciones HTTP del endpoint que consume.
