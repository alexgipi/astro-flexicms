import type { AstroIntegration } from 'astro';

type InjectRoute = Parameters<
  NonNullable<AstroIntegration['hooks']['astro:config:setup']>
>[0]['injectRoute'];

export function injectAdminRoutes(injectRoute: InjectRoute) {
  injectRoute({
    pattern: '/admin/hello',
    entrypoint: new URL('../pages/hello.astro', import.meta.url),
    prerender: false,
  });

  injectRoute({
    pattern: '/admin/spike',
    entrypoint: new URL('../pages/admin/index.astro', import.meta.url),
    prerender: false,
  });
}
