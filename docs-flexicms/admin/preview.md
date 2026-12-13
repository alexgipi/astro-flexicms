# Preview

Preview adds a **direct link** to the front-end in the Edit View of a
collection document or a global. When `admin.preview` is configured, an
icon-only "Preview" button appears next to the save actions and opens the
resolved URL in a new tab. The URL is re-evaluated as you type, so an unsaved
`slug` is reflected without saving.

> **Preview is not Live Preview.** Preview navigates *away* from the Admin to
> your front-end. Live Preview embeds the front-end in an iframe inside the
> Admin and is a separate feature.

## Configuration

`preview` lives in `admin` on a collection or a global. It is a function, so it
is evaluated on the server and never serialized into the browser:

```ts
import { defineConfig } from '@flexicms/core/flexi';
import type { Collection } from '@flexicms/core/flexi/types';

const pages: Collection = {
  slug: 'pages',
  versions: { drafts: { autosave: true } },
  admin: {
    preview: (doc, { locale, req, token }) => {
      // Absolute URLs are used as-is; relative ones resolve against the
      // incoming request origin.
      void token; // JWT of the current session (null when signed out)
      void req.flexicms.find; // Local API is available on the request
      return `/preview/pages/${encodeURIComponent(String(doc.id))}${locale ? `?locale=${locale}` : ''}`;
    },
  },
  fields: [
    { name: 'title', type: 'text' },
    { name: 'slug', type: 'slug' },
  ],
};

export default defineConfig({
  collections: [pages],
  globals: [
    {
      slug: 'site_settings',
      label: 'Site Settings',
      admin: {
        preview: () => '/preview/site',
      },
      fields: [],
    },
  ],
});
```

### Function arguments

| Argument | Description |
| --- | --- |
| `doc` | Data of the document/global being edited, **including unsaved changes**. |
| `options.locale` | Active content locale when the collection/global is localized. |
| `options.req` | Request with `req.flexicms` (Local API), `req.user` and the rest of the request context. |
| `options.token` | JWT of the current `flexicms-token` session, `null` when there is no session. |

The function may be `async` and may return an absolute URL, a relative path, or
`null`/`undefined` to hide the button for that document or state. If it throws
or rejects, FlexiCMS logs a warning and hides the button — the Edit View keeps
working. The button always uses `target="_blank"`.

`defineConfig` accepts the function structurally; `validateConfig` (run when
the schema is ensured) reports `admin.preview debe ser una función` with the
collection/global slug if the option is present but not callable.

### How re-evaluation works

1. During SSR the Edit View calls the function with the saved document and
   renders the resolved `href` — no flicker on load.
2. While editing, the form state is sent debounced to
   `POST /api/admin/preview` (JSON: `{ collection? | global?, id?, doc, locale? }`).
   The endpoint requires an Admin session and answers `{ url }`, with the URL
   still relative or absolute as returned by your function. The browser
   resolves relative URLs against its own origin.
3. There is no preview-specific access check: the button is a link, and it is
   the consumer's responsibility to protect the content it points to.

## Draft Preview

A preview URL is most useful when the front-end shows draft content.
FlexiCMS reads drafts with `getFlexicms().find(...)` / `findByID({ draft: true })`
and authenticates with the existing `flexicms-token` session. Two patterns are
supported; both are **consumer code**, not runtime added by the CMS.

### Co-located front-end (canonical)

When the front-end lives in the same Astro project as FlexiCMS (as in
`templates/basic`), the session cookie travels with the navigation and the
Local API resolves `req.user` from it. No secret is needed:

```astro
---
// src/pages/website/preview/[id].astro
import { getFlexicms } from '@flexicms/core/flexi';

const user = Astro.locals.user ?? null;
if (!user) return Astro.redirect('/auth/login');

const locale = Astro.url.searchParams.get('locale') ?? undefined;
const doc = await getFlexicms().findByID({
  collection: 'pages',
  id: Astro.params.id!,
  draft: true,
  ...(locale ? { locale } : {}),
  user,
  overrideAccess: false,
  depth: 0,
});
if (!doc) return new Response('Not found', { status: 404 });
---

<h1>{String((doc as { title?: string }).title ?? 'Untitled')}</h1>
```

`admin.preview` points at this route, for example
`/preview/pages/${doc.id}?locale=${locale}`. In the template the route is
mounted under `/website/preview/[id]` because its middleware rewrites public
paths to `/website/*`; the middleware also resolves the session user for
`/preview/*` so `Astro.locals.user` is available.

### Separately deployed front-end

For a front-end in another app/origin, point `admin.preview` to an endpoint
that validates a `previewSecret`, sets a draft-mode cookie, and redirects to
the page that queries with `draft: true`:

```ts
// front-end: src/pages/preview.ts (APIRoute)
import type { APIRoute } from 'astro';

export const GET: APIRoute = ({ url, cookies, redirect }) => {
  const secret = url.searchParams.get('previewSecret');
  if (!secret || secret !== process.env.PREVIEW_SECRET) {
    return new Response('Unauthorized', { status: 401 });
  }
  cookies.set('flexicms-draft', '1', {
    path: '/', httpOnly: true, sameSite: 'lax', maxAge: 60 * 60,
  });
  const path = url.searchParams.get('path') ?? '/';
  return redirect(path.startsWith('/') ? path : '/');
};
```

```ts
// admin.preview in flexicms.config.ts
preview: ({ slug }) => {
  const params = new URLSearchParams({
    path: `/${slug}`,
    previewSecret: process.env.PREVIEW_SECRET ?? '',
  });
  return `https://frontend.example.com/preview?${params.toString()}`;
},
```

```astro
---
// front-end page: read drafts when the draft-mode cookie is present
import { getFlexicms } from '@flexicms/core/flexi';

const draft = Astro.cookies.get('flexicms-draft')?.value === '1';
const slug = Astro.params.slug;
const result = await getFlexicms().find({
  collection: 'pages',
  where: { slug: { equals: slug } },
  draft,
  limit: 1,
});
const doc = result.docs[0];
if (!doc) return new Response('Not found', { status: 404 });
---
```

Keep `PREVIEW_SECRET` server-side, scope the cookie to preview hosts, and clear
it when the preview session ends. FlexiCMS neither generates nor reads that
secret: it only evaluates your `admin.preview` function and serves the link.

## See also

- [`templates/basic`](../../templates/basic/) — runnable collection with
  `admin.preview` and a draft-consuming page.
- `specs/admin/preview/` — contract, plan and checklist.
