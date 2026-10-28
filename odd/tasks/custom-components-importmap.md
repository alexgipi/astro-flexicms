# Feature: Custom components and Import Map for FlexiCMS

## Header
Spec: Sistema de componentes personalizados e Import Map. Reemplaza registro manual por import map generado. Corrige limitación a relationship.

## Specs
S1. El sistema debe permitir declarar componentes personalizados en `admin.components` mediante referencias a archivos/módulos, generar `importMap.js` automáticamente y resolverlos desde los renderers del admin.
S2. Unificar soporte de componentes personalizados para todos los tipos de campo compatibles; actualmente solo relationship.
S3. `Field` reemplaza por completo el renderer estándar; `beforeInput`/`afterInput` insertan componentes antes/después del input estándar.
S4. `importMap.js` ESM válido, imports estáticos, export `importMap`, determinista, versionable, solo escribir si cambia.
S5. Clave consistente entre mapa y `field.components` (normalización canónica).
S6. Generador: recibe config cargada + root; descubre solo referencias de slots admitidos; normaliza; dedup; alias únicos deterministas; valida; compara y escribe solo si cambió.
S7. No recorrer todo src; solo config real.
S8. Integración con Astro/Vite: dev server genera/verifica; watcher con debounce; build garantiza mapa actualizado sin dev server previo.
S9. FieldRenderer usa importMap, no registry manual; custom se aplica a todos los tipos; sin custom mantiene estándar; sin renderizado duplicado.
S10. beforeInput/afterInput diseñados para ampliación sin rehacer import map.
S11. Compatibilidad Svelte 5 runes; tipos del mapa para TS.
S12. Migración sin dos sistemas permanentes; transición temporal justificada.
S13. Casos de prueba listados en spec.

## Tasks
T1. Ampliar tipos admin.components (Field/beforeInput/afterInput) en types.ts y client-field.ts. S3,S5
T2. Crear generador puro (generate/normalize/discover) + tests. S4,S6,S7
T3. Crear importMap.js inicial y tipo ImportMap. S4,S5
T4. Migrar FieldRenderer a importMap y aplicar custom a todos los tipos; eliminar caso especial variants. S2,S9,S11
T5. Migrar variants.ts a path canónico. S1
T6. Integración Astro/Vite: dev watcher + build hook. S8
T7. Eliminar fieldComponentRegistry.ts y fallback. S12
T8. Pruebas de render y build. S13

## Log
L1. Usuario: spec detallado de custom components + import map; no implementar hasta plan; plan aprobado "MEtele a tope".
