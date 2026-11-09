# `@flexicms/translations`

Framework-agnostic translation resources and utilities for FlexiCMS Admin.

## Exports

- `@flexicms/translations`: `createTranslator()`, language-name helper, and public types.
- `@flexicms/translations/languages/en` (also `es`, `ca`, `fr`): one locale resource per import.
- `@flexicms/translations/all`: `translations`, a map containing every integrated locale.
- `@flexicms/translations/utilities`: `mergeTranslations()`.

The package root does not load all locale files. Import `./all` only when an application needs every bundled language.

## Build

`pnpm build` compiles the TypeScript modules to `dist/` with SWC and emits declarations with TypeScript. The output preserves the source module layout and can be packed for npm with `pnpm pack`.
