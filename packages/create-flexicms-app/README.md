# Create FlexiCMS App

CLI for creating a new standalone FlexiCMS project built with Astro.

```sh
npx create-flexicms-app
npx create-flexicms-app my-project
npx create-flexicms-app -n my-project -t basic
```

The CLI scaffolds a new project from the available FlexiCMS starter template. It does not install FlexiCMS into or modify an existing Astro application.

## Options

| Option | Description |
| --- | --- |
| `-n, --name <name>` | Project name |
| `-t, --template <template>` | Template to use (`basic`) |
| `-d, --db <postgres\|mongodb>` | Database adapter |
| `--db-connection-string <url>` | Database connection string |
| `--flexicms-version <version-or-tag>` | FlexiCMS version or npm dist-tag (defaults to the CLI's release channel) |
| `--no-deps` | Skip resolving FlexiCMS version and installing dependencies |
| `--no-git` | Skip Git initialization |
| `--use-npm`, `--use-yarn`, `--use-pnpm`, `--use-bun` | Select a package manager |
| `--debug` | Enable debug logging |
| `-h, --help` | Show help |

## Development

```sh
pnpm --filter create-flexicms-app test
pnpm --filter create-flexicms-app typecheck
pnpm --filter create-flexicms-app build
```
