# Spec Distribución — Paquete de actualización `@flexicms/upgrade`

- **Referencia:** modelo de `@astrojs/upgrade` (paquete dedicado ejecutado con `dlx`), convenciones de la spec hermana `specs/distribution/npm-packages/` y experiencia real de las releases `0.1.0-beta.3` → `beta.5` (stack coordinado Astro/adaptadores/Tiptap/`engines.node`).
- **Ámbito:** paquete dedicado `@flexicms/upgrade` que actualiza proyectos FlexiCMS existentes (creados con `create-flexicms-app`, con cualquier template o a mano) al stack coordinado de una versión dada, modificando de forma selectiva el `package.json` del proyecto. Incluye su integración en la matriz de publicación lockstep (16 → 17 paquetes). No cambia el comportamiento funcional del CMS.
- **Última actualización:** 2026-12-30
- **Estado:** 🚧 En implementación — F1–F5 completadas y verificadas (paquete `@flexicms/upgrade` con manifiesto seed beta.3–beta.5, transformación/testes Q1–Q2 en verde, upgrade real beta.3→beta.5 desde `dist` y vía `pnpm dlx` del tarball verificado con `pnpm dev` + health, y gates del monorepo con 17 paquetes); F6 (release `0.1.0-beta.6` + entrada del manifiesto) pendiente.

## Requisitos

### 1. Paquete e invocación (P)

- **P1 — Paquete dedicado:** existe `packages/upgrade` publicable como `@flexicms/upgrade` con `bin["flexicms-upgrade"]`, entrada compilada en `dist`, `files` acotado, metadatos completos (P3 de `npm-packages`), `engines.node` y `publishConfig.access: "public"`. No se añade como dependencia de los templates ni de las apps: se ejecuta con `pnpm dlx @flexicms/upgrade@beta` (o `@latest` en estable).
- **P2 — Independiente del CLI del proyecto:** el upgrade nunca requiere que la app tenga una versión reciente de `@flexicms/cli`; la versión ejecutada con `dlx` es siempre la del canal elegido, desacoplada del CLI instalado (que puede ser antiguo o no existir en apps manuales).
- **P3 — Export programático testeable:** la lógica vive en una API programática (`runUpgradeCLI(argv, options)` o equivalente) con IO y runner de instalación inyectables; el bin es un entry fino que solo pasa `argv` y propaga el código de salida (patrón de `@flexicms/cli`).

### 2. Manifiesto de compatibilidad (M)

- **M1 — Embebido y append-only:** el paquete incluye un manifiesto de compatibilidad versión → stack coordinado (`node`, `astro`, `@astrojs/node`, `@astrojs/svelte`, `tiptap`), mantenido append-only en el repo (p. ej. `src/compatibility.json`). No se descarga de GitHub ni se infiere de ningún template: el proyecto puede venir de cualquier template o ser manual y no queda rastro fiable del template usado.
- **M2 — Cobertura histórica:** cada release publicada añade su entrada; el manifiesto permite `--version` a versiones anteriores (seed inicial: `0.1.0-beta.3`–`beta.5` según los tags `v0.1.0-beta.*` del repo).
- **M3 — Notas por versión:** cada entrada puede declarar `notes`/`manualSteps` (cambios de config/código que no cubre el bump de versiones); el comando las muestra al terminar.
- **M4 — Target válido:** si el target no tiene entrada en el manifiesto, el comando falla con la lista de versiones soportadas sin tocar nada.

### 3. Detección y resolución (D)

- **D1 — Detección sin template:** un proyecto es FlexiCMS si su `package.json` declara cualquier dependencia `@flexicms/*` en cualquier grupo (o existe `flexicms.config.ts`). No se asume ni se consulta el template de origen. Si no se detecta, error claro y salida distinta de cero.
- **D2 — Target por defecto según canal:** si la versión actual es prerelease, el target por defecto es el dist-tag `beta`; si es estable, `latest` (consulta dist-tags de `@flexicms/core` en el registry). Flags: `--tag`, `--version`, `--dry-run`, `--yes`.
- **D3 — Versión actual:** la versión actual se lee de las dependencias `@flexicms/*` del proyecto; si hay varias versiones distintas, se avisa y se usa la mayor (con el bump quedarán alineadas).

### 4. Transformación de `package.json` (T)

- **T1 — Base es el paquete del proyecto:** el `package.json` resultante se calcula siempre sobre el actual del proyecto; nunca se reemplaza por el de un template. Se preservan `name`, `version`, `private`, `packageManager`, `allowScripts`, campos desconocidos y el orden de las claves.
- **T2 — Solo claves gestionadas:** se actualizan exclusivamente: (a) toda dependencia `@flexicms/*` presente en cualquier grupo, a la versión target; (b) toda dependencia `@tiptap/*` presente, a la versión `tiptap` del manifiesto (incluidas extensiones añadidas por el usuario); (c) `astro`, `@astrojs/node` y `@astrojs/svelte` si existen, a las versiones del manifiesto; (d) `engines.node` al del manifiesto.
- **T3 — Conservación total del resto:** dependencias ajenas, grupos no gestionados, scripts propios y cualquier campo no gestionado se conservan exactamente. Otros `@astrojs/*` extra del usuario no se tocan y se advierte de revisar compatibilidad con el nuevo Astro.
- **T4 — Scripts:** solo se añade el script `flexicms` si `@flexicms/cli` está presente y el script falta; nunca se sobrescribe un script existente.
- **T5 — Idempotencia:** ejecutar el upgrade dos veces sobre el mismo proyecto produce el mismo `package.json` (segunda corrida sin cambios).

### 5. Seguridad y UX (S)

- **S1 — Preflight de Node:** antes de escribir o instalar, se compara `process.versions.node` con el nuevo `engines.node`; si no cumple, se aborta sin modificar nada, con mensaje explícito (versión actual y requerida).
- **S2 — Diff y confirmación:** el comando muestra el diff del `package.json` propuesto y pide confirmación; `--yes` la salta y `--dry-run` solo muestra el diff sin escribir ni instalar.
- **S3 — Gestor de paquetes:** se detecta por lockfile/`packageManager`/user agent y solo se ejecuta un comando de una allowlist (`pnpm install`, `npm install --legacy-peer-deps`, `yarn`, `bun install`); nunca comandos arbitrarios ni flags del usuario pasados al gestor.
- **S4 — Escritura atómica y formato:** el `package.json` se escribe solo tras el preflight y la confirmación, conservando el formato del fichero (indentación detectada y newline final).
- **S5 — Sin migración de fuentes:** nunca se crean, editan ni borran ficheros de `src/`, `astro.config.*`, `flexicms.config.*` o `public/`. Las migraciones de BD siguen siendo responsabilidad de `flexicms migrate` (se recuerdan en el resumen).

### 6. Integración en la distribución (I)

- **I1 — Matriz 16 → 17:** `upgrade` entra en `PUBLISHABLE_PACKAGES` (y listas equivalentes de build/audit/smoke), `EXPECTED_COUNT` pasa a 17, el grupo `fixed` de Changesets lo incluye y `RELEASING.md`/`specs/distribution/npm-packages/` reflejan la nueva matriz.
- **I2 — Lockstep y canal:** `@flexicms/upgrade` comparte versión exacta y dist-tag con el resto de paquetes; la release que lo introduce es `0.1.0-beta.6`.
- **I3 — Mantenimiento del manifiesto:** la entrada de compatibilidad de cada nueva versión se genera automáticamente durante el versionado (script encadenado a `version-packages` que deriva el stack del root `package.json` y appendea la entrada si falta, de forma idempotente) y queda en el mismo commit de versionado; el gate de `validate:packages` sigue fallando sin entrada nueva como red de seguridad.

### 7. Verificación (Q)

- **Q1 — Unit de la transformación:** tests de la función pura `appPackageJson + manifest → nuevoPackageJson` cubriendo: conservación de deps/scripts extra del usuario, actualización solo de claves gestionadas, Tiptap de usuario alineado, `engines.node`, script `flexicms` añadido solo si falta el CLI, idempotencia y formato preservado.
- **Q2 — CLI:** tests con fixtures y runner/IO inyectables para `--dry-run`, `--yes`, error sin proyecto FlexiCMS, app manual sin script `flexicms`, target inexistente y preflight de Node fallido.
- **Q3 — Real pre-release:** app generada con `create-flexicms-app@0.1.0-beta.3` (y otra con dependencias/scripts extra del usuario) actualizada desde `dist` con `--yes`; verificación del `package.json` resultante y de que `pnpm install` + `pnpm dev` + `/api/flexicms/health` funcionan.
- **Q4 — Gates y release:** gates completos del monorepo en verde con 17 paquetes (`typecheck`, `build:packages`, `validate:packages`, `smoke:packages`, `test:packages`, `smoke:app`), release `0.1.0-beta.6` publicada y prueba real `pnpm dlx @flexicms/upgrade@beta` sobre una app beta.3 → beta.6.

## Criterios de aceptación (Definition of Done)

- [x] P1–P3: `@flexicms/upgrade` publicable con bin, invocable con `dlx`, export programático testeable y sin dependencia en las apps. Evidencia: `packages/upgrade/{package.json,src/index.ts,src/cli.ts}`, `pnpm --filter @flexicms/upgrade test` (55/55), tarball validado por `pnpm validate:packages` y flujo `pnpm dlx <tarball> --yes` real (Q3).
- [x] M1–M4: manifiesto de compatibilidad embebido, append-only, con seed inicial `beta.3`–`beta.5` (la entrada `beta.6` se genera en el mismo commit de versionado de F6 por `scripts/sync-compatibility-manifest.mjs`, exigido por el gate I3), notas opcionales y rechazo de targets sin entrada. Evidencia: `packages/upgrade/src/compatibility.json`, `packages/upgrade/src/manifest.ts` + `tests/manifest.test.ts`, `scripts/sync-compatibility-manifest.mjs` + `tests/sync-manifest.test.ts`.
- [x] D1–D3: detección por dependencias `@flexicms/*` (sin asumir template), target por canal según prerelease/estable y flags documentados. Evidencia: `packages/upgrade/src/{detect,registry}.ts`, `tests/cli.test.ts`, verificación real (registry `beta` → `0.1.0-beta.5`).
- [x] T1–T5: transformación selectiva, conservadora e idempotente del `package.json` del proyecto. Evidencia: `packages/upgrade/src/transform.ts` + `tests/transform.test.ts`; idempotencia verificada en app real (segunda corrida: "nada que hacer").
- [x] S1–S5: preflight de Node, diff+confirmación, allowlist de gestores, escritura atómica y ninguna modificación de fuentes. Evidencia: `packages/upgrade/src/{index,package-manager,format}.ts`, `tests/{cli,package-manager}.test.ts`, app real actualizada con formato preservado (2 espacios + newline).
- [x] I1 e I3: matriz de publicación en 17 con lockstep, Changesets/gates/smoke/RELEASING/specs actualizados y procedimiento de release que mantiene el manifiesto (entrada sincronizada automáticamente en `version-packages` por `scripts/sync-compatibility-manifest.mjs`, idempotente y append-only). Evidencia: `scripts/{lib/packages,build-packages,audit-imports,smoke-packages,smoke-app,publish-beta,validate-packages,sync-publish-config,sync-compatibility-manifest}.mjs` (17; gate I3 verificado fallando sin entrada), `packages/upgrade/tests/sync-manifest.test.ts`, `package.json` (`version-packages`), `.changeset/config.json`, `RELEASING.md`, `specs/distribution/npm-packages/` a 17. **I2 pendiente (F6):** la release que introduce el paquete (`0.1.0-beta.6`, changeset ya encolado) con su entrada en el manifiesto.
- [ ] Q1–Q4: tests unit+CLI en verde (55/55: transformación pura, manifiesto, versiones, gestor y CLI con fixtures), upgrade real beta.3→beta.5 verificado (incluida app con deps/scripts extra del usuario; `pnpm install` + `pnpm dev` + `/api/flexicms/health` 200) y gates completos del monorepo con 17 paquetes en verde (`typecheck`, `build:packages`, `validate:packages`, `smoke:packages`, `test:packages`, `smoke:app`, typecheck/build de `templates/basic`). **Pendiente (F6):** publicación `0.1.0-beta.6` (Q4) y prueba real `pnpm dlx @flexicms/upgrade@beta` beta.3 → beta.6 desde el registry.

## Fuera de alcance

- Codemods o fusión automática de cambios de `src/`/config del template (el manifiesto solo informa con `notes`/`manualSteps`).
- Ejecutar migraciones de BD (`flexicms migrate` sigue siendo manual; se recuerda en el resumen).
- Downgrade del stack: `--version` permite elegir entradas existentes del manifiesto, pero no se garantiza ni se prueba la bajada.
- Soporte de registries privados/mirror o autenticación npm custom; detección del template de origen; migración entre gestores de paquetes.
- Publicación estable `latest` y política de soporte de versiones (canal `beta` durante esta spec).
