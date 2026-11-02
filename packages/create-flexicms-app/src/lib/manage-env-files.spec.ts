import fs from 'fs'
import fse from 'fs-extra'
import * as os from 'node:os'
import path from 'path'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vitest } from 'vitest'

import type { CliArgs } from '../types.js'

import { manageEnvFiles } from './manage-env-files.js'

describe('createProject', () => {
  let projectDir: string
  let envFilePath = ''
  let envExampleFilePath = ''

  beforeAll(() => {
    // eslint-disable-next-line no-console
    console.log = vitest.fn()
  })

  beforeEach(() => {
    const tempDirectory = fs.realpathSync(os.tmpdir())
    projectDir = `${tempDirectory}/${Math.random().toString(36).substring(7)}`

    envFilePath = path.join(projectDir, '.env')
    envExampleFilePath = path.join(projectDir, '.env.example')

    if (fse.existsSync(envFilePath)) {
      fse.removeSync(envFilePath)
    }

    fse.ensureDirSync(projectDir)
  })

  afterEach(() => {
    if (fse.existsSync(projectDir)) {
      fse.rmSync(projectDir, { recursive: true })
    }
  })

  it('generates .env using defaults (not from .env.example)', async () => {
    // ensure no .env.example exists so that the default values are used
    // the `manageEnvFiles` function will look for .env.example in the file system
    if (fse.existsSync(envExampleFilePath)) {
      fse.removeSync(envExampleFilePath)
    }

    await manageEnvFiles({
      cliArgs: {
        '--debug': true,
      } as CliArgs,
      databaseUri: '', // omitting this will ensure the default vars are used
      flexicmsSecret: '', // omitting this will ensure the default vars are used
      projectDir,
    })

    expect(fse.existsSync(envFilePath)).toBe(true)

    const updatedEnvContent = fse.readFileSync(envFilePath, 'utf-8')

    expect(updatedEnvContent).toBe(
      `# Added by FlexiCMS\nDATABASE_URL=your-connection-string-here\nFLEXICMS_DB_TYPE=postgres\nFLEXICMS_SECRET=YOUR_SECRET_HERE`,
    )
  })

  it('generates .env from .env.example', async () => {
    // create or override the .env.example file with a connection string that will NOT be overridden
    fse.ensureFileSync(envExampleFilePath)
    fse.writeFileSync(
      envExampleFilePath,
      `DATABASE_URL=example-connection-string\nCUSTOM_VAR=custom-value\n`,
    )

    await manageEnvFiles({
      cliArgs: {
        '--debug': true,
      } as CliArgs,
      databaseUri: '', // omitting this will ensure the `.env.example` vars are used
      flexicmsSecret: '', // omitting this will ensure the `.env.example` vars are used
      projectDir,
    })

    expect(fse.existsSync(envFilePath)).toBe(true)

    const updatedEnvContent = fse.readFileSync(envFilePath, 'utf-8')

    expect(updatedEnvContent).toBe(
      `# Added by FlexiCMS\nDATABASE_URL=example-connection-string\nCUSTOM_VAR=custom-value\nFLEXICMS_DB_TYPE=postgres\nFLEXICMS_SECRET=YOUR_SECRET_HERE`,
    )
  })

  it('updates existing .env without overriding vars', async () => {
    // create an existing .env file with some custom variables that should NOT be overridden
    fse.ensureFileSync(envFilePath)
    fse.writeFileSync(
      envFilePath,
      `CUSTOM_VAR=custom-value\nDATABASE_URL=example-connection-string\n`,
    )

    // create an .env.example file to ensure that its contents DO NOT override existing .env vars
    fse.ensureFileSync(envExampleFilePath)
    fse.writeFileSync(
      envExampleFilePath,
      `CUSTOM_VAR=custom-value-2\nDATABASE_URL=example-connection-string-2\n`,
    )

    await manageEnvFiles({
      cliArgs: {
        '--debug': true,
      } as CliArgs,
      databaseUri: '', // omitting this will ensure the `.env` vars are kept
      flexicmsSecret: '', // omitting this will ensure the `.env` vars are kept
      projectDir,
    })

    expect(fse.existsSync(envFilePath)).toBe(true)

    const updatedEnvContent = fse.readFileSync(envFilePath, 'utf-8')

    expect(updatedEnvContent).toBe(
      `# Added by FlexiCMS\nCUSTOM_VAR=custom-value\nDATABASE_URL=example-connection-string\nFLEXICMS_DB_TYPE=postgres\nFLEXICMS_SECRET=YOUR_SECRET_HERE`,
    )
  })

  it('sanitizes .env based on selected database type', async () => {
    await manageEnvFiles({
      cliArgs: {
        '--debug': true,
      } as CliArgs,
      databaseType: 'mongodb', // this mimics the CLI selection and will be used as the DATABASE_URL
      databaseUri: 'mongodb://localhost:27017/test', // this mimics the CLI selection and will be used as the DATABASE_URL
      flexicmsSecret: 'test-secret', // this mimics the CLI selection and will be used as the FLEXICMS_SECRET
      projectDir,
    })

    const updatedEnvContent = fse.readFileSync(envFilePath, 'utf-8')

    expect(updatedEnvContent).toBe(
      `# Added by FlexiCMS\nDATABASE_URL=mongodb://localhost:27017/test\nFLEXICMS_DB_TYPE=mongodb\nFLEXICMS_SECRET=test-secret`,
    )

    // delete the generated .env file and do it again, but this time, omit the databaseUri to ensure the default is generated
    fse.removeSync(envFilePath)

    await manageEnvFiles({
      cliArgs: {
        '--debug': true,
      } as CliArgs,
      databaseType: 'mongodb', // this mimics the CLI selection and will be used as the DATABASE_URL
      databaseUri: '', // omit this to ensure the default is generated based on the selected database type
      flexicmsSecret: 'test-secret',
      projectDir,
    })

    const updatedEnvContentWithDefault = fse.readFileSync(envFilePath, 'utf-8')
    expect(updatedEnvContentWithDefault).toBe(
      `# Added by FlexiCMS\nDATABASE_URL=mongodb://127.0.0.1:27017/your-database-name\nFLEXICMS_DB_TYPE=mongodb\nFLEXICMS_SECRET=test-secret`,
    )
  })

  it('writes the selected database type and preserves SMTP environment values', async () => {
    const example = [
      'DATABASE_URL=postgres://postgres:YOUR_POSTGRES_PASS@127.0.0.1:5432/flexicms-template-basic',
      'SMTP_HOST=YOUR_SMTP_HOST_HERE',
      'SMTP_PORT=587',
      'SMTP_USER=smtpUser@example.com',
      'SMTP_PASS=YOUR_SMTP_PASS_HERE',
    ].join('\n')
    fse.writeFileSync(envExampleFilePath, example)

    await manageEnvFiles({
      cliArgs: { '--debug': true } as CliArgs,
      databaseType: 'mongodb',
      databaseUri: 'mongodb://127.0.0.1:27017/my-flexicms-app',
      flexicmsSecret: 'generated-test-secret',
      projectDir,
    })

    const generatedEnv = fse.readFileSync(envFilePath, 'utf8')
    expect(generatedEnv).toContain('FLEXICMS_DB_TYPE=mongodb')
    expect(generatedEnv).toContain('DATABASE_URL=mongodb://127.0.0.1:27017/my-flexicms-app')
    expect(generatedEnv).toContain('FLEXICMS_SECRET=generated-test-secret')
    expect(generatedEnv).toContain('SMTP_HOST=YOUR_SMTP_HOST_HERE')
    expect(generatedEnv).toContain('SMTP_PORT=587')
    expect(generatedEnv).toContain('SMTP_USER=smtpUser@example.com')
    expect(generatedEnv).toContain('SMTP_PASS=YOUR_SMTP_PASS_HERE')
    expect(fse.readFileSync(envExampleFilePath, 'utf8')).toBe(example)
  })
})
