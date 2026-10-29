import type { AstroIntegration } from 'astro';

export default function flexicmsIntegration(options?: { config?: any }): AstroIntegration {
  return {
    name: '@flexicms/astro',
    hooks: {
      'astro:config:setup': ({ injectRoute, addMiddleware }) => {
        if (options?.config) {
          (globalThis as any).__flexicmsConfig = options.config;
        }
        injectRoute({
          pattern: '/api/flexicms/health',
          entrypoint: new URL('./routes/health.ts', import.meta.url),
          prerender: false,
        });
        injectRoute({
          pattern: '/admin/hello',
          entrypoint: new URL('./routes/hello.astro', import.meta.url),
          prerender: false,
        });
        injectRoute({
          pattern: '/api/[col]/count',
          entrypoint: new URL('./routes/api/[col]/count.ts', import.meta.url),
          prerender: false,
        });
        addMiddleware({
          entrypoint: new URL('./middleware.ts', import.meta.url),
          order: 'pre',
        });
      },
    },
  };
}
