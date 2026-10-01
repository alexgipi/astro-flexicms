# Plan UI Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-10-01
- **Estado:** ampliación en curso; link dinámico implementado y verificado por tests, queda QA manual en navegador.
- **Prerrequisito:** infraestructura común + renderizador de campos (common Fase 3). ✅

## Estado actual (implementado)

- `UIFieldType` en `src/lib/flexi/types.ts` (`type: 'ui'`, `name` opcional).
- `validateConfig` lo permite en cualquier posición y rechaza las opciones de dato.
- `toClientField` lo emite como nodo de presentación sin valor.
- `effectiveFields()` (datos) lo descarta; `FieldRenderer`/`UIField.svelte` lo renderizan.
- `src/lib/admin/ui-html.ts`: saneado por allowlist, idempotente.
- Link dinámico en `admin.link`: metadata plain JSON, path seguro sobre draft y href HTTPS codificado en el renderer Svelte.

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| — | Ninguna de implementación | — | — |
| G1 | `admin.components.*` fuera de scope | R9 | No permite registrar widgets arbitrarios; se admite HTML sanitizado y link declarativo |
| G2 | Verificación manual del render en el navegador | DoD | QA |
| G3 | QA manual del link dinámico en navegador | UI spec R2/R4 | Stripe Dashboard link |

## Decisiones de diseño

- **Allowlist en lugar de blacklist**: el `admin.description` se renderiza con `{@html}`. Una lista negra de etiquetas es frágil (SVG MathML, `on*`, `javascript:`, `data:`); la allowlist solo deja pasar etiquetas presentacionales conocidas. El contenido viene de la config del desarrollador, pero la defensa en profundidad evita que una config compromise o un CMS anidado introduzca XSS en el panel.
- **El texto sobrevive**: al descartar una etiqueta no permitida se conserva su contenido, para no perder texto útil por usar una etiqueta no listada.
- **Pila de aperturas**: si se descarta la apertura de un `<a>` (por `href` no seguro), también se descarta su cierre, evitando `</a>` huérfanos y garantizando idempotencia.
- **Exclusión en la capa de datos, no en el render**: `ui` se quita en `effectiveFields()` (usado por draft/serialize/validate), mientras el renderizador sigue recibiendo los nodos para dibujarlos. Es un solo punto de exclusión en lugar de uno por cada consumidor.
- **`name: ''` en `toClientField`**: el renderizador itera con `{#each fields as field (field.name)}`; una `ui` sin `name` necesita una clave sintética (`field.name || 'layout-frame-' + index`) para no romper el keyed each.

## Orden sugerido (completado)

1. Tipos + `validateConfig` (permitir en cualquier posición). ✅
2. `UIField.svelte` + `ui-html.ts` (allowlist). ✅
3. Exclusiones de serialización/persistencia. ✅
4. Checks automáticos + fixture en `flexicms.config.ts`. ✅

## Ampliación Stripe

1. Añadir el tipo serializable `admin.link` para `ui` y validarlo en config.
2. Propagar link metadata a `FormFieldMeta` y `UIField.svelte` junto con el documento draft.
3. Resolver solo own-properties y codificar el valor; permitir prefijos HTTPS sin credentials/query/hash.
4. Añadir checks unitarios de paths, URLs, encoding y ausencia de link para valores vacíos.

## Riesgos

- ~~XSS~~ → mitigado por la allowlist de R5.
- Añadir una etiqueta nueva al `ui` exige tocar `ALLOWED_TAGS` en `ui-html.ts`; está documentado en la spec.
