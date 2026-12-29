import fs from 'fs-extra'
import path from 'node:path'

const EXCLUDED_PATH_SEGMENTS = new Set([
  '.astro',
  '.git',
  '.turbo',
  'coverage',
  'dist',
  'node_modules',
  'uploads',
  'flexicms-types.ts',
])

/** Whether a template-relative path must not be copied or extracted. */
export function isExcludedTemplatePath(relativePath: string): boolean {
  if (!relativePath) {
    return false
  }

  const segments = relativePath.replaceAll('\\', '/').split('/').filter(Boolean)
  if (segments.some((segment) => EXCLUDED_PATH_SEGMENTS.has(segment))) {
    return true
  }

  const name = segments[segments.length - 1] ?? ''
  return name.startsWith('.env') && name !== '.env.example'
}

/** Copy a starter project while excluding local secrets and generated files. */
export async function copyTemplateFiles(sourceDir: string, destinationDir: string): Promise<void> {
  if (!(await fs.pathExists(sourceDir))) {
    throw new Error(`Template directory does not exist: ${sourceDir}`)
  }

  await fs.copy(sourceDir, destinationDir, {
    filter: (sourcePath) =>
      !isExcludedTemplatePath(path.relative(sourceDir, sourcePath)),
  })
}
