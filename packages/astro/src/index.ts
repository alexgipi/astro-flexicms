import type { AstroIntegration } from 'astro';
import { getFlexicms } from '@flexicms/core/local-api';
import { injectAdminRoutes } from './injector/admin';
import { injectApiRoutes } from './injector/api';

export default function flexicmsIntegration(options?: { config?: any }): AstroIntegration {
  return {
    name: '@flexicms/astro',
    hooks: {
      'astro:config:setup': ({ injectRoute, addMiddleware }) => {
        if (options?.config) {
          (globalThis as any).__flexicmsConfig = options.config;
          getFlexicms({ config: options.config });
        }

        injectAdminRoutes(injectRoute);
        injectApiRoutes(injectRoute);

        addMiddleware({ entrypoint: new URL('./middleware.ts', import.meta.url), order: 'pre' });
      },
    },
  };
}
