# Tasks Configuración de navegación Admin — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-11-13
- **Estado:** Fases 1–4 completadas; implementado y verificado.

## Fase 1 — Tipos y validación (R1, R3)

- [x] Definir y exportar el tipo compartido de opciones de navegación Admin.
- [x] Añadir opciones `admin` a Collection y Global sin alterar sus propiedades existentes.
- [x] Validar `group`, traducciones y `hidden` con errores que identifiquen el recurso.
- [x] Añadir pruebas unitarias de configuración válida e inválida.

## Fase 2 — Modelo de navegación (R1)

- [x] Derivar en SSR los elementos de navegación de colecciones y globals con label, grupo y tipo.
- [x] Agrupar conjuntamente colecciones y globals por la etiqueta localizada resuelta.
- [x] Mantener secciones predeterminadas de Colecciones/Globals cuando no se configure `group`.
- [x] Implementar `group: false` como ocultación del enlace, sin bloquear la ruta.
- [x] Conservar las preferencias existentes y persistir el plegado de grupos sin romperlas.
- [x] Añadir pruebas para grupos compartidos, sin grupo, grupo localizado y `false`.

## Fase 3 — `hidden` y protección de rutas (R2)

- [x] Evaluar `hidden` booleano/funcional en servidor con el usuario actual o `null`.
- [x] Filtrar los recursos ocultos del sidebar.
- [x] Proteger las páginas de listado, create, edit, trash y global ante acceso directo.
- [x] Ante errores de callback, ocultar el recurso y registrar el error sin enviar la función al cliente.
- [x] Confirmar que REST, Local API y access control no cambian por `hidden`.
- [x] Añadir pruebas SSR/integración para visibilidad por usuario, rutas directas y errores.

## Fase 4 — Verificación y cierre

- [x] Verificar encabezados semánticos, enlaces nativos de teclado y compilación SSR/responsive del sidebar.
- [x] Ejecutar pruebas de Admin pertinentes, typecheck y build.
- [x] Marcar el DoD de `spec.md` según la evidencia y actualizar el estado en `plan.md`, `tasks.md` y `specs/README.md`.
