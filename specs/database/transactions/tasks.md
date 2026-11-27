# Tasks Transacciones — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-11-25
- **Estado:** 📐 Propuesta. Cobertura actual parcial; ninguna fase iniciada.

## Fase 1 — Contrato ID sobre callback (R3)

- [ ] Registro de transacciones activas (ID → handle interno) en los adapters.
- [ ] `beginTransaction`/`commitTransaction`/`rollbackTransaction` opcionales en `DatabaseAdapter`; `null` sin soporte.
- [ ] Reimplementar el callback `transaction()` sobre el mismo registro sin romper `migrate.ts` ni las ops actuales.
- [ ] Tests unitarios del registro y de `null` cuando están deshabilitadas.

## Fase 2 — `req.transactionID` (R2)

- [ ] Adjuntar el ID de la transacción activa a `req.transactionID` en las ops de cambio de datos.
- [ ] Reutilizar el handle activo en operaciones anidadas que reciben `req` (hooks incluidos); sin transacción nueva anidada.
- [ ] Documentar y testear el caveat de hooks async no awaited (no propagar el ID).
- [ ] Mantener `disableTransaction: true` por operación con test de aislamiento.

## Fase 3 — Mongo replica set (R1)

- [ ] `transactionOptions` en `MongoAdapterOptions` (objeto de sesión o `false`).
- [ ] Sesiones con `startSession`/`withTransaction` cuando el topology es replica set.
- [ ] Warning de inicialización y modo degradado documentado sin replica set.
- [ ] Tests condicionales `MONGO_URI` con replica set.

## Fase 4 — Verificación y cierre

- [ ] Suite de integración: Order + stock con rollback conjunto, anidadas vía hooks, acceso directo con ID sintético en script standalone.
- [ ] Verificar Postgres live (default) y Mongo condicional.
- [ ] Referencias cruzadas: `migrations/` R3 usa la nueva base; `adapter-interface/` documenta los métodos nuevos.
- [ ] Marcar el DoD de `spec.md` según evidencia y actualizar `plan.md`, `tasks.md` y `specs/README.md` en el mismo commit.
