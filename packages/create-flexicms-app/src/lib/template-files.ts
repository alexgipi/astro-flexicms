import fs from 'fs-extra'
import path from 'node:path'

const GENERATED_PATH_SEGMENTS = new Set([
  '.astro',
  '.git',
  '.turbo',
  'coverage',
  'dist',
  'node_modules',
  'uploads',
])

/** Copy a starter project while excluding local secrets and generated files. */
export async function copyTemplateFiles(sourceDir: string, destinationDir: string): Promise<void> {
  if (!(await fs.pathExists(sourceDir))) {
    throw new Error(`Template directory does not exist: ${sourceDir}`)
  }

  await fs.copy(sourceDir, destinationDir, {
    filter: (sourcePath) => shouldCopyTemplatePath(sourcePath, sourceDir),
  })
}

function shouldCopyTemplatePath(sourcePath: string, sourceDir: string): boolean {
  const relativePath = path.relative(sourceDir, sourcePath)
  if (!relativePath) {
    return true
  }

  const segments = relativePath.split(path.sep)
  if (segments.some((segment) => GENERATED_PATH_SEGMENTS.has(segment))) {
    return false
  }

  const name = path.basename(sourcePath)
  if (name.startsWith('.env') && name !== '.env.example') {
    return false
  }

  return true
}
