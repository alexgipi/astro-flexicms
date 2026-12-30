import * as p from '@clack/prompts'
import chalk from 'chalk'
import execa from 'execa'
import fse from 'fs-extra'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

import type { CliArgs, DbDetails, PackageManager, ProjectTemplate } from '../types.js'

import { tryInitRepoAndCommit } from '../utils/git.js'
import { info, warning } from '../utils/log.js'
import {
  DEFAULT_FLEXICMS_VERSION,
  resolvePackageVersion,
} from '../utils/resolvePackageVersion.js'
import { downloadTemplate } from './download-template.js'
import { copyTemplateFiles } from './template-files.js'
import { generateSecret } from './generate-secret.js'
import { getInstallCommand } from './get-package-manager.js'
import { manageEnvFiles } from './manage-env-files.js'

const dirname = path.dirname(fileURLToPath(import.meta.url))

async function createOrFindProjectDir(projectDir: string): Promise<void> {
  if (!(await fse.pathExists(projectDir))) {
    await fse.mkdirp(projectDir)
    return
  }

  const stats = await fse.stat(projectDir)
  if (!stats.isDirectory()) {
    throw new Error(`Project path is not a directory: ${projectDir}`)
  }

  const existingEntries = await fse.readdir(projectDir)
  if (existingEntries.length > 0) {
    throw new Error(`Project directory is not empty: ${projectDir}`)
  }
}

/**
 * Resolve a template from the repository checkout when developing in the monorepo.
 * Published CLI installs have no `templates/` directory and download from GitHub instead.
 */
export function resolveLocalTemplateDirectory(templateName: string): string | undefined {
  const repositoryTemplate = path.resolve(dirname, '../../../../templates', templateName)
  return fse.existsSync(repositoryTemplate) ? repositoryTemplate : undefined
}

/**
 * Ensure pnpm 11 allows the native/build scripts needed by the generated app
 * (esbuild, sharp). Skipped if the template already ships its own config.
 */
export async function writePnpmWorkspaceConfig(projectDir: string): Promise<void> {
  const workspacePath = path.resolve(projectDir, 'pnpm-workspace.yaml')
  if (await fse.pathExists(workspacePath)) {
    return
  }
  await fse.writeFile(workspacePath, 'allowBuilds:\n  esbuild: true\n  sharp: true\n')
}

/**
 * Resolve the FlexiCMS package version written to the generated package.json.
 * With `--no-deps` no registry lookup happens: an explicit version is used as-is
 * and anything else (including dist-tags) falls back to the CLI's own version.
 */
export async function resolveFlexicmsVersion(cliArgs: CliArgs): Promise<string> {
  const requested = cliArgs['--flexicms-version']
  if (cliArgs['--no-deps']) {
    return requested && /^\d+\.\d+\.\d+(?:[-+].*)?$/.test(requested)
      ? requested
      : DEFAULT_FLEXICMS_VERSION
  }

  return resolvePackageVersion({
    packageName: '@flexicms/core',
    versionOrTag: requested ?? DEFAULT_FLEXICMS_VERSION,
  })
}

export async function installDeps(args: {
  cliArgs: CliArgs
  packageManager: PackageManager
  projectDir: string
}): Promise<void> {
  const { cliArgs, packageManager, projectDir } = args
  if (cliArgs['--no-deps']) {
    return
  }

  try {
    await execa.command(getInstallCommand(packageManager), {
      cwd: path.resolve(projectDir),
    })
  } catch (err: unknown) {
    const detail = err instanceof Error ? `: ${err.message}` : ''
    throw new Error(`Error installing dependencies${detail}.`, { cause: err })
  }
}

/**
 * Run the dependency installation behind a spinner so the CLI never looks
 * frozen while the package manager works. Returns whether the install succeeded.
 */
export async function installDepsWithSpinner(args: {
  cliArgs: CliArgs
  packageManager: PackageManager
  projectDir: string
}): Promise<boolean> {
  const { cliArgs, packageManager, projectDir } = args
  const spinner = p.spinner()
  spinner.start(`Installing dependencies with ${packageManager}...`)
  try {
    await installDeps({ cliArgs, packageManager, projectDir })
    spinner.stop('Successfully installed FlexiCMS and dependencies')
    return true
  } catch {
    spinner.stop('Could not install dependencies automatically', 1)
    return false
  }
}

type CreateProjectArgs = {
  cliArgs: CliArgs
  dbDetails: DbDetails
  packageManager: PackageManager
  projectDir: string
  projectName: string
  template: ProjectTemplate
}

export async function createProject(args: CreateProjectArgs): Promise<void> {
  const { cliArgs, dbDetails, packageManager, projectDir, projectName, template } = args

  await createOrFindProjectDir(projectDir)
  const localTemplateDir = resolveLocalTemplateDirectory(template.name)
  if (localTemplateDir) {
    await copyTemplateFiles(localTemplateDir, projectDir)
  } else {
    const templateSpinner = p.spinner()
    templateSpinner.start(`Downloading template ${template.name}...`)
    try {
      await downloadTemplate({
        branch: cliArgs['--branch'],
        debug: cliArgs['--debug'],
        projectDir,
        template,
      })
      templateSpinner.stop(`Downloaded template ${template.name}`)
    } catch (err: unknown) {
      templateSpinner.stop(`Error downloading template ${template.name}`, 1)
      throw err
    }
  }

  if (packageManager === 'pnpm') {
    await writePnpmWorkspaceConfig(projectDir)
  }

  const versionOrTag = cliArgs['--flexicms-version'] ?? DEFAULT_FLEXICMS_VERSION
  const versionSpinner = p.spinner()
  versionSpinner.start(`Resolving FlexiCMS version (${versionOrTag})...`)

  const flexicmsVersion = await resolveFlexicmsVersion(cliArgs)
  if (!cliArgs['--no-deps']) {
    versionSpinner.stop(`Using FlexiCMS version ${flexicmsVersion}`)
  } else {
    versionSpinner.stop(`Skipping dependency installation (--no-deps); using ${flexicmsVersion}`)
  }

  await updatePackageJSON({ latestVersion: flexicmsVersion, projectDir, projectName })

  await manageEnvFiles({
    cliArgs,
    databaseType: dbDetails.type,
    databaseUri: dbDetails.dbUri,
    flexicmsSecret: generateSecret(),
    projectDir,
  })

  if (!cliArgs['--no-deps']) {
    info(`Using ${packageManager}.`)
    const installed = await installDepsWithSpinner({
      cliArgs,
      packageManager,
      projectDir,
    })
    if (!installed) {
      warning(
        [
          'The project files were created, but dependencies could not be installed automatically.',
          'Finish the setup manually:',
          '',
          `  cd "${projectDir}"`,
          `  ${getInstallCommand(packageManager)}`,
          '',
          'If your package manager reports ignored build scripts, approve them and rerun the install (for pnpm: "pnpm approve-builds" or add them to allowBuilds in pnpm-workspace.yaml, e.g. esbuild and sharp).',
        ].join('\n'),
      )
    }
  } else {
    info('Dependency installation skipped (--no-deps).')
  }

  if (!cliArgs['--no-git']) {
    tryInitRepoAndCommit({ cwd: projectDir })
  }
}

export async function updatePackageJSON(args: {
  /** The FlexiCMS version to write into the generated package.json. */
  latestVersion: string
  projectDir: string
  /** The generated package.json name. */
  projectName: string
}): Promise<void> {
  const { latestVersion, projectDir, projectName } = args
  const packageJsonPath = path.resolve(projectDir, 'package.json')

  const packageObj = await fse.readJson(packageJsonPath)
  packageObj.name = projectName
  updatePackageJSONDependencies({ latestVersion, packageJson: packageObj })
  await fse.writeJson(packageJsonPath, packageObj, { spaces: 2 })
}

/** Replace monorepo-only FlexiCMS dependency references in place. */
export function updatePackageJSONDependencies(args: {
  latestVersion: string
  packageJson: Record<string, unknown>
}): void {
  const { latestVersion, packageJson } = args

  for (const groupName of ['dependencies', 'devDependencies', 'optionalDependencies']) {
    const group = packageJson[groupName]
    if (!group || typeof group !== 'object' || Array.isArray(group)) {
      continue
    }

    for (const [name, value] of Object.entries(group)) {
      const isFlexiCMSPackage = name === 'flexicms' || name.startsWith('@flexicms/')
      if (isFlexiCMSPackage && typeof value === 'string' && value.startsWith('workspace:')) {
        ;(group as Record<string, unknown>)[name] = latestVersion
      }
    }
  }
}
