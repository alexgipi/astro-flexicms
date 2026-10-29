import type { AstroIntegration } from 'astro';

export default function flexicmsIntegration(options?: { config?: any }): AstroIntegration {
  return {
    name: '@flexicms/astro',
    hooks: {
      'astro:config:setup': ({ injectRoute, addMiddleware }) => {
        if (options?.config) {
          (globalThis as any).__flexicmsConfig = options.config;
        }
        injectRoute({ pattern: '/api/flexicms/health', entrypoint: new URL('./routes/health.ts', import.meta.url), prerender: false });
        injectRoute({ pattern: '/admin/hello', entrypoint: new URL('./routes/hello.astro', import.meta.url), prerender: false });
        injectRoute({ pattern: '/api/[col]', entrypoint: new URL('./routes/api/[col].ts', import.meta.url), prerender: false });
        injectRoute({ pattern: '/api/[col]/[id]', entrypoint: new URL('./routes/api/[col]/[id].ts', import.meta.url), prerender: false });
        injectRoute({ pattern: '/api/[col]/count', entrypoint: new URL('./routes/api/[col]/count.ts', import.meta.url), prerender: false });
        injectRoute({ pattern: '/api/[col]/[id]/file', entrypoint: new URL('./routes/api/[col]/[id]/file.ts', import.meta.url), prerender: false });
        injectRoute({ pattern: '/api/[col]/[id]/file/[filename]', entrypoint: new URL('./routes/api/[col]/[id]/file/[filename].ts', import.meta.url), prerender: false });
        injectRoute({ pattern: '/api/[col]/[id]/duplicate', entrypoint: new URL('./routes/api/[col]/[id]/duplicate.ts', import.meta.url), prerender: false });
        injectRoute({ pattern: '/api/[col]/versions', entrypoint: new URL('./routes/api/[col]/versions.ts', import.meta.url), prerender: false });
        injectRoute({ pattern: '/api/[col]/versions/[id]', entrypoint: new URL('./routes/api/[col]/versions/[id].ts', import.meta.url), prerender: false });
        injectRoute({ pattern: '/api/globals/[global]/versions', entrypoint: new URL('./routes/api/globals/[global]/versions.ts', import.meta.url), prerender: false });
        injectRoute({ pattern: '/api/globals/[global]/versions/[id]', entrypoint: new URL('./routes/api/globals/[global]/versions/[id].ts', import.meta.url), prerender: false });
        addMiddleware({ entrypoint: new URL('./middleware.ts', import.meta.url), order: 'pre' });
      },
    },
  };
}
