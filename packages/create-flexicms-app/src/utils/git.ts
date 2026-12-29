import { execFileSync } from 'node:child_process'

import { warning } from './log.js'

function runGit(args: string[], cwd: string): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
}

function isGitRepo(cwd: string): boolean {
  try {
    return runGit(['rev-parse', '--is-inside-work-tree'], cwd).trim() === 'true'
  } catch {
    // Not a git repository (or git is unavailable): the caller handles the failure.
  }
  return false
}

function toText(value: unknown): string {
  if (typeof value === 'string') return value
  if (Buffer.isBuffer(value)) return value.toString('utf8')
  return ''
}

export function formatGitError(err: unknown): string {
  if (err && typeof err === 'object') {
    const detail = err as { stderr?: unknown; stdout?: unknown; message?: unknown }
    const output = (toText(detail.stderr) || toText(detail.stdout) || toText(detail.message)).trim()
    if (output) {
      const lines = output.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
      return lines.slice(-3).join(' | ')
    }
  } else if (typeof err === 'string') {
    return err.trim()
  }
  return ''
}

export function tryInitRepoAndCommit(args: { cwd: string }): void {
  const { cwd } = args
  try {
    runGit(['--version'], cwd)

    // Do nothing if already in a git repo
    if (isGitRepo(cwd)) {
      return
    }

    // Initialize on main; fall back to symbolic-ref for git versions without `init -b`.
    try {
      runGit(['init', '-b', 'main'], cwd)
    } catch {
      runGit(['init'], cwd)
      runGit(['symbolic-ref', 'HEAD', 'refs/heads/main'], cwd)
    }

    // Add and commit files
    runGit(['add', '-A'], cwd)
    runGit(['commit', '-m', 'feat: initial commit'], cwd)
  } catch (err) {
    const detail = formatGitError(err)
    warning(detail ? `Failed to initialize git repository: ${detail}` : 'Failed to initialize git repository.')
  }
}
