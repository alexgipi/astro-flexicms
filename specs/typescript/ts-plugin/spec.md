# Spec TypeScript Plugin — FlexiCMS

- **Referencia:** `docs/typescript/ts-plugin.mdx` (Payload como inspiración); `specs/custom-components/root-components/spec.md` (convención de refs).
- **Ámbito:** Plugin del TypeScript Language Service (`@flexicms/typescript-plugin`) que valida en IDE los paths de custom components (`"path#Export"`), con autocomplete y go-to-definition. **No implementado hoy**; existe como propuesta diferida. Es ortogonal a `../generating-types/` (valida en IDE, no genera nada) y puede retomarse en cualquier momento sin rehacer trabajo.
- **Última actualización:** 2026-12-12
- **Estado:** 📐 Propuesta — diferida por decisión (2026-12-12). En Payload es **experimental**; en FlexiCMS exigiría un cambio de contrato (tipo branded, ver desviaciones) y el ecosistema de custom components aún tiene specs abiertas (`custom-providers`, `views`). Esta spec fija el diseño candidato por si se reabre.
- **Depende de:** `../../custom-components/root-components/` (convención de refs e import map), `packages/core/src/import-map/normalize.ts` (`NormalizedComponentRef`), `../generating-types/` (independiente: no hay dependencia técnica en ninguna dirección).

## Requisitos (diseño candidato)

### Detección

- **R1 — Tipo branded `FlexiComponent`:** el plugin detecta posiciones por el **tipo contextual** del string literal. Hoy los componentes son `string | string[]` planos en `packages/core/src/flexi/types.ts`, lo que daría falsos positivos en cualquier string del config (labels, slugs, `name`). Se requiere introducir `FlexiComponent` (branded/nominal sobre `string`) en el contrato de admin components y mantener la paridad con `normalizeRef` (aceptar `FlexiComponent[]` donde hoy hay `string[]`).
- **R2 — Detección estructural:** como el plugin de Payload, aceptar cualquier tipo que resuelva al shape `false | RawFlexiComponent | FlexiComponent` — cubre formas futuras (objeto `{ path, exportName }`) sin hardcodear posiciones del config.

### Validación (parity con Payload)

- **R3 — Path validation:** squiggle si el path no resuelve a un fichero real.
- **R4 — Export validation:** error si el named export no existe en el módulo, con sugerencias "Did you mean?".
- **R5 — Autocomplete:** sugerencias de ficheros/directorios al teclear el path y de export names tras `#`.
- **R6 — Go-to-definition:** Ctrl/Cmd+click salta al source del componente.

### Convenciones de path (subset de Payload)

- **R7 — Soportadas:** absolutas desde `baseDir` (leading `/`, p. ej. `/src/x.svelte`), relativas (`./…`) y paquetes npm (`@scope/pkg#Export`) — las tres convenciones que ya normaliza `normalizeRef`.
- **R8 — No soportadas (desviación):** aliases de tsconfig (`@/…`) — ningún proyecto FlexiCMS define `paths` hoy; no se implementan salvo que aparezcan en templates.

### Configuración

- **R9 — `baseDir`:** detección automática caminando hacia arriba hasta el `flexicms.config.ts` más cercano; override por tsconfig (`"baseDir"` en las options del plugin), relativo al `tsconfig.json`.
- **R10 — Instalación:** dev dependency `@flexicms/typescript-plugin` + entrada en `compilerOptions.plugins` del `tsconfig.json`; docs de VS Code/Cursor (workspace TS version). Solo afecta al IDE, nunca a `tsc`/build.

## Desviaciones frente a Payload (si se implementa)

1. **Tipo branded (R1/R2):** Payload ya tiene `PayloadComponent`; FlexiCMS debe **introducir** `FlexiComponent` — cambio de contrato en `types.ts` compatible en runtime (seguiría siendo un string) pero visible en todos los consumidores tipados.
2. **Sin aliases (R8):** una de las cuatro convenciones de Payload queda fuera.
3. **Svelte:** los componentes son mayormente Svelte con **default export** — la validación de exports (R4) y el autocomplete (R5) deben ser Svelte-aware (no asumir named exports como Payload en React).
4. **`#default`:** `normalizeRef` ya usa `"#default"` como convención interna; el plugin la respeta en autocomplete y validación.

## Definition of Done

- [ ] Decisión tomada y registrada: implementar (→ Fases 2–5) o mantener diferida (→ estado actual).
- [ ] Si se implementa: R1/R2 tipo branded en el contrato + paridad de `normalizeRef`/import map sin regresiones (`packages/core/src/import-map/discover.test.ts` en verde).
- [ ] Si se implementa: R3–R7 validación/autocomplete/go-to-definition con tests del plugin.
- [ ] R8 limitación documentada (sin aliases) y R9 `baseDir` con override.
- [ ] User doc de instalación (workspace TS version, `tsconfig.json`).
- [ ] Cross-refs y `specs/README.md` actualizados en el mismo commit.

## Fuera de alcance (hoy)

- Implementación de R1–R10 (diferida).
- Soporte de aliases de tsconfig (R8) salvo demanda real.
- Validación de providers/views de custom components aún no estabilizados.
