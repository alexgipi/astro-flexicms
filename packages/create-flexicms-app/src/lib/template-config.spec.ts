import fs from 'fs-extra'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const currentDir = path.dirname(fileURLToPath(import.meta.url))
const configPath = path.resolve(currentDir, '../../../../templates/basic/flexicms.config.ts')

describe('basic template database config', () => {
  it('selects the FlexiCMS database adapter from the generated environment setting', async () => {
    const source = await fs.readFile(configPath, 'utf8')

    expect(source).toMatch(/db:\s*process\.env\.FLEXICMS_DB_TYPE\s*===\s*["']mongodb["']\s*\?/)
    expect(source).toContain('mongoAdapter({')
    expect(source).toContain(': postgresAdapter({')
    expect(source).toContain('process.env.DATABASE_URL')
  })
})
