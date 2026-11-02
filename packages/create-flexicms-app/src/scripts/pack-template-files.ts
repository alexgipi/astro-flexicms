import fs from 'fs-extra'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

import { copyTemplateFiles } from '../lib/template-files.js'

const dirname = path.dirname(fileURLToPath(import.meta.url))
const repositoryRoot = path.resolve(dirname, '../../../../')
const templateName = 'basic'
const templateSource = path.resolve(repositoryRoot, 'templates', templateName)
const templateOutput = path.resolve(dirname, '../../dist/templates', templateName)

await fs.remove(templateOutput)
await copyTemplateFiles(templateSource, templateOutput)
