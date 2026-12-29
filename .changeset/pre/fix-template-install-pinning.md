---
'create-flexicms-app': patch
---

Pin the Astro and Tiptap versions in the starter templates so generated apps install the same dependency graph as the monorepo, add a Node.js version preflight to the CLI, surface the real reason when git initialization fails, and make the app smoke test verify the resolved template versions without overrides.
