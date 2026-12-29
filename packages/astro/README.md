# `@flexicms/astro`

Astro integration for FlexiCMS. Injects the Admin panel, API routes, middleware, translations and Admin assets into an Astro application.

```sh
pnpm add @flexicms/astro
```

```js
// astro.config.mjs
import flexicms from '@flexicms/astro';

export default defineConfig({
  output: 'server',
  integrations: [flexicms({ config: flexicmsConfig })],
});
```

Requires Astro 7 (`astro` is a peer dependency).

Documentation: https://flexicms.dev
