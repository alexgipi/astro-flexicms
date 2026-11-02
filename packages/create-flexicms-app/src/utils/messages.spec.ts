import { afterEach, describe, expect, it, vi } from 'vitest'

import { helpMessage } from './messages.js'

describe('helpMessage', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('documents only the standalone FlexiCMS Astro scaffolding flow', () => {
    const output = vi.spyOn(console, 'log').mockImplementation(() => undefined)

    helpMessage()

    const help = output.mock.calls.flat().join('\n')

    expect(help).toContain('create-flexicms-app')
    expect(help).toContain('basic')
    expect(help).toContain('new standalone FlexiCMS Astro project')
    expect(help).not.toMatch(/Next\.js|TanStack/)
  })
})
