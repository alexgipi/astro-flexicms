# Migraciones — workflows por entorno (R5, R6)

Guía operativa de la spec `specs/database/migrations/` (R5–R6, F4). El
contrato vive en `spec.md`; esto es la documentación de workflows que R6
exige: CI, entornos divergentes y el flujo push vs migraciones.

## Dev: push vs migraciones (R5.1–R5.2)

- **Push (default en dev):** `ensureSchema()` auto-sincroniza el esquema local
  al guardar la config (el dev server lo dispara; opt-out con
  `FLEXICMS_DB_PUSH=0`). La DB de dev se trata como **sandbox**. Cambios
  destructivos (drops, conversiones de tipo) piden confirmación `y/N` o
  `FLEXICMS_ACCEPT_DATA_LOSS=1` — nunca en silencio (R4).
- **Migraciones:** `flexicms migrate:create` + `flexicms migrate`. Con
  `push: false` en el adapter, el esquema se gestiona **solo** por migraciones
  (los errores de drift frecuentes de este modo son los mismos que documenta
  Payload).
- **Anti-mix (R5.2):** los dos métodos no son intercambiables. FlexiCMS
  registra cada push con cambios estructurales (marker en `_flexicms_meta`) y
  avisa en ambos sentidos: el push sobre una DB con migraciones aplicadas, y
  `migrate` sobre una DB con push previo.

## Transacciones por migración (R3)

- Con un adapter transaccional (Postgres), cada `up`/`down` corre en una
  transacción: commit al success, rollback al fallo (nada queda a medias).
- **Modo degradado:** sin capacidad de transacción — Postgres con
  `transactionOptions: false`, o MongoDB sin replica set — el runner avisa al
  iniciar que no hay rollback automático y que los cambios previos a un fallo
  pueden persistir. El aviso sale por `console.warn` (CLI: canal `io`).

## CI/CD: `flexicms migrate && build` (R5.3)

El deploy corre las migraciones **antes** del build; si `migrate` falla, el
deploy se rechaza:

```yaml
# ejemplo (GitHub Actions)
- run: pnpm flexicms migrate
  env:
    DATABASE_URL: ${{ secrets.DATABASE_URL }}
- run: pnpm build
```

En CI, `migrate:create` con `--skip-empty` evita archivos en blanco cuando el
diff no detecta cambios, y `--accept-data-loss` reemplaza el prompt de los
destructivos declarados (úsalo solo tras revisar el diff).

## Producción (R5.4): `prodMigrations`

```ts
// flexicms.config.ts
import { postgresAdapter } from '@flexicms/db/postgres'

export default defineConfig({
  db: postgresAdapter({ pool: {...}, prodMigrations: true }),
  // ...
})
```

- Ejecuta las migraciones pendientes al **completar la inicialización**
  (primera operación de datos), **solo** con `NODE_ENV=production`.
- Destructivos declarados: sin TTY, `FLEXICMS_ACCEPT_DATA_LOSS=1` los acepta;
  sin el env, la inicialización **falla alto** (parity con R5.3: el arranque
  se rechaza en lugar de aplicar en silencio).
- **Cold starts serverless:** cada arranque paga la verificación de
  pendientes (y su ejecución si las hay). En serverless prefiere
  `migrate && build` (R5.3) y deja `prodMigrations` para servidores
  long-running.

## Entornos con config divergente (R6.1)

Una config con lógica por entorno puede generar migraciones divergentes.
Mecanismos de mitigación (los de la doc de Payload):

1. **Editar la migración generada** antes de aplicarla — `migrate:create`
   escribe una snapshot del esquema al generar, no un contrato inmutable.
2. **Variables de entorno temporales** al generar: fuerza el entorno deseado
   durante `migrate:create` y reviértelas después.
3. **Ficheros por entorno**: genera migraciones con la config de cada
   entorno por separado y reconcília a mano las diferencias.

## Gotchas conocidos

- El diff de `migrate:create` cubre **lo que declara la config** (colecciones,
  globals, stores de versions). Colecciones retiradas de la config no se
  detectan (el contrato del adapter no expone enumeración de tablas): escribe
   a mano el `dropTable` correspondiente.
- En MongoDB el diff de columnas no existe (documentos flexibles): el archivo
  generado incluye la plantilla de transformación de documentos.
- El tracking vive en `_flexicms_migrations`; `migrate:fresh` dropea las
  entidades de la config sobre bases desechables, no sobre la DB de dev.
