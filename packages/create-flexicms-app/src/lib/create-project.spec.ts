import fs from 'fs-extra'
import os from 'node:os'
import path from 'node:path'
import execa from 'execa'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { CliArgs } from '../types.js'

import { DEFAULT_FLEXICMS_VERSION } from '../utils/resolvePackageVersion.js'
import {
  installDeps,
  resolveFlexicmsVersion,
  updatePackageJSON,
  writePnpmWorkspaceConfig,
} from './create-project.js'

vi.mock('execa', () => ({
  default: { command: vi.fn() },
}))

describe('resolveFlexicmsVersion', () => {
  it('uses the CLI version with --no-deps instead of 0.0.0', async () => {
    await expect(
      resolveFlexicmsVersion({ '--no-deps': true } as CliArgs),
    ).resolves.toBe(DEFAULT_FLEXICMS_VERSION)
    await expect(
      resolveFlexicmsVersion({ '--no-deps': true, '--flexicms-version': '0.2.0' } as CliArgs),
    ).resolves.toBe('0.2.0')
    await expect(
      resolveFlexicmsVersion({ '--no-deps': true, '--flexicms-version': 'beta' } as CliArgs),
    ).resolves.toBe(DEFAULT_FLEXICMS_VERSION)
  })
})

describe('writePnpmWorkspaceConfig', () => {
  let projectDir = ''

  afterEach(async () => {
    if (projectDir) {
      await fs.remove(projectDir)
    }
  })

  it('adds allowBuilds for esbuild and sharp when missing', async () => {
    projectDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flexicms-pnpm-workspace-'))

    await writePnpmWorkspaceConfig(projectDir)

    const workspace = await fs.readFile(path.join(projectDir, 'pnpm-workspace.yaml'), 'utf8')
    expect(workspace).toBe('allowBuilds:\n  esbuild: true\n  sharp: true\n')
  })

  it('keeps an existing pnpm-workspace.yaml untouched', async () => {
    projectDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flexicms-pnpm-workspace-'))
    const existing = 'allowBuilds:\n  custom: true\n'
    await fs.writeFile(path.join(projectDir, 'pnpm-workspace.yaml'), existing)

    await writePnpmWorkspaceConfig(projectDir)

    expect(await fs.readFile(path.join(projectDir, 'pnpm-workspace.yaml'), 'utf8')).toBe(existing)
  })
})

describe('updatePackageJSON', () => {
  let projectDir = ''

  afterEach(async () => {
    if (projectDir) {
      await fs.remove(projectDir)
    }
  })

  it('replaces only FlexiCMS workspace dependencies in every dependency group', async () => {
    projectDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flexicms-package-'))
    const packageJsonPath = path.join(projectDir, 'package.json')
    await fs.writeJson(packageJsonPath, {
      name: 'starter',
      dependencies: {
        '@flexicms/core': 'workspace:*',
        '@flexicms/pinned': '3.2.1',
        astro: '^7.0.0',
        'other-workspace': 'workspace:*',
      },
      devDependencies: {
        '@flexicms/astro': 'workspace:^',
      },
      optionalDependencies: {
        flexicms: 'workspace:*',
      },
    })

    await updatePackageJSON({
      latestVersion: '4.1.0',
      projectDir,
      projectName: 'my-flexicms-app',
    })

    const generatedPackage = await fs.readJson(packageJsonPath)
    expect(generatedPackage).toEqual({
      name: 'my-flexicms-app',
      dependencies: {
        '@flexicms/core': '4.1.0',
        '@flexicms/pinned': '3.2.1',
        astro: '^7.0.0',
        'other-workspace': 'workspace:*',
      },
      devDependencies: {
        '@flexicms/astro': '4.1.0',
      },
      optionalDependencies: {
        flexicms: '4.1.0',
      },
    })
  })

  it('rejects when dependency installation fails', async () => {
    vi.mocked(execa.command).mockRejectedValueOnce(new Error('registry unavailable'))

    await expect(
      installDeps({
        cliArgs: { '--no-deps': false } as CliArgs,
        packageManager: 'npm',
        projectDir: '/tmp/flexicms-app',
      }),
    ).rejects.toThrow('Error installing dependencies')
  })
})
