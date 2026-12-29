import { extract } from 'tar'

import type { ProjectTemplate } from '../types.js'

import { debug as debugLog } from '../utils/log.js'
import { isExcludedTemplatePath } from './template-files.js'

const DEFAULT_TEMPLATE_REF = 'master'

export type GitHubTemplateSource = {
  owner: string
  ref: string
  repo: string
}

/** Parse a template URL such as `https://github.com/owner/repo/templates/basic#main`. */
export function parseTemplateUrl(url: string): GitHubTemplateSource {
  const parsed = new URL(url)
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'github.com') {
    throw new Error(`Unsupported template url: ${url}`)
  }

  const [owner, rawRepo] = parsed.pathname.split('/').filter(Boolean)
  const repo = rawRepo?.replace(/\.git$/, '')
  if (!owner || !repo) {
    throw new Error(`Invalid GitHub template url: ${url}`)
  }

  return {
    owner,
    repo,
    ref: parsed.hash.replace(/^#/, '') || DEFAULT_TEMPLATE_REF,
  }
}

export function getTemplateArchiveUrl(source: GitHubTemplateSource): string {
  return `https://codeload.github.com/${source.owner}/${source.repo}/tar.gz/${source.ref}`
}

export function getTemplateArchivePrefix(args: {
  ref: string
  repo: string
  templateName: string
}): string {
  const refSlug = args.ref.replace(/^v/, '').replaceAll('/', '-')
  return `${args.repo}-${refSlug}/templates/${args.templateName}/`
}

/** Download and extract a single template from the GitHub repository tarball. */
export async function downloadTemplate(args: {
  branch?: string
  debug?: boolean
  projectDir: string
  template: ProjectTemplate
}): Promise<void> {
  const { branch, debug, projectDir, template } = args
  const source = parseTemplateUrl(template.url)
  const ref = branch || source.ref
  const archiveUrl = getTemplateArchiveUrl({ ...source, ref })
  const archivePrefix = getTemplateArchivePrefix({
    ref,
    repo: source.repo,
    templateName: template.name,
  })
  const strip = 2 + template.name.split('/').length

  if (debug) {
    debugLog(`Using template url: ${template.url}`)
    debugLog(`Downloading template archive: ${archiveUrl}`)
    debugLog(`Template archive prefix: ${archivePrefix}`)
  }

  let response: Response
  try {
    response = await fetch(archiveUrl)
  } catch (err: unknown) {
    const detail = err instanceof Error ? `: ${err.message}` : ''
    throw new Error(`Failed to download template "${template.name}" from GitHub${detail}`)
  }

  if (!response.ok || !response.body) {
    const status = response.status ? ` (${response.status} ${response.statusText})` : ''
    const refHint =
      response.status === 404
        ? ` Ref "${ref}" was not found; pass --branch <branch|tag|commit> to choose another ref.`
        : ''
    throw new Error(`Failed to download template "${template.name}" from GitHub${status}.${refHint}`)
  }

  try {
    await extract({
      cwd: projectDir,
      input: response.body,
      strip,
      filter: (entryPath, entry) => {
        if (entry.type === 'Link' || entry.type === 'SymbolicLink') {
          return false
        }
        if (!entryPath.startsWith(archivePrefix)) {
          return false
        }

        const relativePath = entryPath.slice(archivePrefix.length)
        return Boolean(relativePath) && !isExcludedTemplatePath(relativePath)
      },
    })
  } catch (err: unknown) {
    const detail = err instanceof Error ? `: ${err.message}` : ''
    throw new Error(`Failed to extract template "${template.name}"${detail}`, { cause: err })
  }
}
