# Tasks Distribución npm — Paquetes FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-30
- **Estado:** ✅ Completada — F0–F7 (2026-12-30): publicación beta real `0.1.0-beta.0` → `beta.5` verificada (dist-tag `beta`, 16 paquetes lockstep, smoke contra npm real en verde)

## Fase F0 — Higiene, alcance y versionado base (P1–P5, V1–V3, G1, G7–G11)

- [x] Dejar documentada la allowlist de los 16 paquetes publicables de `packages/*` y marcar `templates/basic`, `templates/blank` y `test` como `private: true`; root con nombre válido y `private: true` (P2, V3).
- [x] Alinear las versiones de los 16 paquetes a `0.1.0-beta.0` (primera versión, línea lockstep D2), bajando `create-flexicms-app` de `4.0.0-beta.6` y subiendo el resto de `0.0.1`; dejar constancia de la versión beta a publicar (V1, V2).
- [x] Añadir `packageManager` al root (`pnpm@11.x`) y `LICENSE` MIT en la raíz; añadir `LICENSE` + `README.md` a los paquetes publicables que no lo tengan y completar `license`, `author`, `repository` (URL canónica y `directory`), `homepage`, `bugs`, `keywords`, `engines.node` (P3, P4, G10).
- [x] Configurar `publishConfig.access: "public"` en los 15 paquetes con scope (P5, V3).
- [ ] *(bloqueado: `npm whoami` 401 en este entorno; pendiente F7)* Verificar propiedad del scope `@flexicms` en npm y credenciales de publicación (token/2FA/automatización); documentar el prerrequisito D7 y bloquear F7 si no está (P5, V3, G11).
- [x] Inicializar Changesets con grupo `fixed` de los 16 paquetes y scripts base de versionado; verificar que `private: true` en templates/test los excluye (V1, V5, G8).
- [x] Actualizar referencias cruzadas de `specs/email/` y `specs/upload/storage-adapters/` hacia esta spec cuando se cierre la primera fase de release (o al final en F7).

Evidencia F0 (2026-12-29): manifiestos/versiones/licencias/README/Changesets verificados por `pnpm validate:packages`; scope npm pendiente F7.

## Fase F1 — Pipeline de build de paquetes TS (B1–B4, I1–I3, G1, G3, G9, G13)

- [x] Elegir y documentar en `plan.md` la herramienta de build (D5: `tsdown` u opción SWC/tsc equivalente) y crear el comando raíz `build:packages` (B1).
- [x] Implementar build ESM + `.d.ts` en `dist` para los paquetes TS: `core`, `db`, `ai`, `plugin-ai`, `plugin-stripe`, `storage-s3`, `email-nodemailer`, `email-resend`, `cli` (B1, G1).
- [x] Generar el mapa `publishConfig` (`main`, `types`, `exports`) desde los `exports` fuente para cubrir todos los subpaths, incluidos los 139 de `@flexicms/core`, y decidir destino de `./scripts/generate-import-map` (I2, D4, G9).
- [x] Resolver los imports relativos sin extensión (bundle o reescritura a `.js`) de modo que el JS emitido importe en Node ESM sin transpilación (I1, G3).
- [x] Mantener los `exports` fuente en workspace para dev/tests y verificar el manifiesto del tarball empaquetado (`pnpm pack`) apunta solo a `dist` (B4, I2, D4, G13).
- [x] Definir `files` acotado en cada paquete y comprobar que no se cuelan tests, `src` TS, `.env`, `uploads`, `*.tsbuildinfo` ni `node_modules` (B2, B3).
- [x] Gestionar el ciclo `core` ↔ `db` en el build y validar tarballs de ambos con instalación limpia (B1, D2, G13).
- [x] Verificar imports Node de todos los subpaths de `core` y `db` desde un directorio temporal con los tarballs y `tsc` en `NodeNext`/`Bundler` (I1–I3, Q3).


Evidencia F1 (2026-12-29): `pnpm build:packages`, `pnpm validate:packages` (tarballs de core/db), `publishConfig` generado por `scripts/sync-publish-config.mjs`.
## Fase F2 — Svelte, Astro y assets (B1–B3, I2, I5, T5, G2)

- [x] Implementar build de `@flexicms/ai-ui`, `@flexicms/json-tree-viewer`, `@flexicms/richtext` y la entrada Svelte de `@flexicms/live-preview`: JS/`.d.ts` y envío de `.svelte`/CSS necesarios con condición `svelte` (I2, I5).
- [x] Implementar build de `@flexicms/astro`: entradas Node compiladas (`index`, `middleware`, `runtime-config`, `client`, `i18n`, `localization`, `jobs/auto-run`, etc.) y copia/emisión del árbol que Vite/Astro compila (`.astro`, `.svelte`, `.css`, helpers) en `dist` (B1, I5, G2).
- [x] Ajustar `injectAdminRoutes`/`injectApiRoutes`, middleware, `runtime-config`, estilos y `exports` de `@flexicms/astro` para que todas las rutas resuelvan desde el paquete instalado en dev y build; decidir `./pages/*` y `./pages/api/flexicms-jobs/run` (map a `dist` o retirada documentada) (I2, I5, G2).
- [x] Actualizar `ssr.noExternal` de la integración y retirar el workaround `noExternal: ['@flexicms/translations']` del template si ya no es necesario (I5, T5, G2).
- [x] Verificar resolución de assets de Monaco y CSS/Admin con `@flexicms/astro` instalado en pnpm estricto (I5, T5, Q4).
- [x] Probar `@flexicms/astro` en `templates/basic` dentro del workspace y en una app temporal instalada desde tarballs: dev, build de producción, hidratación y rutas `/admin`, `/api` (I5, T5, Q3, Q4).


Evidencia F2 (2026-12-29): `pnpm build:packages` + Q3/Q4 con `@flexicms/astro` instalado desde tarball (dev, build de producción, Admin CSS/assets).
## Fase F3 — Dependencias, peers y manifiestos (D1–D4, I3–I4, G4, G9)

- [x] Corregir `dependencies`/`peerDependencies`/`optionalDependencies` de `@flexicms/core`: declarar `bcryptjs`, `jose`, `qs`, `sortablejs`, `fractional-indexing`, `diff-match-patch-es`; `sharp` como opcional con fallback runtime (D1, G4).
- [x] Corregir `@flexicms/astro`: `astro` solo como peer; `svelte` peer `^5`; declarar `svelte-sonner`, `@tiptap/core`, `@tiptap/extension-heading`, `@tiptap/pm`, `@tiptap/extension-placeholder`, `@flexicms/richtext` (D1, G4).
- [x] Corregir `@flexicms/richtext`: mover extensiones Tiptap runtime (`bubble-menu`, `drag-handle`, `starter-kit`, y `placeholder` si aplica) de `devDependencies` a declaraciones runtime; mantener `@tiptap/core`/`@tiptap/pm` como peers (D1, G4).
- [x] Declarar deps internas/tipos faltantes: `@flexicms/core` en `storage-s3`; `@flexicms/db` en `ai`; revisar cualquier otro import bare en runtime o `.d.ts` (D2, I4, G4).
- [x] Añadir auditoría automática de imports bare no declarados (fuentes/emitidos/`.d.ts`) y comando raíz; dejarla en verde (Q2).
- [x] Revisar `sideEffects`, `engines`, `type`, `files` y condiciones `svelte`/`types`/`import`/`default` en todos los manifiestos (D4, I2, P3).


Evidencia F3 (2026-12-29): `pnpm audit:imports` OK; `pnpm validate:packages` (publint/attw) OK.
## Fase F4 — CLI, DB, template y `create-flexicms-app` (T1–T5, B5, G5–G7)

- [x] Añadir `bin["flexicms"]` y build a `@flexicms/cli`; mantener exports programáticos y tests del CLI (T1).
- [x] Implementar resolución de `flexicms.config.ts` (y sus imports TS) en el CLI publicado mediante loader incluido/declarado o mecanismo documentado; actualizar `templates/basic/package.json` para usar el bin publicado (T1, T3).
- [x] Encapsular los scripts `migrate:*` de `@flexicms/db` para que funcionen con el paquete instalado (sin `pnpm --dir ../..` ni rutas `packages/db/scripts/...`), declarando sus herramientas runtime; conservar scripts raíz (T2, G6).
- [x] Limpiar `templates/basic/package.json` y configuración: sin scripts/imports al monorepo, scripts `flexicms`/`db:migrate-*` operativos desde app instalada, deps `@flexicms/*` coherentes (T2, T3, G5).
- [x] Actualizar `create-flexicms-app`: build del template empaquetado, URL de repo canónica y tests de reescritura de `workspace:*` a la versión exacta resuelta para todos los `@flexicms/*` (T4, B5, D6).
- [x] Reconstruir `create-flexicms-app` y comprobar que `dist/templates/basic` contiene el template actualizado y excluye `.env` locales, `dist`, `node_modules`, `uploads` y ficheros generados (B3, B5, T4).


Evidencia F4 (2026-12-29): `pnpm --filter @flexicms/cli test`, `pnpm --filter @flexicms/db test`, `pnpm --filter create-flexicms-app test`, `pnpm smoke:app` (generate:types, migrate:status, db:migrate-timestamps).
## Fase F5 — Release tooling y CI (V1–V6, Q6, G8)

- [x] Añadir scripts raíz `build:packages`, `validate:packages` y `publish:beta` con allowlist explícita de los 16; usar `pnpm publish -C packages/<dir> --no-git-checks --tag beta` y verificar que nunca se invoque `pnpm -r publish` (V3–V5, P2).
- [x] Implementar wrapper de publicación con gates previos (build, typecheck, tests relevantes, Q1–Q3), detección de versiones ya publicadas/idempotencia y comprobación de dist-tags/versiones tras publicar (V4, V5).
- [x] Configurar Changesets (`fixed` de los 16, changelog/acceso, pre-release beta) y documentar el flujo de bump/versionado (V1, V2, V5).
- [x] Añadir workflow de CI que ejecute instalación congelada, build de paquetes, auditorías Q1–Q3 y regresión Q5; documentar publicación con `NPM_TOKEN` (V5, Q6).
- [x] Documentar el procedimiento de release (canal `beta`, gates, orden, verificación y criterio para no tocar `latest`) (V5, V6).


Evidencia F5 (2026-12-29): `scripts/publish-beta.mjs` + `RELEASING.md`, `pnpm publish:beta -- --dry-run --skip-gates`, workflows en `.github/workflows/`.
## Fase F6 — Validación de consumidor y regresión (Q1–Q5, G12)

- [x] Implementar `validate:packages`: pack de los 16, checks de manifiesto empaquetado (sin `workspace:`, sin `src/*.ts` para Node, `exports`/`main`/`types`/`bin` existentes), `publint` y `@arethetypeswrong/cli` sin errores (Q1).
- [x] Implementar smoke Node/TS con tarballs instalados: importar subpaths de servidor y compilar consumidor con `moduleResolution` `NodeNext` y `Bundler` (Q3).
- [x] Implementar smoke de app consumidora con pnpm estricto (registry local o tarballs): `create-flexicms-app` → install → `pnpm build` → dev → `/admin/login`/primera configuración + `/api/flexicms/health` → `pnpm flexicms generate:types` → comando de migración/estado; comprobar CSS/Admin y ausencia de referencias al monorepo (Q4, T5).
- [x] Ejecutar regresión del monorepo: `pnpm typecheck`, suites de paquetes y central, `pnpm --dir templates/basic typecheck`, `pnpm --dir templates/basic build`; confirmar que dev/tests resuelven fuentes sin build previo (Q5, B4, G13).
- [x] Integrar Q1–Q3 y Q5 en CI y dejar evidencia de los comandos en `tasks.md`/`plan.md` (Q6).


Evidencia F6 (2026-12-29): `pnpm validate:packages` (16/16), `pnpm smoke:packages` (159 Node / 172 TS), `pnpm smoke:app`, `pnpm test:packages`, `pnpm typecheck`, `pnpm --dir templates/basic typecheck`, `pnpm --dir templates/basic build`.
## Fase F7 — Primera publicación beta y cierre (V2–V6, Q4–Q6, DoD)

- [x] Ejecutar publicación conjunta de los 16 paquetes con dist-tag `beta` usando el wrapper y credenciales npm verificadas: `0.1.0-beta.0` (primera, 2026-12-29), `beta.1` (PR #36), `beta.2` (PR #37), `beta.3` (d2306a0), `beta.4` (80ddde3) y `beta.5` (3850274) vía workflow Release (V2–V4).
- [x] Verificar en npm que los 16 existen con la misma versión y `beta` apunta a ella (`beta -> 0.1.0-beta.5` comprobado con `npm view`); `latest` quedó fijado por npm en `0.1.0-beta.0` en la primera publicación (comportamiento documentado en V2) y no se ha promocionado (V1, V2, V4).
- [x] Ejecutar el smoke Q4 contra npm real: `npx --yes create-flexicms-app@beta` → app limpia (verificado en beta.3 y beta.5) → `pnpm install` → `pnpm dev` → `/api/flexicms/health` 200 + `/admin/login` 200, sin workarounds de monorepo; el smoke Q4 sobre tarballs corre además en el workflow Release antes de cada publicación (T4, Q4).
- [x] Cerrar DoD de `spec.md`, actualizar `plan.md`, `tasks.md` y `specs/README.md` en el mismo commit; `specs/email/spec.md` y `specs/upload/storage-adapters/spec.md` ya enlazan a esta spec vía su línea **Distribución** (V6, DoD).
- [x] No promover `latest`; pendientes post-beta registrados (estabilidad de la línea `0.1.x`, changelog orientado a usuarios, promoción explícita del canal) (V2, Fuera de alcance).

Evidencia F7 (2026-12-29/30): workflow Release publica tras gates con wrapper idempotente (beta.3: 15 paquetes saltados por CI, `create-flexicms-app` publicado; dist-tags verificados con reintentos por propagación); scope `@flexicms` bajo `alexgipi` con `NPM_TOKEN` en CI; `npx create-flexicms-app@beta` (beta.3 y beta.5) → install/dev/health/admin contra registry real; CI y Release en verde en cada push a `master` (beta.4/beta.5). Detalle completo en `spec.md` § Evidencia F7.
