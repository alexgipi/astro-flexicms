import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import {
  MIN_NODE_VERSION,
  assertSupportedNodeVersion,
  isNodeVersionSupported,
  unsupportedNodeVersionMessage,
} from './node-version.js'

function readRepoJson(relativePath: string): Record<string, unknown> {
  return JSON.parse(readFileSync(new URL(relativePath, import.meta.url), 'utf8')) as Record<
    string,
    unknown
  >
}

describe('node version check', () => {
  it('accepts the minimum and newer versions', () => {
    expect(isNodeVersionSupported('22.12.0', '22.12.0')).toBe(true)
    expect(isNodeVersionSupported('22.22.3', '22.12.0')).toBe(true)
    expect(isNodeVersionSupported('22.23.4', '22.12.0')).toBe(true)
    expect(isNodeVersionSupported('24.0.0', '22.12.0')).toBe(true)
    expect(isNodeVersionSupported('v22.12.1', '22.12.0')).toBe(true)
  })

  it('rejects older versions', () => {
    expect(isNodeVersionSupported('22.11.9', '22.12.0')).toBe(false)
    expect(isNodeVersionSupported('21.99.99', '22.12.0')).toBe(false)
    expect(isNodeVersionSupported('23.0.0', '24.0.0')).toBe(false)
  })

  it('rejects unparseable versions', () => {
    expect(isNodeVersionSupported('not-a-version', '22.12.0')).toBe(false)
  })

  it('throws a clear error with current and required versions', () => {
    expect(() => assertSupportedNodeVersion('22.11.0', '22.12.0')).toThrow(
      unsupportedNodeVersionMessage('22.11.0', '22.12.0'),
    )
    expect(unsupportedNodeVersionMessage('22.11.0', '22.12.0')).toContain('>= 22.12.0')
    expect(unsupportedNodeVersionMessage('22.11.0', '22.12.0')).toContain('22.11.0')
  })

  it('stays in sync with the root package, CLI package and templates engines', () => {
    const rootPkg = readRepoJson('../../../../package.json')
    const cliPkg = readRepoJson('../../package.json')
    const basicTemplatePkg = readRepoJson('../../../../templates/basic/package.json')
    const blankTemplatePkg = readRepoJson('../../../../templates/blank/package.json')

    const expectedEngine = `>=${MIN_NODE_VERSION}`
    for (const pkg of [rootPkg, cliPkg, basicTemplatePkg, blankTemplatePkg]) {
      expect((pkg.engines as { node?: string } | undefined)?.node).toBe(expectedEngine)
    }
  })
})
