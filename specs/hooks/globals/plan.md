# Plan Global Hooks — FlexiCMS

- **Estado:** no implementado.
- **Referencia:** `../../../docs/hooks/globals.md`
- **Depende de:** `../overview/`, `../context/`, `../../access-control/`

## Estado actual

- Los globals tienen GET y POST en `src/pages/api/globals/[global].ts`.
- Access control para globals ya está implementado.
- No existe ejecución de hooks ni capa común de operaciones.

## Enfoque

1. Añadir `GlobalHooks` al contrato de `Global`.
2. Integrar lifecycle de lectura y actualización singleton.
3. Reutilizar ejecutor y contexto de collection hooks.
4. Aplicar transformaciones antes de persistir y después de leer.

## Riesgos

- Un global no tiene CRUD completo: solo read/update en la API actual.
- `afterRead` debe respetar access y fields protegidos.
- La actualización debe conservar comportamiento upsert existente.

## Orden sugerido

1. Tipos.
2. Hooks de GET.
3. Hooks de POST.
4. Errores, access y regresión de upsert.
