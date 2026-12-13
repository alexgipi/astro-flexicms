# Roadmap FlexiCMS

- **Última actualización:** 2026-12-02
- **Rol:** estado de memoria y priorización de trabajo entre sesiones. **No es una spec**: no define contratos ni Definition of Done. La fuente única del estado de las specs sigue siendo `specs/README.md`; este archivo solo fija el **orden de trabajo** y las **brechas sin spec propia**.

## 1. Diagnóstico

Núcleo sólido: Local API completa (CRUD, joins, uploads, duplicate, findDistinct, Versions/Drafts/Autosave), REST 35/36, auth 100 %, access control, hooks, 23/23 tipos de campo, queries (29/29 operadores), trash, email, plugins (Stripe/Messages) y Admin funcional.

La paridad plena con Payload pende de dos frentes: **brechas transversales sin spec propia** y **pendientes menores en specs ya existentes**.

## 2. Brechas transversales sin spec propia

| # | Brecha | Qué desbloquea | Evidencia |
| --- | --- | --- | --- |
| 1 | i18n de contenido y APIs | ✅ Completado: spec `configuration/localization/` creada y F1–F6 cerradas (2026-11-27; refinements 2026-11-28). Desbloquea REST R17/R18, Local API L12, `localized` en campos | `specs/configuration/localization/`, `specs/local-api/plan.md` G6; `specs/versions/plan.md` G8 |
| 2 | Jobs queue/worker | `schedulePublish` (V1.7/V4.11) | `specs/versions/plan.md` G7 |
| 3 | Document locks | ✅ Completado (2026-12-12): `overrideLock` (Local API L13), `lockDocuments`/`duration`, tabla `flexicms_locks` y ciclo del Admin | `specs/admin/locked-documents/`, `specs/local-api/plan.md` G7 |
| 4 | Generación de tipos TS | Local API L36, `typescriptSchema` (common R9); paridad con `payload generate:types` | `specs/local-api/plan.md` G9 |
| 5 | GraphQL | — | Diferido fuera de scope por decisión explícita en todas las specs |

## 3. Orden priorizado (acordado 2026-11-25)

0. **Higiene de suite** — ✅ aserción bloqueante resuelta (oleada-blocks-check ya pasaba; además se cerraron 4 tests rojos: admin-account, admin-dashboard-groups, richtext-field-check y trash — este último vía capability `versions` en MemoryDatabase). `pnpm test` en verde (66 + 10 skipped). ⏳ QA visual pendiente en navegador (i18n F5, `admin/field-sidebar`, `admin/form-drawer`) para convertir ⚠️ en ✅ antes de features nuevas.
1. **`admin/first-user-setup`** — spec ya escrita completa (R1–R5) y sin implementar. Bloqueador de adopción: sin primer usuario no hay instalación usable. Esfuerzo pequeño, impacto inmediato.
2. **i18n de contenido** — ✅ Completado (2026-11-27, F1–F6; refinements 2026-11-28). La spec transversal `configuration/localization/` se creó y cerró; desbloqueó REST R17/R18, Local API L12, `localized` en campos y `_status` localizado.
3. **Jobs queue/worker** — nueva spec transversal; desbloquea `schedulePublish` y abre la puerta a workflows tipo Payload.
4. **Siguientes** — generación de tipos TS, document locks, completar Postgres adapter (6/17 opciones), rich-text (validación, MongoDB, `editor.features`, `blocks`), `permissions` en auth (shape sin fijar).

## 4. Pendientes menores (no bloquean el orden anterior)

- `permissions` en auth — shape sin fijar (`specs/local-api/plan.md` G8).
- Postgres adapter: 8/17 opciones; brechas reales: `relationshipsSuffix`, `beforeSchemaInit`/`afterSchemaInit` (`localesSuffix` deferida por diseño JSONB inline; `blocksAsJSON` moot; `allowIDOnCreate` implementado).
- rich-text: validación/`required`, MongoDB, `editor.features`, render fuera del Admin, integración con `blocks`.
- Mongo live conformance en versions/orderable/geo-nested/sort.
- HTTP E2E específico de Versions (REST).
- `plugins/storage-s3` y `plugins/redirects` — propuestas sin implementar.
- `custom-providers` — propuesta sin implementar.

## 5. Reglas de upkeep

- Antes de planificar desde este archivo, verificar `specs/README.md`: si algo aquí contradice a las specs, **gana `specs/README.md`** y este archivo se corrige en el mismo commit.
- Al cerrar una fase: actualizar en el mismo commit la spec cerrada (DoD/Estado/checklists + tabla de `specs/README.md`) y este archivo (mover el ítem de prioridad a completado o reordenar).
- Toda afirmación de "implementado" cita evidencia: un test, una fase de `tasks.md` o una ruta de código.
- Este archivo no añade requisitos: cuando se afronte una brecha transversal, primero se crea su spec (`spec.md`/`plan.md`/`tasks.md` + fila en `specs/README.md`) siguiendo el formato de las existentes.
