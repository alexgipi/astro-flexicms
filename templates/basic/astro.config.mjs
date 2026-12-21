// @ts-check
import { defineConfig } from 'astro/config';
import node from '@astrojs/node';
import svelte from '@astrojs/svelte';
import flexicms from '@flexicms/astro';

import tailwindcss from '@tailwindcss/vite';
import { flexicmsImportMapPlugin } from '@flexicms/core/import-map/vite-plugin';
import flexicmsConfig from './flexicms.config';

// https://astro.build/config
export default defineConfig({
  // Sin `prefetchAll`: el Admin tiene muchos enlaces y precargar todas las
  // páginas del sidebar añade peticiones innecesarias tras el load.
  output: 'server',
  adapter: node({ mode: 'standalone' }),
  integrations: [svelte(), flexicms({ config: flexicmsConfig })],

  // El CSRF propio de FlexiCMS (csrf[] + Origin check en `src/middleware.ts`)
  // sustituye al `checkOrigin` de Astro, que bloquea peticiones indeseadas
  // de clientes API (ej. DELETE sin cabecera Origin).
  security: { checkOrigin: false },

  vite: {
    ssr: {
      // `@flexicms/live-preview` lo inyecta la integración vía updateConfig.
      noExternal: ['@flexicms/translations'],
    },
    plugins: [tailwindcss(), flexicmsImportMapPlugin(process.cwd())],
  },
});
