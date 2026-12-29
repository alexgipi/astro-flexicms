# create-flexicms-app

## 0.1.0-beta.5

### Patch Changes

- Upgrade the Tiptap stack to 3.35.3 across the monorepo, packages and starter templates so every @tiptap/* dependency stays aligned.

## 0.1.0-beta.4

### Patch Changes

- Raise the supported Node.js baseline to >=22.23.4 and upgrade the Astro stack to astro 7.5.4, @astrojs/node 11.2.3 and @astrojs/svelte 9.1.7 across the monorepo, packages and starter templates.

## 0.1.0-beta.3

### Patch Changes

- Pin the Astro and Tiptap versions in the starter templates so generated apps install the same dependency graph as the monorepo, add a Node.js version preflight to the CLI, surface the real reason when git initialization fails, and make the app smoke test verify the resolved template versions without overrides.

## 0.1.0-beta.2

### Patch Changes

- 20b65e4: Fix template dependency installation on pnpm 11 (generate allowBuilds), keep correct FlexiCMS versions with --no-deps, and continue to the final summary with manual install instructions when automatic installation fails.

## 0.1.0-beta.1

### Patch Changes

- 403ccb7: Complete the basic template .env.example with all supported environment variables
