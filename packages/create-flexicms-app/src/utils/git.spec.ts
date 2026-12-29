import { describe, expect, it } from 'vitest'

import { formatGitError } from './git.js'

describe('formatGitError', () => {
  it('surfaces the stderr output of a failed git command', () => {
    const detail = formatGitError({
      message: 'Command failed: git commit -m "feat: initial commit"',
      stderr: Buffer.from('Author identity unknown\n\n*** Please tell me who you are.\n'),
    })

    expect(detail).toContain('Author identity unknown')
    expect(detail).toContain('Please tell me who you are')
  })

  it('falls back to stdout when stderr is empty', () => {
    expect(formatGitError({ stdout: 'fatal: not a git repository' })).toBe('fatal: not a git repository')
  })

  it('falls back to the error message', () => {
    expect(formatGitError(new Error('spawn git ENOENT'))).toBe('spawn git ENOENT')
  })

  it('returns an empty string when there is no detail', () => {
    expect(formatGitError(undefined)).toBe('')
  })
})
