/* eslint-disable no-console */
import chalk from 'chalk'
import path from 'path'
import terminalLink from 'terminal-link'

import type { PackageManager, ProjectTemplate } from '../types.js'

import { getValidTemplates } from '../lib/templates.js'
import { DEFAULT_FLEXICMS_VERSION } from './resolvePackageVersion.js'

const header = (message: string): string => chalk.bold(message)
const spacer = ' '.repeat(8)

export function helpMessage(): void {
  const templates = getValidTemplates()
  console.log(chalk`
  {bold USAGE}

      Create a new standalone FlexiCMS Astro project

      {dim $} {bold npx create-flexicms-app}
      {dim $} {bold npx create-flexicms-app} my-project
      {dim $} {bold npx create-flexicms-app} -n my-project -t basic

  {bold OPTIONS}

      -n, --name {underline project-name}       Set the project name
      -t, --template {underline template}        Choose a template
          --branch {underline ref}               Git branch, tag or commit to download the template from (default: release tag)
      -d, --db {underline postgres|mongodb}      Select a database adapter
          --db-connection-string {underline url} Set the database connection string
          --flexicms-version {underline value}   FlexiCMS version or npm dist-tag (default: ${DEFAULT_FLEXICMS_VERSION})
          --no-deps                     Skip dependency installation (writes the CLI version)
          --no-git                      Skip Git initialization
          --use-npm                     Use npm to install dependencies
          --use-yarn                    Use yarn to install dependencies
          --use-pnpm                    Use pnpm to install dependencies
          --use-bun                     Use Bun to install dependencies
          --debug                       Enable debug logging
      -h, --help                        Show help

  {dim Available templates: ${formatTemplates(templates)}}
`)
}

function formatTemplates(templates: ProjectTemplate[]): string {
  return `\n\n${spacer}${templates
    .map((template) => `${template.name}${' '.repeat(Math.max(1, 28 - template.name.length))}${template.description ?? ''}`)
    .join(`\n${spacer}`)}`
}

export function successMessage(projectDir: string, packageManager: PackageManager): string {
  const relativePath = path.relative(process.cwd(), projectDir)
  const runCommand = packageManager === 'npm' ? 'npm run' : packageManager

  return `
${header('Launch Application:')}

  - cd ./${relativePath}
  - ${runCommand} dev or follow the directions in README.md

${header('Documentation:')}

  - ${createTerminalLink(
    'Getting Started',
    'https://flexicms.com/docs/getting-started/what-is-flexicms',
  )}
  - ${createTerminalLink('Configuration', 'https://flexicms.com/docs/configuration/overview')}

`
}

export function feedbackOutro(): string {
  return `${chalk.bgCyan(chalk.black(' Have feedback? '))} Visit us on ${createTerminalLink('GitHub', 'https://github.com/flexicms/flexicms')}.`
}

function createTerminalLink(text: string, url: string): string {
  return terminalLink(text, url, {
    fallback: (label, href) => `${label}: ${href}`,
  })
}
