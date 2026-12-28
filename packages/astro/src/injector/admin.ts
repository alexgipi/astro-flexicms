import type { AstroIntegration } from 'astro';

type InjectRoute = Parameters<
  NonNullable<AstroIntegration['hooks']['astro:config:setup']>
>[0]['injectRoute'];

export function injectAdminRoutes(injectRoute: InjectRoute) {
  const r = (pattern: string, entrypoint: string) =>
    injectRoute({ pattern, entrypoint: new URL(entrypoint, import.meta.url), prerender: false });

  r('/admin', '../pages/admin/index.astro');
  r('/admin/account', '../pages/admin/account.astro');
  r('/admin/unauthorized', '../pages/admin/unauthorized.astro');
  r('/admin/logout', '../pages/admin/logout.ts');
  r('/admin/login', '../pages/admin/login.astro');
  r('/admin/create-first-user', '../pages/admin/create-first-user.astro');
  r('/admin/forgot-password', '../pages/admin/forgot-password.astro');
  r('/admin/reset/[token]', '../pages/admin/reset/[token].astro');
  r('/admin/verify/[token]', '../pages/admin/verify/[token].astro');

  r('/admin/c/[collection]', '../pages/admin/c/[collection].astro');
  r('/admin/c/[collection]/create', '../pages/admin/c/[collection]/create.astro');
  r('/admin/c/[collection]/trash', '../pages/admin/c/[collection]/trash/index.astro');
  r('/admin/c/[collection]/trash/[id]', '../pages/admin/c/[collection]/trash/[id].astro');
  r('/admin/c/[collection]/[id]', '../pages/admin/c/[collection]/[id].astro');
  r('/admin/c/[collection]/[id]/api', '../pages/admin/c/[collection]/[id]/api.astro');
  r('/admin/c/[collection]/[id]/versions', '../pages/admin/c/[collection]/[id]/versions.astro');
  r('/admin/c/[collection]/[id]/versions/[versionId]', '../pages/admin/c/[collection]/[id]/versions/[versionId].astro');

  r('/admin/g/[global]', '../pages/admin/g/[global].astro');
  r('/admin/g/[global]/api', '../pages/admin/g/[global]/api.astro');
  r('/admin/g/[global]/versions', '../pages/admin/g/[global]/versions.astro');
  r('/admin/g/[global]/versions/[versionId]', '../pages/admin/g/[global]/versions/[versionId].astro');

  r('/admin/hello', '../pages/hello.astro');
  r('/admin/spike', '../pages/admin/index.astro');

  // Assets de Monaco (build min/vs con loader.js AMD), self-hosted bajo /api
  // para que los middlewares de consumidores no los reescriban; el middleware
  // de FlexiCMS sale antes de resolver sesión para el prefijo flexicms-assets.
  r('/api/flexicms-assets/monaco/vs/[...path]', '../pages/api/flexicms-assets/monaco/vs/[...path].ts');
}
