# `@flexicms/richtext`

Rich text editor components and server-side renderer for FlexiCMS, built on Tiptap and Svelte 5.

```sh
pnpm add @flexicms/richtext
```

```svelte
<script lang="ts">
  import { RichTextRenderer } from '@flexicms/richtext';
</script>

<RichTextRenderer value={doc} />
```

The `./server` entry (`@flexicms/richtext/server`) is safe to use from server routes because it does not pull in Tiptap or the browser binding.

Requires Svelte 5, `@tiptap/core` and `@tiptap/pm` as peer dependencies.

Documentation: https://flexicms.dev
