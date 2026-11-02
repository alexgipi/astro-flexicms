import fs from 'fs-extra'
import path from 'path'

import type { CliArgs, DbType } from '../types.js'

import { debug, error } from '../utils/log.js'
import { dbChoiceRecord } from './select-db.js'

type SanitizeEnvArgs = {
  contents: string
  databaseType?: DbType
  databaseUri?: string
  flexicmsSecret?: string
}

function sanitizeEnv({
  contents,
  databaseType,
  databaseUri,
  flexicmsSecret,
}: SanitizeEnvArgs): string {
  const dbChoice = databaseType ? dbChoiceRecord[databaseType] : undefined
  const defaultDatabaseUri = dbChoice
    ? `${dbChoice.dbConnectionPrefix}your-database-name${dbChoice.dbConnectionSuffix || ''}`
    : 'your-connection-string-here'
  const entries = new Map<string, string>()
  const comments: string[] = []

  for (const line of contents.split(/\r?\n/)) {
    if (!line.trim()) {
      continue
    }
    if (line.trimStart().startsWith('#')) {
      if (line.trim() !== '# Added by FlexiCMS') {
        comments.push(line)
      }
      continue
    }

    const separator = line.indexOf('=')
    if (separator < 0) {
      comments.push(line)
      continue
    }

    const sourceKey = line.slice(0, separator)
    const sourceValue = line.slice(separator + 1)
    let key = sourceKey
    let value = sourceValue

    if (sourceKey === 'DATABASE_URL' || sourceKey === 'POSTGRES_URL' || sourceKey === 'MONGODB_URL') {
      key = 'DATABASE_URL'
      if (databaseType) {
        value = databaseUri || defaultDatabaseUri
      }
    } else if (sourceKey === 'FLEXICMS_DB_TYPE') {
      value = databaseType ?? sourceValue
    } else if (sourceKey === 'FLEXICMS_SECRET' || sourceKey === 'FLEXICMS_SECRET_KEY') {
      key = 'FLEXICMS_SECRET'
      value = flexicmsSecret || 'YOUR_SECRET_HERE'
    }

    if (!entries.has(key)) {
      entries.set(key, value)
    }
  }

  if (!entries.has('DATABASE_URL')) {
    entries.set('DATABASE_URL', databaseUri || defaultDatabaseUri)
  }
  if (!entries.has('FLEXICMS_DB_TYPE')) {
    entries.set('FLEXICMS_DB_TYPE', databaseType ?? 'postgres')
  }
  if (!entries.has('FLEXICMS_SECRET')) {
    entries.set('FLEXICMS_SECRET', flexicmsSecret || 'YOUR_SECRET_HERE')
  }

  const environmentLines = [...comments, ...[...entries].map(([key, value]) => `${key}=${value}`)]
  return `# Added by FlexiCMS\n${environmentLines.join('\n')}`
}

/** Create `.env` from the starter example without modifying `.env.example`. */
export async function manageEnvFiles(args: {
  cliArgs: CliArgs
  databaseType?: DbType
  databaseUri?: string
  flexicmsSecret: string
  projectDir: string
}): Promise<void> {
  const { cliArgs, databaseType, databaseUri, flexicmsSecret, projectDir } = args
  const envExamplePath = path.join(projectDir, '.env.example')
  const envPath = path.join(projectDir, '.env')

  try {
    const sourcePath = (await fs.pathExists(envPath))
      ? envPath
      : (await fs.pathExists(envExamplePath))
        ? envExamplePath
        : undefined
    const contents = sourcePath ? await fs.readFile(sourcePath, 'utf8') : ''
    const sanitized = sanitizeEnv({ contents, databaseType, databaseUri, flexicmsSecret })
    await fs.writeFile(envPath, sanitized)

    if (cliArgs['--debug']) {
      debug(sourcePath ? `${path.basename(sourcePath)} successfully processed` : '.env defaults created')
    }
  } catch (err: unknown) {
    error('Unable to manage environment files')
    if (err instanceof Error) {
      error(err.message)
    }
    process.exit(1)
  }
}
