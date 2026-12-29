import fs from 'fs-extra'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

import { getOwnVersion } from '../utils/resolvePackageVersion.js'
import { getDefaultTemplateRef, getValidTemplates } from './templates.js'

describe('template refs', () => {
  it('pins the default template ref to the CLI release tag', () => {
    expect(getDefaultTemplateRef('0.1.0-beta.0')).toBe('v0.1.0-beta.0')
    expect(getDefaultTemplateRef(null)).toBe('master')
  })

  it('builds template urls from the CLI version tag', async () => {
    const pkg = await fs.readJson(path.resolve(import.meta.dirname, '../../package.json'))
    const templates = getValidTemplates()

    expect(getOwnVersion()).toBe(pkg.version)
    expect(templates).toHaveLength(1)
    expect(templates[0]?.name).toBe('basic')
    expect(templates[0]?.url).toBe(
      `https://github.com/alexgipi/astro-flexicms/templates/basic#v${pkg.version}`,
    )
  })
})
