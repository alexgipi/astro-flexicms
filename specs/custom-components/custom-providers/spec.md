# Spec Custom Providers — FlexiCMS

- **Referencia:** `docs/custom-components/custom-providers.mdx` (concepto de Payload; providers adaptados a Svelte 5).
- **Ámbito:** configuración `admin.components.providers`, registro en import map y composición de providers Svelte alrededor de las islas Svelte del Admin.
- **Última actualización:** 2026-11-20
- **Estado:** Propuesta; pendiente de implementación.
- **Dependencias:** `specs/custom-components/root-components/` para la propiedad raíz y puntos de montaje; integración Astro + Svelte de `packages/astro/`.

## Contexto

Payload monta sus providers React como wrappers anidados dentro de un árbol React raíz que contiene las rutas del Admin. En FlexiCMS, Astro genera las páginas y los componentes interactivos del Admin se montan como islas Svelte independientes. El contexto Svelte (`setContext`/`getContext`) solo fluye por descendientes de la misma instancia; no atraviesa islas ni componentes Astro.

Por tanto, `admin.components.providers` en FlexiCMS no promete un único contexto React-equivalente que envuelva globalmente el Admin. La adaptación es una cadena de providers Svelte aplicada a cada isla Svelte del Admin que tenga descendientes custom que deban consumirla. Cada isla crea sus propias instancias de provider y su propio contexto.

## Requisitos

### R1 — Configuración y referencias

- **R1.1** `FlexiCmsConfig.admin.components.providers` acepta una lista ordenada de referencias de componentes Svelte.
- **R1.2** Las referencias usan el formato de paths del import map de FlexiCMS y la convención Svelte existente (archivo `.svelte`, export default).
- **R1.3** La lista omitida o vacía equivale a no aplicar providers custom.
- **R1.4** El tipo raíz de `admin.components` se comparte con `specs/custom-components/root-components/`; esta spec es dueña de la semántica y runtime de `providers`.

### R2 — Import map

- **R2.1** El import map descubre cada referencia de `admin.components.providers`.
- **R2.2** Las referencias repetidas se deduplican con el mecanismo común sin alterar el orden de la lista configurada.
- **R2.3** Un path inválido informa `admin.components.providers` y el índice/entrada que causó el error cuando sea posible.
- **R2.4** La fase de registro/import map puede completarse sin montar todavía los providers en el Admin.

### R3 — Contrato de provider Svelte 5

- **R3.1** Un provider es un componente Svelte que recibe y renderiza sus descendientes mediante el snippet `children` de Svelte 5.
- **R3.2** El provider puede establecer valores con `setContext` durante la inicialización y los componentes descendientes de la misma isla pueden leerlos con `getContext` o la API de contexto de Svelte 5.
- **R3.3** No se requiere ni se admite el patrón React (`ReactNode`, `createContext`, JSX o directiva `'use client'`) como contrato de FlexiCMS.
- **R3.4** FlexiCMS no promete props implícitas de Payload (por ejemplo, `payload`, `permissions` o `user`) al provider. Los datos/configuración disponibles deben pasarse de forma explícita en una futura API, nunca asumirse por paridad.
- **R3.5** El provider debe renderizar sus children para que el árbol del Admin y los custom components descendientes sigan visibles.

### R4 — Composición alrededor de islas

- **R4.1** En cada isla Svelte integrada, la lista configurada se compone como wrappers alrededor del componente raíz de esa isla.
- **R4.2** El orden es estable y compatible con la convención de Payload: el primer provider de la lista es el wrapper más externo. Para `[A, B]`, el árbol es `A > B > Isla`.
- **R4.3** El provider y los componentes que consumen su contexto se montan en la misma instancia/árbol Svelte.
- **R4.4** Cada isla obtiene instancias independientes de los providers. La configuración compartida no implica estado de contexto compartido entre Dashboard, Sidebar, formularios, Login u otras islas.
- **R4.5** Los providers no envuelven markup SSR arbitrario de Astro ni establecen contexto accesible desde componentes `.astro`.
- **R4.6** Los providers aplicados a una isla no tienen obligación de estar disponibles en una isla que no haya integrado el wrapper.

### R5 — SSR, hidratación y aislamiento

- **R5.1** Los providers pueden ejecutarse durante SSR y durante la hidratación cliente de su isla, conforme al ciclo de vida de Svelte.
- **R5.2** El estado mutable específico de una instancia/request se crea dentro del provider, no en un singleton mutable de módulo compartido por el servidor.
- **R5.3** El provider mantiene consistencia de markup/estado inicial entre SSR e hidratación y difiere las APIs exclusivas del browser a los lifecycle apropiados.
- **R5.4** No se exponen secretos ni datos server-only mediante props serializadas al cliente.
- **R5.5** Un store `$state` compartido por módulo en el cliente puede ser una técnica de coordinación separada, pero no forma parte de la garantía de `setContext` ni de la API base de providers; cualquier estado compartido entre islas debe diseñarse y especificarse aparte con aislamiento SSR explícito.

### R6 — Alcance y fases

- **R6.1** La primera fase permite configurar y tipar providers y registrarlos en el import map, sin exigir renderizado en el Admin.
- **R6.2** El runtime se integra progresivamente en las islas Svelte pertinentes; el cierre documenta exactamente qué islas aplican providers.
- **R6.3** El contrato no afirma que FlexiCMS replique el provider React global de Payload mientras el Admin conserve árboles/islas Svelte separados.

## Fuera de alcance

- Compartir automáticamente un mismo contexto o estado de provider entre islas Astro/Svelte.
- Convertir el Admin completo en una única aplicación/isla Svelte.
- Un store global de browser, sincronización entre pestañas o persistencia de estado entre navegación/reloads.
- APIs de contexto público para acceder a usuario, permisos, configuración, traducciones u otros datos internos del Admin; requieren diseño independiente.
- `admin.components.views`, diferido a una spec de custom views.

## Criterios de aceptación (Definition of Done)

- [ ] R1: `admin.components.providers` está tipado como una lista ordenada de referencias Svelte.
- [ ] R2: el import map registra, deduplica y diagnostica referencias de providers.
- [ ] R3: un ejemplo Svelte 5 crea contexto y lo consume desde descendants usando el contrato `children`.
- [ ] R4: las islas Svelte integradas reciben wrappers en el orden definido; se documenta el alcance independiente por isla.
- [ ] R5: tests SSR/hidratación verifican la ausencia de estado mutable filtrado entre instancias/requests y el comportamiento de contexto por isla.
- [ ] R6: la documentación distingue claramente providers por isla de un provider global React de Payload.
- [ ] Tests Vitest/unitarios y de integración desde un consumidor externo cubren registro, orden, renderizado e aislamiento.

## Decisiones

- `providers` significa composición de contexto Svelte por árbol/isla, no un provider global que envuelve todas las páginas Astro.
- El primer elemento configurado es el wrapper más externo, igual que el orden observable de anidamiento de Payload.
- El mismo provider configurado puede instanciarse varias veces; el estado de contexto no se comparte entre esas instancias.
- Para compartir estado entre islas se requiere una solución explícita adicional; un singleton `$state` no se convierte en contexto global y puede ser inseguro si se usa en SSR.
- La documentación de Payload es referencia conceptual; el ejemplo final debe usar las APIs y tipos de Svelte 5.
