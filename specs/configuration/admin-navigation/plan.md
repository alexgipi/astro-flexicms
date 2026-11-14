# Plan Configuración de navegación Admin — FlexiCMS

Implementación y evidencia frente al contrato de `spec.md`.

- **Última actualización:** 2026-11-13
- **Estado:** Fases 1–4 completadas; implementado y verificado.

## Estado implementado

- `packages/core/src/flexi/types.ts` exporta `AdminNavigationOptions` y permite `group`/`hidden` en Collections y Globals; `config-helpers.ts` valida ambos.
- `packages/astro/src/lib/admin-navigation-model.ts` agrupa colecciones y globals por etiqueta localizada; Sidebar conserva las secciones predeterminadas y preferencias actuales.
- `packages/astro/src/lib/admin-navigation.ts` evalúa `hidden` una vez por recurso y petición, falla cerrado y filtra los enlaces del sidebar/Dashboard.
- `packages/astro/src/middleware.ts` protege las rutas Admin anidadas con 404; el listado de colección reutiliza la pantalla localizada `readDenied`. Las APIs no pasan por esta comprobación.
- Evidencia: `test/core/unit/admin-navigation.unit.spec.ts`, `test/astro/ssr/admin-navigation.spec.ts`, `pnpm --filter @flexicms/astro typecheck`, `pnpm --dir templates/basic typecheck` y `pnpm --dir templates/basic build`.

## Brechas restantes

- No quedan brechas de implementación conocidas en el alcance de esta spec. La QA visual manual queda como verificación complementaria; el componente Svelte compila en SSR y conserva el layout responsive existente.

## Enfoque aplicado

1. Se añadió el tipo común sin cambiar la semántica de access existente.
2. La función de visibilidad server-side recibe el usuario actual/null y memoiza por petición; errores o retornos no booleanos ocultan el recurso.
3. El modelo de navegación fusiona grupos por etiqueta localizada y mantiene secciones predeterminadas y preferencias anteriores.
4. El middleware verifica cada ruta Admin del recurso antes de renderizarla; el listado usa la pantalla SSR de `readDenied` y las rutas anidadas responden 404. REST/Local API permanecen intactas.
5. Las pruebas cubren validación, agrupación localizada mixta, callback por usuario, fail-closed, rutas anidadas y compilación SSR.

## Decisiones

- Se mantienen los toggles y preferencias persistidos de las secciones predeterminadas; los grupos compartidos son plegables y su estado se persiste por una identidad derivada de la configuración, no de la etiqueta traducida. Las preferencias antiguas por etiqueta se migran al identificador estable.
- `group: false` excluye enlaces (incluidas las tarjetas de navegación del Dashboard) sin bloquear rutas; `hidden` excluye el recurso y sus rutas Admin.
- La función de `hidden` se ejecuta y memoiza en el servidor por petición; solo el valor `group` serializable llega al cliente.
- El alcance sigue limitado a `group` y `hidden`; no establece paridad del resto de la configuración documentada.
