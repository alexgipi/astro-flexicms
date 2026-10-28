import type { AstroIntegration } from 'astro';

export default function flexicmsIntegration(): AstroIntegration {
  return {
    name: '@flexicms/astro',
    hooks: {
      'astro:config:setup': ({ injectRoute }) => {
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
      },
    },
  };
}
