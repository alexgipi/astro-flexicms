import type { ProjectTemplate } from '../types.js'

export function validateTemplate({ templateName }: { templateName: string }): boolean {
  return getValidTemplates().some((template) => template.name === templateName)
}

export function getValidTemplates(): ProjectTemplate[] {
  return [
    {
      name: 'basic',
      type: 'starter',
      description: 'Basic FlexiCMS Astro project',
    },
  ]
}
