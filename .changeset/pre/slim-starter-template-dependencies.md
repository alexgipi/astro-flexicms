---
'create-flexicms-app': patch
---

Slim the `basic` and `blank` starter templates by removing redundant direct dependencies: Tiptap extensions, database drivers and auth/UI libraries already provided transitively by the FlexiCMS packages, plus optional `@flexicms/*` adapters/plugins that apps can add when needed. Newly generated apps install a much smaller dependency tree.
