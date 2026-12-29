import type { ProjectTemplate } from '../types.js'

import { getOwnVersion } from '../utils/resolvePackageVersion.js'

const REPOSITORY_URL = 'https://github.com/alexgipi/astro-flexicms'
const FALLBACK_TEMPLATE_REF = 'master'

/**
 * Templates are fetched from the tag matching the CLI version so each CLI
 * release stays reproducible and in lockstep with its published packages.
 */
export function getDefaultTemplateRef(version: string | null = getOwnVersion() ?? null): string {
  return version ? `v${version}` : FALLBACK_TEMPLATE_REF
}

export function validateTemplate({ templateName }: { templateName: string }): boolean {
  return getValidTemplates().some((template) => template.name === templateName)
}

export function getValidTemplates(): ProjectTemplate[] {
  const ref = getDefaultTemplateRef()

  return [
    {
      name: 'basic',
      type: 'starter',
      description: 'FlexiCMS Astro starter with the ecommerce demo',
      url: `${REPOSITORY_URL}/templates/basic#${ref}`,
    },
  ]
}
