# create-flexicms-app

CLI for scaffolding new standalone FlexiCMS projects built with Astro.

## Scope

- Create a new app from a FlexiCMS template.
- Configure the selected FlexiCMS database adapter and environment file.
- Replace monorepo-only workspace dependency versions before installation.
- Install dependencies with the selected package manager and optionally initialize Git.
- Do not add, detect, or modify FlexiCMS in an existing Astro application; that workflow belongs in the CMS documentation for now.
- Upgrading an existing FlexiCMS project to a newer coordinated release is **not** this CLI's job: it lives in `@flexicms/upgrade` (`pnpm dlx @flexicms/upgrade@beta`, spec `specs/distribution/upgrade/`).

## Development

- Source is TypeScript under `src/`; the CLI entry is `src/main.ts`.
- Templates live at the repository root under `templates/` and are downloaded from GitHub at the CLI release tag (`v<version>`) by the published CLI; a local checkout under `templates/` is used as a development fallback.
- Run `pnpm --filter create-flexicms-app test`, `pnpm --filter create-flexicms-app typecheck`, and `pnpm --filter create-flexicms-app build`.
- The repository uses pnpm. On WSL, invoke scripts through `cmd.exe /c "pnpm ..."` because Windows Node binaries are not on the Linux PATH.
