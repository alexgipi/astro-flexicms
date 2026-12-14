# Spec Root Components — FlexiCMS

- **Referencia:** `docs/custom-components/root-components.mdx` (Payload como referencia conceptual; implementación Astro + Svelte).
- **Ámbito:** configuración raíz `admin.components`, descubrimiento/import map y sustitución o inserción progresiva de componentes Svelte en puntos raíz del Admin.
- **Última actualización:** 2026-11-25
- **Estado:** Implementación completa: slots de inserción y reemplazo renderizados, incluido `settingsMenu` como popup floating-ui; verificado con typecheck Core/Astro, `test/astro/ssr/admin-settings-menu.spec.ts` y build de `templates/basic`. `views` sigue diferido a su spec.
- **Dependencias:** infraestructura de import map de `packages/core/src/import-map/`; providers definidos en `specs/custom-components/custom-providers/`.

## Contexto

Los custom components de campos ya se configuran en `field.admin.components` y se resuelven mediante el import map. La configuración raíz `FlexiCmsConfig.admin` todavía no define `components`, y el descubrimiento actual del import map solo recorre componentes de campos de colecciones y globals.

El Admin se integra con Astro y sus piezas interactivas son islas Svelte independientes. Los paths de Payload describen componentes React y no son una implementación literal para FlexiCMS. Los root components de FlexiCMS serán componentes Svelte referenciados por path y se renderizarán progresivamente en la integración de Astro.

Esta spec cubre los slots raíz documentados, excepto `providers`, cuya semántica corresponde a la spec hermana, y `views`, que se difiere expresamente.

## Requisitos

### R1 — Configuración y tipos

- **R1.1** `FlexiCmsConfig.admin.components` permite configurar los slots raíz de esta spec sin afectar `admin.user` ni `admin.i18n`.
- **R1.2** Los slots de inserción aceptan una referencia o una lista ordenada de referencias de componentes: `actions`, `afterDashboard`, `afterLogin`, `afterNavLinks`, `beforeDashboard`, `beforeLogin`, `beforeNavLinks`, `header` y `settingsMenu`.
- **R1.3** `Nav` acepta una referencia. `graphics` y `logout` son objetos anidados, no nombres de propiedades planas: `graphics?: { Icon?: string; Logo?: string }` y `logout?: { Button?: string }`. La notación `graphics.Icon`/`logout.Button` describe el path de acceso a la propiedad.
- **R1.4** Las referencias usan la convención de paths del import map de FlexiCMS. Los componentes Svelte se referencian por su archivo `.svelte` y export default, acorde con la normalización existente.
- **R1.5** `providers` se tipa y especifica en `specs/custom-components/custom-providers/`; su presencia en `admin.components` no cambia la semántica de los slots de esta spec.
- **R1.6** `views` no se añade al tipo ni al runtime en esta spec. Su configuración y renderizado quedan pendientes de una spec específica.

La forma configurada correspondiente es, por ejemplo:

```ts
admin: {
  components: {
    graphics: {
      Icon: '/src/admin/Icon.svelte',
      Logo: '/src/admin/Logo.svelte',
    },
    logout: {
      Button: '/src/admin/LogoutButton.svelte',
    },
  },
}
```

No se admiten claves literales `"graphics.Icon"`, `"graphics.Logo"` ni `"logout.Button"`.

### R2 — Descubrimiento e import map

- **R2.1** El generador descubre las referencias configuradas en todos los slots raíz de R1, incluyendo referencias únicas y arrays.
- **R2.2** El tipo y el descubrimiento conservan la estructura anidada: recorren `components.graphics.Icon`, `components.graphics.Logo` y `components.logout.Button`; no buscan claves planas con nombres punteados.
- **R2.3** Las referencias raíz comparten la normalización y deduplicación ya usada por componentes de campos.
- **R2.4** Una referencia inválida informa su ubicación raíz (por ejemplo, `admin.components.graphics.Icon` o `admin.components.logout.Button`) para facilitar el diagnóstico.
- **R2.5** Cambiar la configuración raíz actualiza el import map en los flujos de desarrollo y build ya soportados.
- **R2.6** La inclusión en el import map no implica que el componente ya se renderice en el Admin.

### R3 — Inserción antes/después

- **R3.1** `beforeDashboard` y `afterDashboard` se renderizan antes y después del contenido predeterminado del Dashboard, respectivamente.
- **R3.2** `beforeLogin` y `afterLogin` se renderizan antes y después del formulario de Login, respectivamente.
- **R3.3** `beforeNavLinks` y `afterNavLinks` se renderizan antes y después de los enlaces predeterminados de navegación, respectivamente.
- **R3.4** `header` se renderiza por encima de la cabecera estándar del Admin.
- **R3.5** `actions` se renderiza en el área de acciones de la cabecera del Admin.
- **R3.6** `settingsMenu` se renderiza en el menú de configuración correspondiente, cuando dicho menú esté disponible en el Admin.
- **R3.7** Cada lista conserva el orden definido en la configuración.

### R4 — Reemplazo de componentes

- **R4.1** `Nav` reemplaza la navegación estándar completa cuando está configurado.
- **R4.2** `graphics.Icon` reemplaza el gráfico compacto usado por la navegación y `graphics.Logo` el gráfico completo usado por la vista de Login.
- **R4.3** `logout.Button` reemplaza el botón de logout estándar sin alterar el endpoint/flujo de logout de FlexiCMS salvo que el componente custom decida no utilizarlo.
- **R4.4** Si un slot singular no está configurado, se conserva el componente estándar de FlexiCMS.

### R5 — Integración Astro + Svelte

- **R5.1** Los componentes custom se resuelven desde el import map y se montan como componentes Svelte en el árbol/isla que contiene el slot.
- **R5.2** La configuración y el registro de paths pueden completarse antes de implementar el renderizado de los slots.
- **R5.3** Los contratos de props específicos de cada slot se definen junto con la implementación de ese slot; no se exponen props React ni APIs de Payload.
- **R5.4** La implementación no asume que el contexto Svelte cruza entre islas Astro/Svelte independientes.

## Fuera de alcance

- `admin.components.views`: queda diferido hasta definir su contrato de rutas, reemplazo y props en una spec independiente.
- Renderizar todos los slots en la primera fase; se implementan progresivamente por grupos de componentes.
- Componentes React, JSX/TSX o componentes `.astro` como targets dinámicos del import map de Svelte.
- Reemplazos de componentes a nivel de Collection, Global o Field, cubiertos por sus contratos propios: los slots de Field están en [`../field-components/`](../field-components/).

## Criterios de aceptación (Definition of Done)

- [x] R1: tipos de `admin.components` para los slots raíz definidos; `views` excluido explícitamente.
- [x] R2: el import map descubre, normaliza, deduplica y reporta errores de referencias de slots raíz.
- [x] R3: los slots de inserción renderizan en las posiciones contractuales y respetan el orden (`settingsMenu` renderizado como popup floating-ui en `SettingsMenu.svelte`; evidencia: `test/astro/ssr/admin-settings-menu.spec.ts`).
- [x] R4: los slots de reemplazo conservan fallback estándar cuando no hay override y reemplazan el componente correspondiente cuando sí lo hay.
- [x] R5: integración Astro + Svelte verificada sin asumir contexto compartido entre islas (compilación SSR de cada superficie en `test/astro/ssr/admin-settings-menu.spec.ts`; build de `templates/basic` en verde).
- [x] Tests Vitest de descubrimiento/import map para slots raíz (unitarios).
- [x] Ejemplo consumidor con componentes `.svelte` en `templates/basic/src/admin-custom-components/`.

## Decisiones

- La primera fase es configuración, tipos y registro en el import map; que un componente figure en el mapa no implica que el Admin ya lo use.
- La API se inspira en Payload, pero los módulos y el renderizado pertenecen a FlexiCMS/Astro/Svelte.
- Los slots se pueden cerrar y verificar progresivamente; no se declara la feature completa mientras falten slots del contrato.
- `providers` tiene una spec separada porque su alcance y composición difieren de un slot visual normal.
- Contrato de props de `settingsMenu` (definido al implementar el slot, conforme a R5.3): cada componente custom recibe `close(): void` para cerrar el popup tras una acción y `i18n: AdminI18nClientConfig` de la isla del Sidebar. El botón de engranaje solo se renderiza cuando hay componentes configurados; el popup usa `@floating-ui/dom` con `strategy: 'fixed'` y se portalea a `<body>` (z-index 1001) para escapar tanto del overflow del sidebar como de su stacking context (`position: sticky`), quedando por encima de los campos del form (z-index ≤ 1000) y por debajo del FormDrawer (z-index 1200).
