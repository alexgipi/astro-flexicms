import fs from 'fs-extra'
import os from 'node:os'
import path from 'node:path'
import { create } from 'tar'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { ProjectTemplate } from '../types.js'

import {
  downloadTemplate,
  getTemplateArchivePrefix,
  getTemplateArchiveUrl,
  parseTemplateUrl,
} from './download-template.js'

const template: ProjectTemplate = {
  name: 'basic',
  type: 'starter',
  url: 'https://github.com/example/flexicms/templates/basic#main',
}

describe('template source helpers', () => {
  it('parses the repository owner, name and ref from a template url', () => {
    expect(parseTemplateUrl(template.url)).toEqual({
      owner: 'example',
      ref: 'main',
      repo: 'flexicms',
    })
  })

  it('rejects unsupported template urls', () => {
    expect(() => parseTemplateUrl('https://gitlab.com/example/flexicms/templates/basic')).toThrow(
      'Unsupported template url',
    )
    expect(() => parseTemplateUrl('https://github.com/example')).toThrow(
      'Invalid GitHub template url',
    )
  })

  it('builds the codeload archive url and the filtered archive prefix', () => {
    const source = parseTemplateUrl('https://github.com/example/flexicms/templates/basic#v0.1.0-beta.0')

    expect(getTemplateArchiveUrl(source)).toBe(
      'https://codeload.github.com/example/flexicms/tar.gz/v0.1.0-beta.0',
    )
    expect(
      getTemplateArchivePrefix({
        ref: 'feat/new-template',
        repo: 'flexicms',
        templateName: 'basic',
      }),
    ).toBe('flexicms-feat-new-template/templates/basic/')
  })
})

describe('downloadTemplate', () => {
  let root = ''

  afterEach(async () => {
    vi.unstubAllGlobals()
    if (root) {
      await fs.remove(root)
    }
  })

  async function createArchive(ref = 'main'): Promise<Uint8Array<ArrayBuffer>> {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'flexicms-download-'))
    const archiveRoot = path.join(root, 'archive')
    const archivePath = path.join(root, 'template.tar.gz')
    const archiveRootDir = `flexicms-${ref.replaceAll('/', '-')}`

    await fs.outputFile(
      path.join(archiveRoot, archiveRootDir, 'templates', 'basic', 'package.json'),
      '{"name":"basic-template"}',
    )
    await fs.outputFile(
      path.join(archiveRoot, archiveRootDir, 'templates', 'basic', 'src', 'pages', 'index.astro'),
      'Welcome',
    )
    await fs.outputFile(
      path.join(archiveRoot, archiveRootDir, 'templates', 'basic', '.env.example'),
      'DATABASE_URL=placeholder',
    )
    await fs.outputFile(
      path.join(archiveRoot, archiveRootDir, 'templates', 'basic', '.env'),
      'DATABASE_URL=private',
    )
    await fs.outputFile(
      path.join(archiveRoot, archiveRootDir, 'templates', 'basic', 'node_modules', 'x.js'),
      'generated',
    )
    await fs.outputFile(
      path.join(archiveRoot, archiveRootDir, 'templates', 'other', 'package.json'),
      '{"name":"other-template"}',
    )

    await create(
      { cwd: archiveRoot, file: archivePath, gzip: true },
      [`${archiveRootDir}/templates`],
    )

    return new Uint8Array(await fs.readFile(archivePath))
  }

  it('extracts only the requested template and excludes local/generated files', async () => {
    const archive = await createArchive()
    const projectDir = path.join(root, 'project')
    await fs.mkdirp(projectDir)
    const fetchMock = vi.fn().mockResolvedValue(new Response(archive, { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    await downloadTemplate({ projectDir, template })

    expect(fetchMock).toHaveBeenCalledWith(
      'https://codeload.github.com/example/flexicms/tar.gz/main',
    )
    expect(await fs.pathExists(path.join(projectDir, 'package.json'))).toBe(true)
    expect(await fs.pathExists(path.join(projectDir, 'src', 'pages', 'index.astro'))).toBe(true)
    expect(await fs.pathExists(path.join(projectDir, '.env.example'))).toBe(true)
    expect(await fs.pathExists(path.join(projectDir, '.env'))).toBe(false)
    expect(await fs.pathExists(path.join(projectDir, 'node_modules'))).toBe(false)
    expect(await fs.pathExists(path.join(projectDir, 'other'))).toBe(false)
  })

  it('uses the branch override for the archive url and prefix', async () => {
    const archive = await createArchive('release')
    const projectDir = path.join(root, 'project-branch')
    await fs.mkdirp(projectDir)
    const fetchMock = vi.fn().mockResolvedValue(new Response(archive, { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    await downloadTemplate({ branch: 'release', projectDir, template })

    expect(fetchMock).toHaveBeenCalledWith(
      'https://codeload.github.com/example/flexicms/tar.gz/release',
    )
    expect(await fs.pathExists(path.join(projectDir, 'package.json'))).toBe(true)
  })

  it('fails clearly when GitHub does not return the archive', async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'flexicms-download-error-'))
    const projectDir = path.join(root, 'project')
    await fs.mkdirp(projectDir)
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('Not Found', { status: 404, statusText: 'Not Found' })),
    )

    await expect(downloadTemplate({ projectDir, template })).rejects.toThrow(
      'Failed to download template "basic" from GitHub (404 Not Found). Ref "main" was not found',
    )
    await expect(downloadTemplate({ projectDir, template })).rejects.toThrow(
      '--branch <branch|tag|commit>',
    )
  })
})
