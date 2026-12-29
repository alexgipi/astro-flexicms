import * as p from '@clack/prompts'
import slugify from '@sindresorhus/slugify'
import arg from 'arg'
import chalk from 'chalk'
import path from 'path'

import type { CliArgs } from './types.js'

import { createProject } from './lib/create-project.js'
import { getPackageManager } from './lib/get-package-manager.js'
import { parseProjectName } from './lib/parse-project-name.js'
import { parseTemplate } from './lib/parse-template.js'
import { selectDb } from './lib/select-db.js'
import { getValidTemplates, validateTemplate } from './lib/templates.js'
import { debug, error, info } from './utils/log.js'
import { feedbackOutro, helpMessage, successMessage } from './utils/messages.js'
import { assertSupportedNodeVersion } from './utils/node-version.js'

export class Main {
  args: CliArgs

  constructor() {
    // @ts-expect-error bad typings
    this.args = arg(
      {
        '--branch': String,
        '--db': String,
        '--db-accept-recommended': Boolean,
        '--db-connection-string': String,
        '--help': Boolean,
        '--name': String,
        '--flexicms-version': String,
        '--template': String,
        '--no-deps': Boolean,
        '--use-bun': Boolean,
        '--use-npm': Boolean,
        '--use-pnpm': Boolean,
        '--use-yarn': Boolean,
        '--no-git': Boolean,
        '--debug': Boolean,
        '-d': '--db',
        '-h': '--help',
        '-n': '--name',
        '-t': '--template',
      },
      { permissive: true },
    )
  }

  async init(): Promise<void> {
    try {
      assertSupportedNodeVersion()

      const debugFlag = this.args['--debug']

      if (debugFlag) {
        process.env.DEBUG = 'true'
      }

      if (this.args['--help']) {
        helpMessage()
        process.exit(0)
      }

      console.log('\n')
      p.intro(chalk.bgCyan(chalk.black(' create-flexicms-app ')))
      p.note("Welcome to FlexiCMS. Let's create a project!")

      const projectName = await parseProjectName(this.args)
      const projectDir = path.resolve(process.cwd(), slugify(projectName))
      const packageManager = await getPackageManager({ cliArgs: this.args, projectDir })

      const templateArg = this.args['--template']
      if (templateArg && !validateTemplate({ templateName: templateArg })) {
        helpMessage()
        process.exit(1)
      }

      const template = await parseTemplate(this.args, getValidTemplates())
      if (!template) {
        p.log.error('Invalid template given')
        p.outro(feedbackOutro())
        process.exit(1)
      }

      const dbDetails = await selectDb(this.args, projectName, template)
      await createProject({
        cliArgs: this.args,
        dbDetails,
        packageManager,
        projectDir,
        projectName,
        template,
      })

      info('FlexiCMS project successfully created!')
      p.log.step(chalk.bgGreen(chalk.black(' Next Steps ')))
      p.log.message(successMessage(projectDir, packageManager))
      p.outro(feedbackOutro())
    } catch (err: unknown) {
      error(err instanceof Error ? err.message : 'An error occurred')
      process.exitCode = 1
    }
  }
}
