/// <reference path="./types.d.ts" />
/// <reference path="./virtual-modules.d.ts" />

import type { AstroIntegration } from 'astro';
import { existsSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { getFlexicms } from '@flexicms/core/local-api';
import { ensureSchema } from '@flexicms/core/collections';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { injectAdminRoutes } from './injector/admin';
import { injectApiRoutes } from './injector/api';
import { watchFlexicmsConfig } from './dev-config-reload';
import { precompressMonacoAssets } from './lib/monaco-assets-server';
import { startAutoRun } from './jobs/auto-run';
import type { AutoRunController } from './jobs/auto-run';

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
  // True cuando el dev server se está apagando ('astro:server:done'). Evita
  // que un último reload del watcher dispare el push de esquema contra el
  // module runner de Vite ya cerrado ("Vite module runner has been closed").
  let serverClosing = false;
  // Timers de `autoRun` del dev server; se reinician al recargar la config (HMR).
  let autoRun: AutoRunController | null = null;
  // Precompresión Brotli 11 de `monaco-editor/min/vs` en segundo plano (mismos
  // tamaños que el CDN de Payload); se espera al terminar el build.
  let monacoWarmup: Promise<void> | null = null;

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
            // Monaco se carga en runtime con su loader AMD desde `min/vs`
            // servido por `/flexicms-assets/monaco/vs/*`; no pasa por Vite.
            // Paquetes con componentes Svelte (runes) o fuentes que Vite debe
            // compilar en SSR; si se externalizaran, Node los cargaría en crudo.
            ssr: {
              noExternal: [
                '@flexicms/astro',
                '@flexicms/translations',
                '@flexicms/live-preview',
                '@flexicms/json-tree-viewer',
                '@flexicms/ai',
                '@flexicms/ai-ui',
                '@flexicms/plugin-ai',
                '@flexicms/richtext',
                '@ai-sdk/svelte',
                'svelte-sonner',
              ],
            },
          },
        });

        injectAdminRoutes(injectRoute);
        injectApiRoutes(injectRoute);

        monacoWarmup ??= precompressMonacoAssets().catch(() => undefined);

        addMiddleware({ entrypoint: new URL('./middleware.ts', import.meta.url), order: 'pre' });
      },
      'astro:build:done': async () => {
        if (monacoWarmup) await monacoWarmup;
      },
      'astro:server:setup': async ({ server }) => {
        // queues/spec F4: arranque en servidor persistente (dev). Se reinicia
        // al recargar la config para no dejar timers con la config antigua.
        const startAutoRunForDev = async () => {
          if (serverClosing) return;
          autoRun?.stop();
          autoRun = await startAutoRun({ logger: server.config?.logger });
        };

        const configPath = resolveConfigPath();
        if (!configPath) {
          // Sin archivo de config, `options.config` ya fue aplicado en setup.
          await startAutoRunForDev();
          return;
        }

        const runtimeConfigPath = fileURLToPath(new URL('./runtime-config.ts', import.meta.url));
        await watchFlexicmsConfig(server, configPath, async (fresh) => {
          const runtimeConfig = await server.ssrLoadModule(runtimeConfigPath) as {
            applyFlexicmsConfig: (config: any) => void;
          };
          runtimeConfig.applyFlexicmsConfig(fresh);
          // migrations R4.5 (parity dev con Payload `pushDevSchema`): al guardar
          // la config/collections, el push de esquema corre en el momento con
          // warning de data-loss + confirmación sobre la TTY del dev server.
          // Sin TTY (CI/preview) `confirmDataLoss` retiene y avisa por log.
          if (process.env.NODE_ENV !== 'production' && process.env.FLEXICMS_DB_PUSH !== '0' && !serverClosing) {
            try {
              await ensureSchema(fresh as FlexiCmsConfig);
            } catch (error) {
              const detail = error instanceof Error ? error.message : String(error);
              // Durante el teardown el module runner de Vite se cierra y un
              // reload tardío puede fallar aquí; no es un error operable.
              if (/module runner has been closed/i.test(detail) || serverClosing) {
                server.config?.logger?.info(`[flexicms] Push de esquema omitido (server cerrándose): ${detail}`);
              } else {
                server.config?.logger?.error(`[flexicms] Error al aplicar el push de esquema: ${detail}`);
              }
            }
          }
          await startAutoRunForDev();
        });
      },
      'astro:server:done': () => {
        serverClosing = true;
        autoRun?.stop();
        autoRun = null;
      },
    },
  };
}

// Para servidores Node standalone: el entrypoint llama a `startAutoRun()`
// tras crear la instancia de FlexiCMS (D1: los timers no viven en el core).
export { startAutoRun, isServerlessEnvironment } from './jobs/auto-run';
export type { AutoRunController, AutoRunTimer, StartAutoRunOptions } from './jobs/auto-run';
