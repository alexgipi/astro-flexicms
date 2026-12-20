# Tasks Orderable — Collections y Join

Checklist de ejecución. Ver `plan.md` para brechas/enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-10-20
- **Estado:** ⚠️ Runtime, APIs y Admin implementados; faltan HTTP E2E de la mutation, conformance live PostgreSQL/MongoDB y QA visual/teclado.

## Fase 0 — Contrato

- [x] Definir alcance compartido de Collection y Join, referencias algorítmicas, `on` singular para Join y efecto inmediato respecto al Draft del padre (`spec.md`).
- [x] Registrar la spec transversal y su estado en `specs/README.md`.

## Fase 1 — Config y schema interno (O1–O2)

- [x] Añadir `Collection.orderable?: boolean`, `Collection.defaultSort` y `JoinFieldType.orderable?: boolean`; default `false`.
- [x] Validar `on` singular para Join orderable y rechazar configuraciones no soportadas con mensajes claros.
- [x] Generar `_order` para Collections y un campo de rank namespaced por Join en el target.
- [x] Asegurar columnas/índices binarios en PostgreSQL y Mongo; mantener claves ocultas en Admin normal.
- [x] Exportar helper estable para resolver el nombre de rank de un Join.

## Fase 2 — Fractional indexing y lifecycle (O3–O4)

- [x] Instalar `fractional-indexing` con `pnpm` y exportar wrappers con alphabet `0123456789abcdefghijklmnopqrstuvwxyz` para `digits`/`intDigits`.
- [x] Probar `generateKeyBetween`/`generateNKeysBetween`, inicio/final, valores intermedios, secuencias largas y claves inválidas.
- [x] Configurar comparación lexical binaria en JS/PostgreSQL/Mongo; los casos live quedan condicionados a variables de conexión.
- [x] Asignar clave final en create, limpiar/reasignar al duplicate y reasignar al cambiar el parent `on`.
- [x] Implementar backfill scoped, lazy e idempotente para documentos antiguos sin rank.
- [x] Resolver empates y anchors stale de forma determinista/conflictiva sin cruzar scopes.

## Fase 3 — Local API, REST y Access (O5–O6)

- [x] Aplicar `_order`/Join rank como sort default cuando no hay sort explícito ni sort configurado.
- [x] Permitir set de claves mediante Local API `create`/`update` y REST `POST`/`PATCH`; exportar helpers y nombres.
- [x] Implementar mutation Admin server-side: el cliente envía IDs/posición, no un rank arbitrario.
- [x] Validar `update` de Collection; para Join validar parent, acceso del field, target y pertenencia por `on`.
- [x] Probar lifecycle Versions del target y confirmar que no se genera un version store para el padre.
- [x] Mutation rank-only: ordenar drafts incompletos sin validación de campos, mantener status/contenido y sincronizar rank de snapshot con la fila principal; el listado paginado con `draft:true` sigue leyendo ese snapshot (`src/pages/api/admin/reorder.ts`, `src/lib/local-api/operations.ts`, `test/orderable/orderable.int.spec.ts`).

## Fase 4 — Collection Admin (O7)

- [x] Añadir header/indicador de orden y handles al listado Collection orderable.
- [x] Restringir drag al sort manual activo y al conjunto cargado; no cross-page.
- [x] Botón de sort manual (`icon--sort`) en cabecera, handles `disabled` con cursor `not-allowed` al ordenar por campo y restauración del orden manual al pulsarlo (verificado en navegador).
- [x] Implementar actualización optimista, rollback/feedback y alternativa accesible por teclado.

## Fase 5 — Join Admin (O7)

- [x] Añadir header de orden y handles a la tabla `JoinField` orderable.
- [x] Reordenar dentro del scope padre actual sin modificar otras relaciones ni la relación `on`.
- [x] Validar permisos en servidor y reportar errores sin dejar estado optimista obsoleto.

## Fase 6 — Conformance y cierre (O8–O9)

- [x] Añadir `test/orderable/orderable.int.spec.ts` para algoritmo, config/schema, lifecycle, scopes locales, backfill y Versions.
- [x] Añadir casos conformance PostgreSQL/Mongo condicionales a `DATABASE_URL`/`MONGO_URI`.
- [ ] Añadir/ejecutar HTTP E2E de la mutation Admin: Access, scope Join, anchor stale y rollback.
- [ ] Ejecutar la matriz live de adapters y verificar Admin visual/teclado, custom sort, limit, Drafts y rollback.
- [x] Correr `pnpm test:orderable`, `pnpm test:ssr`, `pnpm typecheck` y `pnpm build`.
- [x] Sincronizar DoD, estados y README; la fase de QA/conformance live queda pendiente.
