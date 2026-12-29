/**
 * Minimum Node.js version required by the generated app (kept in sync with the
 * template engines and our own package engines by node-version.spec.ts).
 */
export const MIN_NODE_VERSION = '22.23.4'

type ParsedVersion = [number, number, number]

function parseVersion(version: string): ParsedVersion | undefined {
  const match = version.trim().match(/^v?(\d+)\.(\d+)\.(\d+)/)
  if (!match) return undefined
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

export function isNodeVersionSupported(
  current: string = process.versions.node,
  minimum: string = MIN_NODE_VERSION,
): boolean {
  const currentParsed = parseVersion(current)
  const minimumParsed = parseVersion(minimum)
  if (!currentParsed || !minimumParsed) return false

  for (let index = 0; index < 3; index += 1) {
    if (currentParsed[index] !== minimumParsed[index]) {
      return currentParsed[index] > minimumParsed[index]
    }
  }
  return true
}

export function unsupportedNodeVersionMessage(
  current: string = process.versions.node,
  minimum: string = MIN_NODE_VERSION,
): string {
  return `FlexiCMS requires Node.js >= ${minimum}, but you are running ${current}. Please upgrade Node.js and try again.`
}

export function assertSupportedNodeVersion(
  current: string = process.versions.node,
  minimum: string = MIN_NODE_VERSION,
): void {
  if (!isNodeVersionSupported(current, minimum)) {
    throw new Error(unsupportedNodeVersionMessage(current, minimum))
  }
}
