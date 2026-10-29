import type { AstroIntegration } from 'astro';
import { pathToFileURL } from 'node:url';
import { getFlexicms } from '@flexicms/core/local-api';
import { injectAdminRoutes } from './injector/admin';
import { injectApiRoutes } from './injector/api';

export default function flexicmsIntegration(options?: { config?: any }): AstroIntegration {
  return {
    name: '@flexicms/astro',
    hooks: {
      'astro:config:setup': async ({ injectRoute, addMiddleware }) => {
        if (options?.config) {
          (globalThis as any).__flexicmsConfig = options.config;
          getFlexicms({ config: options.config });
        }

        try {
          const importMapUrl = pathToFileURL(process.cwd() + '/importMap.js');
          const mod: any = await import(/* @vite-ignore */ importMapUrl.href);
          (globalThis as any).__flexicmsImportMap = mod?.default ?? mod?.importMap ?? mod ?? {};
        } catch (e) {
          (globalThis as any).__flexicmsImportMap = {};
        }
        injectAdminRoutes(injectRoute);
        injectApiRoutes(injectRoute);

        addMiddleware({ entrypoint: new URL('./middleware.ts', import.meta.url), order: 'pre' });
      },
    },
  };
}
