import type { AstroIntegration } from 'astro';

type InjectRoute = Parameters<
  NonNullable<AstroIntegration['hooks']['astro:config:setup']>
>[0]['injectRoute'];

export function injectApiRoutes(injectRoute: InjectRoute) {
  injectRoute({ pattern: '/api/flexicms/health', entrypoint: new URL('../pages/health.ts', import.meta.url), prerender: false });
  // Access Operation (local-api L23): reflexión de permisos del usuario actual.
  injectRoute({ pattern: '/api/access', entrypoint: new URL('../pages/api/access.ts', import.meta.url), prerender: false });
  // jobs-queue (queues/spec R2 vía 3 + R5): runner desde cron externo.
  // `jobs.access.run` SIEMPRE se evalúa en este endpoint.
  injectRoute({ pattern: '/api/flexicms-jobs/run', entrypoint: new URL('../pages/api/flexicms-jobs/run.ts', import.meta.url), prerender: false });
  // jobs-queue (schedules/spec R4 vía 3 + D6): scheduler desde cron externo.
  // `jobs.access.run` SIEMPRE se evalúa en este endpoint.
  injectRoute({ pattern: '/api/flexicms-jobs/handle-schedules', entrypoint: new URL('../pages/api/flexicms-jobs/handle-schedules.ts', import.meta.url), prerender: false });
  // versions/spec V4.11: el Admin programa publish/unpublish con waitUntil.
  injectRoute({ pattern: '/api/flexicms-jobs/schedule-publish', entrypoint: new URL('../pages/api/flexicms-jobs/schedule-publish.ts', import.meta.url), prerender: false });
  injectRoute({ pattern: '/api/[col]', entrypoint: new URL('../pages/api/[col].ts', import.meta.url), prerender: false });
  injectRoute({ pattern: '/api/[col]/[id]', entrypoint: new URL('../pages/api/[col]/[id].ts', import.meta.url), prerender: false });
  injectRoute({ pattern: '/api/[col]/count', entrypoint: new URL('../pages/api/[col]/count.ts', import.meta.url), prerender: false });
  injectRoute({ pattern: '/api/[col]/[id]/duplicate', entrypoint: new URL('../pages/api/[col]/[id]/duplicate.ts', import.meta.url), prerender: false });
  injectRoute({ pattern: '/api/[col]/[id]/file', entrypoint: new URL('../pages/api/[col]/[id]/file.ts', import.meta.url), prerender: false });
  injectRoute({ pattern: '/api/[col]/[id]/file/[filename]', entrypoint: new URL('../pages/api/[col]/[id]/file/[filename].ts', import.meta.url), prerender: false });
  injectRoute({ pattern: '/api/[col]/forgot-password', entrypoint: new URL('../pages/api/[col]/forgot-password.ts', import.meta.url), prerender: false });
  injectRoute({ pattern: '/api/[col]/login', entrypoint: new URL('../pages/api/[col]/login.ts', import.meta.url), prerender: false });
  injectRoute({ pattern: '/api/[col]/logout', entrypoint: new URL('../pages/api/[col]/logout.ts', import.meta.url), prerender: false });
  injectRoute({ pattern: '/api/[col]/me', entrypoint: new URL('../pages/api/[col]/me.ts', import.meta.url), prerender: false });
  injectRoute({ pattern: '/api/[col]/refresh-token', entrypoint: new URL('../pages/api/[col]/refresh-token.ts', import.meta.url), prerender: false });
  injectRoute({ pattern: '/api/[col]/reset-password', entrypoint: new URL('../pages/api/[col]/reset-password.ts', import.meta.url), prerender: false });
  injectRoute({ pattern: '/api/[col]/unlock', entrypoint: new URL('../pages/api/[col]/unlock.ts', import.meta.url), prerender: false });
  injectRoute({ pattern: '/api/[col]/verify/[token]', entrypoint: new URL('../pages/api/[col]/verify/[token].ts', import.meta.url), prerender: false });
  injectRoute({ pattern: '/api/[col]/versions', entrypoint: new URL('../pages/api/[col]/versions.ts', import.meta.url), prerender: false });
  injectRoute({ pattern: '/api/[col]/versions/[id]', entrypoint: new URL('../pages/api/[col]/versions/[id].ts', import.meta.url), prerender: false });
  injectRoute({ pattern: '/api/admin/create-first-user', entrypoint: new URL('../pages/api/admin/create-first-user.ts', import.meta.url), prerender: false });
  injectRoute({ pattern: '/api/admin/preferences', entrypoint: new URL('../pages/api/admin/preferences.ts', import.meta.url), prerender: false });
  // i18n: diccionarios de idiomas no incrustados en el layout (cambio bajo demanda).
  injectRoute({ pattern: '/api/admin/i18n/[language]', entrypoint: new URL('../pages/api/admin/i18n/[language].ts', import.meta.url), prerender: false });
  // admin/preview (R4.5): re-evaluación de la URL con cambios sin guardar.
  injectRoute({ pattern: '/api/admin/preview', entrypoint: new URL('../pages/api/admin/preview.ts', import.meta.url), prerender: false });
  // live-preview (R2.5): resolución de la URL del iframe con cambios sin guardar.
  injectRoute({ pattern: '/api/admin/live-preview/url', entrypoint: new URL('../pages/api/admin/live-preview/url.ts', import.meta.url), prerender: false });
  injectRoute({ pattern: '/api/admin/related-form', entrypoint: new URL('../pages/api/admin/related-form.ts', import.meta.url), prerender: false });
  injectRoute({ pattern: '/api/admin/relationship-field/options', entrypoint: new URL('../pages/api/admin/relationship-field/options.ts', import.meta.url), prerender: false });
  injectRoute({ pattern: '/api/admin/reorder', entrypoint: new URL('../pages/api/admin/reorder.ts', import.meta.url), prerender: false });
  injectRoute({ pattern: '/api/admin/upload-field/options', entrypoint: new URL('../pages/api/admin/upload-field/options.ts', import.meta.url), prerender: false });
  // Upload campo: fallback server-side del botón "Paste URL" (allowlist + SSRF-safe fetch).
  injectRoute({ pattern: '/api/admin/upload/paste-url', entrypoint: new URL('../pages/api/admin/upload/paste-url.ts', import.meta.url), prerender: false });
  injectRoute({ pattern: '/api/admin/variant-options', entrypoint: new URL('../pages/api/admin/variant-options.ts', import.meta.url), prerender: false });
  // locked-documents (R5): ciclo del lock para documentos de colección y globals.
  injectRoute({ pattern: '/api/admin/locks/[slug]/[id]', entrypoint: new URL('../pages/api/admin/locks/[slug]/[id].ts', import.meta.url), prerender: false });
  injectRoute({ pattern: '/api/admin/locks/globals/[slug]', entrypoint: new URL('../pages/api/admin/locks/globals/[slug].ts', import.meta.url), prerender: false });
  injectRoute({ pattern: '/api/globals/[global]', entrypoint: new URL('../pages/api/globals/[global].ts', import.meta.url), prerender: false });
  injectRoute({ pattern: '/api/globals/[global]/versions', entrypoint: new URL('../pages/api/globals/[global]/versions.ts', import.meta.url), prerender: false });
  injectRoute({ pattern: '/api/globals/[global]/versions/[id]', entrypoint: new URL('../pages/api/globals/[global]/versions/[id].ts', import.meta.url), prerender: false });
  injectRoute({ pattern: '/api/users/confirm-email-change/[token]', entrypoint: new URL('../pages/api/users/confirm-email-change/[token].ts', import.meta.url), prerender: false });
  injectRoute({ pattern: '/api/users/request-email-change', entrypoint: new URL('../pages/api/users/request-email-change.ts', import.meta.url), prerender: false });
  injectRoute({ pattern: '/api/[...custom]', entrypoint: new URL('../pages/api/[...custom].ts', import.meta.url), prerender: false });
}
