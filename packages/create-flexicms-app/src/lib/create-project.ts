import * as p from '@clack/prompts'
import chalk from 'chalk'
import execa from 'execa'
import fse from 'fs-extra'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

import type { CliArgs, DbDetails, PackageManager, ProjectTemplate } from '../types.js'

import { tryInitRepoAndCommit } from '../utils/git.js'
import { info } from '../utils/log.js'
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

  const versionOrTag = cliArgs['--flexicms-version'] ?? DEFAULT_FLEXICMS_VERSION
  const spinner = p.spinner()
  spinner.start(`Resolving FlexiCMS version (${versionOrTag})...`)

  let flexicmsVersion = '0.0.0'
  if (!cliArgs['--no-deps']) {
    flexicmsVersion = await resolvePackageVersion({
      packageName: '@flexicms/core',
      versionOrTag,
    })
    spinner.stop(`Using FlexiCMS version ${flexicmsVersion}`)
  } else {
    spinner.stop('Skipping version resolution (--no-deps)')
  }

  await updatePackageJSON({ latestVersion: flexicmsVersion, projectDir, projectName })
  spinner.message('Configuring FlexiCMS...')

  await manageEnvFiles({
    cliArgs,
    databaseType: dbDetails.type,
    databaseUri: dbDetails.dbUri,
    flexicmsSecret: generateSecret(),
    projectDir,
  })

  if (!cliArgs['--no-deps']) {
    info(`Using ${packageManager}.\n`)
    spinner.message('Installing dependencies...')
    try {
      await installDeps({ cliArgs, packageManager, projectDir })
      spinner.stop('Successfully installed FlexiCMS and dependencies')
    } catch (err: unknown) {
      spinner.stop('Error installing dependencies', 1)
      throw err
    }
  } else {
    spinner.stop('Dependency installation skipped')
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
