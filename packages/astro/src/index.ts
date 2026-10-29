import type { AstroIntegration } from 'astro';
import { existsSync, writeFileSync } from 'node:fs';
import { getFlexicms } from '@flexicms/core/local-api';
import { injectAdminRoutes } from './injector/admin';
import { injectApiRoutes } from './injector/api';

export default function flexicmsIntegration(options?: { config?: any }): AstroIntegration {
  return {
    name: '@flexicms/astro',
    hooks: {
      'astro:config:setup': ({ injectRoute, addMiddleware, updateConfig }) => {
        if (options?.config) {
          (globalThis as any).__flexicmsConfig = options.config;
          getFlexicms({ config: options.config });
        }

        // Ensure importMap.js exists (empty if no custom components)
        const importMapPath = process.cwd() + '/importMap.js';
        if (!existsSync(importMapPath)) {
          writeFileSync(importMapPath, 'export const importMap = {};\n');
        }

        // Alias so Vite resolves importMap.js as a normal module
        updateConfig({
          vite: {
            resolve: {
              alias: {
                '@flexicms/import-map': importMapPath,
              },
            },
          },
        });

        injectAdminRoutes(injectRoute);
        injectApiRoutes(injectRoute);

        addMiddleware({ entrypoint: new URL('./middleware.ts', import.meta.url), order: 'pre' });
      },
    },
  };
}
