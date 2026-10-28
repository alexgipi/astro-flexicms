import type { AstroIntegration } from 'astro';

export default function flexicmsIntegration(): AstroIntegration {
  return {
    name: '@flexicms/astro',
    hooks: {
      'astro:config:setup': ({ injectRoute }) => {
        injectRoute({
          pattern: '/api2/health',
          entrypoint: new URL('./routes/health.ts', import.meta.url),
          prerender: false,
        });
      },
    },
  };
}
