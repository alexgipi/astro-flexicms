# Spec UI Field — FlexiCMS

- **Referencia:** `docs/fields/ui.md` (Payload)
- **Ámbito:** campo `ui`: renderiza contenido arbitrario (componente o HTML) en el Admin **sin guardar ningún dato**. Las opciones comunes viven en `../common/spec.md`; aquí solo las específicas del tipo.
- **Última actualización:** 2026-10-01
- **Prerrequisitos:** `specs/fields/common/spec.md` y la Fase UI de campos.

## Contexto

`ui` es un nodo de presentación: no tiene `name` persistente ni valor en la API ni en la BD. En Payload se usa con `admin.components` (React) para renderizar widgets. FlexiCMS no porta componentes React; además del contenido estático sanitizado, permite un link externo declarativo y serializable basado en un campo del documento, renderizado por el componente Svelte existente.

## Requisitos

### R1 — Tipo

```ts
interface UIFieldType extends Omit<FieldBase, 'name'> {
	type: 'ui';
	name?: string;
	label?: string;
	admin?: AdminField & { link?: UIFieldLink };
}
```

- **R1.1** `name` es **opcional** y solo identifica el nodo en el árbol del Admin (permite claves estables en el `{#each}`); no se persiste ni aparece en la API.
- **R1.2** `admin` acepta opciones comunes de presentación (`description`, `style`, `className`) y `link` solo en `ui`.
- **R1.3** Permitido en cualquier posición de `fields`: raíz, dentro de `row`/`collapsible`/`tabs`, y también dentro de contenedores de datos (`group`, `array`, `blocks`).

### R2 — Opciones específicas

| Opción | Aplica a | Default | Descripción |
| --- | --- | --- | --- |
| `admin.description` | ui | — | Contenido del widget (texto/HTML sanitizado según R5). |
| `admin.className` | ui | — | Clases CSS del contenedor del widget. |
| `admin.style` | ui | — | Estilos en línea del contenedor (objeto → `k:v;`). |
| `label` | ui | — | Encabezado opcional. |
| `admin.link.valuePath` | ui | — | Path dot-notation del valor en el documento que se añade al href; solo lee own-properties. |
| `admin.link.hrefPrefix` | ui | — | Prefijo absoluto HTTPS sin credentials/query/hash y terminado en `/`; el valor se codifica como segmento. |
| `admin.link.label` | ui | valor del campo | Texto del enlace; el link no se muestra si el valor está vacío. |

- `admin.components.*` (widgets React de Payload) queda **fuera de scope** (common R9); `admin.link` no ejecuta código ni HTML dinámico.

### R3 — Validación default

1. Ninguna: el campo no participa en el documento.
2. `validateConfig` **rechaza** declarar opciones de dato en un `ui` (`required`, `unique`, `index`, `defaultValue`, `validate`), ya que no tienen efecto. Mensaje: `type 'ui' no soporta '<opción>'`.

### R4 — Comportamiento common aplicado

- No aplica `required`, `unique`, `index`, `defaultValue`, `validate`; declararlas es un error de config (R3.2).
- `condition` → muestra/oculta el widget.
- Se excluye de toda la capa de datos: `effectiveFields()` lo descarta, por lo que nunca entra en el draft, en la serialización del body, en la validación ni en la API. Aplica también a `GlobalView`.
- `toClientField` lo emite como nodo de presentación sin `value` (con `name: ''` para no romper el `{#each}` del renderizador).
- `admin.link` viaja en metadata serializable; `UIField.svelte` genera un enlace HTTPS con `target="_blank"`, `rel="noopener noreferrer"` y botón de copiar, separado del HTML sanitizado de `description`.
- No genera columna ni índice en la BD.
- No se incluye en las columnas del listado del Admin (`form-meta.ts` filtra `join`/`ui`).

### R5 — Saneado del HTML (defensa en profundidad)

`admin.description` se renderiza con `{@html}`, así que se sanea con una **allowlist** (`src/lib/admin/ui-html.ts`):

- Se conservan solo etiquetas presentacionales: `p`, `br`, `hr`, `strong`, `b`, `em`, `i`, `u`, `s`, `small`, `sub`, `sup`, `code`, `pre`, `kbd`, `blockquote`, `ul`, `ol`, `li`, `h3`–`h6`, `span`, `div`, `a`.
- Se descartan por completo (etiqueta y contenido) `script`, `style`, `noscript`, `svg`, `math`, `iframe`, `object`, `embed`, `template`.
- Atributos: ninguno global; en `a` solo `href`, `title`, `target` y `rel`. `target` solo admite `_blank` (y añade `rel="noopener noreferrer"`).
- `href` se restringe a los esquemas `http:`, `https:`, `mailto:`, `tel:`; sin esquema se admite como ruta relativa. Se rechazan `javascript:`, `data:`, URLs con caracteres de control y cierres huérfanos.
- El texto siempre sobrevive: ante una etiqueta no permitida se descarta la etiqueta, no el contenido.
- El resultado es **idempotente**: sanear dos veces da el mismo HTML.

## Ejemplos

```ts
{
	type: 'ui',
	label: 'Ayuda',
	admin: { description: '<em>Completa esta sección antes de publicar.</em>' },
}
```

```ts
// Enlace externo: el sanitizador añade rel="noopener noreferrer"
{
	type: 'ui',
	admin: {
		description: '<p>Ver la <a href="https://docs.astro.build" target="_blank">documentación</a></p>',
		className: 'doc-hint',
		style: { 'border-left': '3px solid #2563eb' },
	},
}
```

```ts
{
	type: 'ui',
	name: 'stripeDashboardLink',
	label: 'Stripe',
	admin: {
		link: {
			valuePath: 'stripeID',
			hrefPrefix: 'https://dashboard.stripe.com/test/products/',
			label: 'Ver en Stripe',
		},
	},
}
```

## Criterios de aceptación (Definition of Done)

- [x] `UIFieldType` en la unión; sin valor/persistencia.
- [x] `UserConfig`/`validateConfig` lo permiten en cualquier posición de `fields` y rechazan las opciones de dato (R3.2).
- [x] Render del widget (HTML sanitizado por allowlist, R5) en el Admin.
- [x] Link declarativo a dato del formulario, validación HTTPS, encoding y render Svelte.
- [ ] Verificación manual del link en el navegador.

## Desviaciones del contrato

- Payload define `ui` alrededor de `admin.components`. FlexiCMS lo limita a contenido estático sanitizado mientras no exista un sistema de widgets del Admin (fuera de scope R9).
