# `@flexicms/cli`

Command-line interface for FlexiCMS: migrations, schema generation, type generation, jobs and database maintenance commands.

```sh
pnpm add -D @flexicms/cli
pnpm flexicms --help
```

The package exposes the `flexicms` binary (from `dist`) and the programmatic `runMigrateCLI` API.

```ts
import { runMigrateCLI } from '@flexicms/cli';
```

Documentation: https://flexicms.dev
