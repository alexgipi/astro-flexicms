/// <reference path="./types.d.ts" />
/// <reference path="./virtual-modules.d.ts" />

import type { AstroIntegration } from 'astro';
import { existsSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { getFlexicms } from '@flexicms/core/local-api';
import { setFlexicmsConfig } from '@flexicms/core/collections';
import { injectAdminRoutes } from './injector/admin';
import { injectApiRoutes } from './injector/api';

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

function configFingerprint(config: any): string {
  try {
    return createHash('sha256')
      .update(JSON.stringify(config, (_k, v) => (typeof v === 'function' ? '[fn]' : v)))
      .digest('hex');
  } catch {
    return '';
  }
}

export default function flexicmsIntegration(options?: { config?: any }): AstroIntegration {
  let currentConfig: any = options?.config;
  let currentFingerprint: string = options?.config ? configFingerprint(options.config) : '';
  return {
    name: '@flexicms/astro',
    hooks: {
      'astro:config:setup': ({ injectRoute, addMiddleware, updateConfig }) => {
        if (options?.config) {
          currentConfig = options.config;
          getFlexicms({ config: options.config });
          currentFingerprint = configFingerprint(options.config);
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
      'astro:server:setup': ({ server }) => {
        const configPath = resolveConfigPath();
        if (!configPath) return;

        let timer: NodeJS.Timeout | null = null;
        const reload = async () => {
          try {
            const mod: any = await server.ssrLoadModule(configPath + '?t=' + Date.now());
            const fresh = mod?.default ?? mod;
            const nextFp = configFingerprint(fresh);
            const prevFp = currentFingerprint ?? '';
            if (nextFp && nextFp === prevFp) return; // sin cambios reales
            currentConfig = fresh;
            currentFingerprint = nextFp;
            try { setFlexicmsConfig(fresh); } catch { /* ignore */ }
            getFlexicms({ config: fresh });
          } catch {
            // evitamos ruido en consola
          }
        };

        server.watcher.on('change', (file: string) => {
          const normalized = file.replace(/\\/g, '/');
          if (normalized.includes('/node_modules/')) return;
          if (normalized.endsWith('importMap.js')) return;
          if (!/\.(ts|tsx|js|jsx|mjs|astro)$/.test(normalized)) return;
          if (timer) clearTimeout(timer);
          timer = setTimeout(() => { void reload(); }, 200);
        });
      },
    },
  };
}
