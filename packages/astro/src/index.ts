/// <reference path="./types.d.ts" />
/// <reference path="./virtual-modules.d.ts" />

import type { AstroIntegration } from 'astro';
import { existsSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { getFlexicms } from '@flexicms/core/local-api';
import { injectAdminRoutes } from './injector/admin';
import { injectApiRoutes } from './injector/api';
import { watchFlexicmsConfig } from './dev-config-reload';

// Resuelve la ruta convencional del archivo de config del usuario, si existe.
function resolveConfigPath(): string | null {
  const base = process.cwd();
  const candidates = [
    'flexicms.config.ts',
    'flexicms.config.tsx',
    'flexicms.config.js',
    'flexicms.config.mjs',
    'flexicms.config.jsx',
  ];
  for (const name of candidates) {
    const full = base + '/' + name;
    if (existsSync(full)) return full;
  }
  return null;
}

export default function flexicmsIntegration(options?: { config?: any }): AstroIntegration {
  return {
    name: '@flexicms/astro',
    hooks: {
      'astro:config:setup': ({ injectRoute, addMiddleware, updateConfig }) => {
        if (options?.config) {
          getFlexicms({ config: options.config });
        }

        // Ensure importMap.js exists (empty if no custom components)
        const importMapPath = process.cwd() + '/importMap.js';
        if (!existsSync(importMapPath)) {
          writeFileSync(importMapPath, 'export const importMap = {};\n');
        }

        // Resolver la ruta de la config para el alias @flexicms/config
        const configPath = resolveConfigPath();

        // Alias so Vite resolves importMap.js and flexicms.config as normal modules
        const alias: Record<string, string> = {
          '@flexicms/import-map': importMapPath,
        };
        if (configPath) {
          alias['@flexicms/config'] = configPath;
        }
        updateConfig({
          vite: {
            resolve: {
              alias,
            },
          },
        });

        injectAdminRoutes(injectRoute);
        injectApiRoutes(injectRoute);

        addMiddleware({ entrypoint: new URL('./middleware.ts', import.meta.url), order: 'pre' });
      },
      'astro:server:setup': async ({ server }) => {
        const configPath = resolveConfigPath();
        if (!configPath) return;

        const runtimeConfigPath = fileURLToPath(new URL('./runtime-config.ts', import.meta.url));
        await watchFlexicmsConfig(server, configPath, async (fresh) => {
          const runtimeConfig = await server.ssrLoadModule(runtimeConfigPath) as {
            applyFlexicmsConfig: (config: any) => void;
          };
          runtimeConfig.applyFlexicmsConfig(fresh);
        });
      },
    },
  };
}
