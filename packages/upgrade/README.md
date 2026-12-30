# `@flexicms/upgrade`

Upgrade tool for existing FlexiCMS projects: bumps the coordinated release stack — every `@flexicms/*` dependency, every `@tiptap/*` dependency, `astro`, `@astrojs/node`, `@astrojs/svelte`, `engines.node` and the `flexicms` script — in a project's `package.json` to a given FlexiCMS version.

It is meant to be executed with your package runner, never installed as a project dependency:

```sh
pnpm dlx @flexicms/upgrade@beta        # beta channel (current prerelease line)
npx @flexicms/upgrade@beta             # npm equivalent
```

The tool detects FlexiCMS projects by their `@flexicms/*` dependencies (any template or a manual setup), resolves the target version from the channel (`--tag`) or an exact version (`--version`), shows a diff of the proposed `package.json` changes and asks for confirmation before writing and running the install command of the detected package manager (`pnpm`, `npm`, `yarn` or `bun` — allowlisted, no custom flags).

Flags:

- `--tag <channel>` — target dist-tag of `@flexicms/core` (default: `beta` when the current version is a prerelease, `latest` when stable)
- `--version <v>` — exact version from the embedded compatibility manifest (e.g. `0.1.0-beta.5`)
- `--dry-run` — show the diff without writing or installing
- `--yes` — apply without confirmation (required in non-interactive runs)
- `--help` — usage

Everything outside the managed keys is preserved (own dependencies, scripts, unknown fields, key order, indentation). It never touches `src/`, `astro.config.*`, `flexicms.config.*` or `public/`: database migrations stay manual (`flexicms migrate:status` is reminded in the summary).

Programmatic API (used by the `flexicms-upgrade` bin):

```ts
import { runUpgradeCLI } from '@flexicms/upgrade';

const exitCode = await runUpgradeCLI(['--dry-run'], { cwd: process.cwd() });
```

Documentation: https://flexicms.dev
