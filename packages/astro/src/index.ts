import type { AstroIntegration } from 'astro';
import { getFlexicms } from '@flexicms/core/local-api';

export default function flexicmsIntegration(options?: { config?: any }): AstroIntegration {
  return {
    name: '@flexicms/astro',
    hooks: {
      'astro:config:setup': ({ injectRoute, addMiddleware }) => {
        if (options?.config) {
          (globalThis as any).__flexicmsConfig = options.config;
          getFlexicms({ config: options.config });
        }
        injectRoute({ pattern: '/api/flexicms/health', entrypoint: new URL('./routes/health.ts', import.meta.url), prerender: false });
        injectRoute({ pattern: '/admin/hello', entrypoint: new URL('./routes/hello.astro', import.meta.url), prerender: false });
        injectRoute({ pattern: '/admin/spike', entrypoint: new URL('./routes/admin/index.astro', import.meta.url), prerender: false });
        injectRoute({ pattern: '/api/[col]', entrypoint: new URL('./routes/api/[col].ts', import.meta.url), prerender: false });
        injectRoute({ pattern: '/api/[col]/[id]', entrypoint: new URL('./routes/api/[col]/[id].ts', import.meta.url), prerender: false });
        injectRoute({ pattern: '/api/[col]/count', entrypoint: new URL('./routes/api/[col]/count.ts', import.meta.url), prerender: false });
        injectRoute({ pattern: '/api/[col]/duplicate', entrypoint: new URL('./routes/api/[col]/[id]/duplicate.ts', import.meta.url), prerender: false });
        injectRoute({ pattern: '/api/[col]/[id]/file', entrypoint: new URL('./routes/api/[col]/[id]/file.ts', import.meta.url), prerender: false });
        injectRoute({ pattern: '/api/[col]/[id]/file/[filename]', entrypoint: new URL('./routes/api/[col]/[id]/file/[filename].ts', import.meta.url), prerender: false });
        injectRoute({ pattern: '/api/[col]/forgot-password', entrypoint: new URL('./routes/api/[col]/forgot-password.ts', import.meta.url), prerender: false });
        injectRoute({ pattern: '/api/[col]/login', entrypoint: new URL('./routes/api/[col]/login.ts', import.meta.url), prerender: false });
        injectRoute({ pattern: '/api/[col]/logout', entrypoint: new URL('./routes/api/[col]/logout.ts', import.meta.url), prerender: false });
        injectRoute({ pattern: '/api/[col]/me', entrypoint: new URL('./routes/api/[col]/me.ts', import.meta.url), prerender: false });
        injectRoute({ pattern: '/api/[col]/refresh-token', entrypoint: new URL('./routes/api/[col]/refresh-token.ts', import.meta.url), prerender: false });
        injectRoute({ pattern: '/api/[col]/reset-password', entrypoint: new URL('./routes/api/[col]/reset-password.ts', import.meta.url), prerender: false });
        injectRoute({ pattern: '/api/[col]/unlock', entrypoint: new URL('./routes/api/[col]/unlock.ts', import.meta.url), prerender: false });
        injectRoute({ pattern: '/api/[col]/verify/[token]', entrypoint: new URL('./routes/api/[col]/verify/[token].ts', import.meta.url), prerender: false });
        injectRoute({ pattern: '/api/[col]/versions', entrypoint: new URL('./routes/api/[col]/versions.ts', import.meta.url), prerender: false });
        injectRoute({ pattern: '/api/[col]/versions/[id]', entrypoint: new URL('./routes/api/[col]/versions/[id].ts', import.meta.url), prerender: false });
        injectRoute({ pattern: '/api/admin/preferences', entrypoint: new URL('./routes/api/admin/preferences.ts', import.meta.url), prerender: false });
        injectRoute({ pattern: '/api/admin/related-form', entrypoint: new URL('./routes/api/admin/related-form.ts', import.meta.url), prerender: false });
        injectRoute({ pattern: '/api/admin/relationship-field/options', entrypoint: new URL('./routes/api/admin/relationship-field/options.ts', import.meta.url), prerender: false });
        injectRoute({ pattern: '/api/admin/reorder', entrypoint: new URL('./routes/api/admin/reorder.ts', import.meta.url), prerender: false });
        injectRoute({ pattern: '/api/admin/upload-field/options', entrypoint: new URL('./routes/api/admin/upload-field/options.ts', import.meta.url), prerender: false });
        injectRoute({ pattern: '/api/admin/variant-options', entrypoint: new URL('./routes/api/admin/variant-options.ts', import.meta.url), prerender: false });
        injectRoute({ pattern: '/api/globals/[global]', entrypoint: new URL('./routes/api/globals/[global].ts', import.meta.url), prerender: false });
        injectRoute({ pattern: '/api/globals/[global]/versions', entrypoint: new URL('./routes/api/globals/[global]/versions.ts', import.meta.url), prerender: false });
        injectRoute({ pattern: '/api/globals/[global]/versions/[id]', entrypoint: new URL('./routes/api/globals/[global]/versions/[id].ts', import.meta.url), prerender: false });
        injectRoute({ pattern: '/api/users/confirm-email-change/[token]', entrypoint: new URL('./routes/api/users/confirm-email-change/[token].ts', import.meta.url), prerender: false });
        injectRoute({ pattern: '/api/users/request-email-change', entrypoint: new URL('./routes/api/users/request-email-change.ts', import.meta.url), prerender: false });
        injectRoute({ pattern: '/api/[...custom]', entrypoint: new URL('./routes/api/[...custom].ts', import.meta.url), prerender: false });
        addMiddleware({ entrypoint: new URL('./middleware.ts', import.meta.url), order: 'pre' });
      },
    },
  };
}
