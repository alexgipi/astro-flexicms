/**
 * Ruta pública (misma origin) donde la integración sirve `monaco-editor/min/vs`.
 * Bajo `/api` para que los middlewares de los consumidores no la reescriban
 * como ruta de sitio; FlexiCMS sale antes de resolver sesión para este prefijo.
 * Mantener en sincronía con `pages/api/flexicms-assets/monaco/vs/[...path].ts`,
 * `injector/admin.ts` y `RESERVED_API_PREFIXES` del middleware.
 */
export const MONACO_VS_BASE = '/api/flexicms-assets/monaco/vs';
