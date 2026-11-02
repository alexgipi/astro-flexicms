import fs from 'fs-extra'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { copyTemplateFiles } from './template-files.js'

describe('copyTemplateFiles', () => {
  let root = ''

  afterEach(async () => {
    if (root) {
      await fs.remove(root)
    }
  })

  it('copies the whole starter while excluding local secrets and generated data', async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'flexicms-template-'))
    const source = path.join(root, 'source')
    const destination = path.join(root, 'destination')

    await fs.outputFile(path.join(source, 'package.json'), '{"name":"starter"}')
    await fs.outputFile(path.join(source, 'astro.config.mjs'), 'export default {}')
    await fs.outputFile(path.join(source, '.env.example'), 'DATABASE_URL=placeholder')
    await fs.outputFile(path.join(source, '.env'), 'DATABASE_URL=private')
    await fs.outputFile(path.join(source, 'src', 'pages', 'index.astro'), 'Welcome')
    await fs.outputFile(path.join(source, 'node_modules', 'private', 'index.js'), 'generated')
    await fs.outputFile(path.join(source, '.astro', 'types.d.ts'), 'generated')
    await fs.outputFile(path.join(source, 'dist', 'index.html'), 'generated')
    await fs.outputFile(path.join(source, 'uploads', 'private.bin'), 'user data')
    await fs.outputFile(path.join(source, '.git', 'config'), 'generated')

    await copyTemplateFiles(source, destination)

    expect(await fs.pathExists(path.join(destination, 'package.json'))).toBe(true)
    expect(await fs.pathExists(path.join(destination, 'astro.config.mjs'))).toBe(true)
    expect(await fs.pathExists(path.join(destination, '.env.example'))).toBe(true)
    expect(await fs.pathExists(path.join(destination, 'src', 'pages', 'index.astro'))).toBe(true)
    expect(await fs.pathExists(path.join(destination, '.env'))).toBe(false)
    expect(await fs.pathExists(path.join(destination, 'node_modules'))).toBe(false)
    expect(await fs.pathExists(path.join(destination, '.astro'))).toBe(false)
    expect(await fs.pathExists(path.join(destination, 'dist'))).toBe(false)
    expect(await fs.pathExists(path.join(destination, 'uploads'))).toBe(false)
    expect(await fs.pathExists(path.join(destination, '.git'))).toBe(false)
  })
})
