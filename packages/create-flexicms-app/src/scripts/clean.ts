import fs from 'fs-extra'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const dirname = path.dirname(fileURLToPath(import.meta.url))
const distDirectory = path.resolve(dirname, '../../dist')

await fs.remove(distDirectory)
