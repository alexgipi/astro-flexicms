#!/usr/bin/env node
/**
 * Appends the compatibility manifest entry for the lockstep version being
 * versioned (specs/distribution/upgrade I3). It runs as part of the
 * `version-packages` script (`changeset version && node
 * scripts/sync-compatibility-manifest.mjs`) so the Changesets "Version
 * Packages" PR already carries the entry in the same versioning commit.
 *
 * Idempotent and append-only: if the version already has an entry, it is a
 * no-op. The stack is derived from the root package.json (engines.node, exact
 * astro/@astrojs pins and the common @tiptap/* pin), which is the source of
 * truth at versioning time (stacks are bumped in the repo before `changeset
 * version` runs).
 *
 * Run: node scripts/sync-compatibility-manifest.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');

export const VERSION_SOURCE = path.join('packages', 'create-flexicms-app', 'package.json');
export const COMPATIBILITY_PATH = path.join('packages', 'upgrade', 'src', 'compatibility.json');

const EXACT_SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readExactPin(pkg, name) {
  const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
  const value = deps[name];
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`Root package.json must declare "${name}" in dependencies`);
  }
  if (!EXACT_SEMVER.test(value)) {
    throw new Error(`Root package.json "${name}" must be an exact version (got "${value}")`);
  }
  return value;
}

/**
 * Derives the coordinated stack from the root package.json.
 * @param {unknown} rootPkg
 * @returns {{ node: string, astro: string, '@astrojs/node': string, '@astrojs/svelte': string, tiptap: string }}
 */
export function computeStack(rootPkg) {
  if (!isRecord(rootPkg)) throw new Error('Root package.json must be an object');
  const node = rootPkg.engines?.node;
  if (typeof node !== 'string' || node.length === 0) {
    throw new Error('Root package.json must declare engines.node');
  }
  const deps = { ...(rootPkg.dependencies ?? {}), ...(rootPkg.devDependencies ?? {}) };
  const tiptapVersions = new Map();
  for (const [name, version] of Object.entries(deps)) {
    if (!name.startsWith('@tiptap/')) continue;
    if (typeof version !== 'string' || !EXACT_SEMVER.test(version)) {
      throw new Error(`Root package.json "${name}" must be an exact version (got "${String(version)}")`);
    }
    tiptapVersions.set(name, version);
  }
  if (tiptapVersions.size === 0) {
    throw new Error('Root package.json must declare at least one @tiptap/* dependency');
  }
  const distinctTiptap = [...new Set(tiptapVersions.values())];
  if (distinctTiptap.length > 1) {
    const detail = [...tiptapVersions.entries()].map(([name, version]) => `${name}@${version}`).join(', ');
    throw new Error(`Root @tiptap/* dependencies must share one exact version: ${detail}`);
  }
  return {
    node,
    astro: readExactPin(rootPkg, 'astro'),
    '@astrojs/node': readExactPin(rootPkg, '@astrojs/node'),
    '@astrojs/svelte': readExactPin(rootPkg, '@astrojs/svelte'),
    tiptap: distinctTiptap[0],
  };
}

/**
 * Appends `{ version, stack }` to the manifest unless the version already has
 * an entry (append-only, idempotent). Returns the manifest and whether it
 * changed.
 * @param {unknown} manifest
 * @param {unknown} version
 * @param {unknown} stack
 * @returns {{ manifest: { versions: unknown[] }, changed: boolean }}
 */
export function appendEntry(manifest, version, stack) {
  if (!isRecord(manifest) || !Array.isArray(manifest.versions)) {
    throw new Error('Compatibility manifest must be { versions: [...] }');
  }
  if (typeof version !== 'string' || !EXACT_SEMVER.test(version)) {
    throw new Error(`Invalid version "${String(version)}"`);
  }
  if (manifest.versions.some((entry) => isRecord(entry) && entry.version === version)) {
    return { manifest, changed: false };
  }
  return {
    manifest: { ...manifest, versions: [...manifest.versions, { version, stack }] },
    changed: true,
  };
}

/**
 * Serializes the manifest preserving its committed format (2-tab indent and
 * trailing newline).
 * @param {unknown} manifest
 * @returns {string}
 */
export function serializeManifest(manifest) {
  return JSON.stringify(manifest, null, '\t') + '\n';
}

function main() {
  const versionSourcePath = path.join(repoRoot, VERSION_SOURCE);
  const compatibilityPath = path.join(repoRoot, COMPATIBILITY_PATH);
  const version = JSON.parse(fs.readFileSync(versionSourcePath, 'utf8')).version;
  const rootPkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
  const manifest = JSON.parse(fs.readFileSync(compatibilityPath, 'utf8'));
  const { manifest: next, changed } = appendEntry(manifest, version, computeStack(rootPkg));
  if (!changed) {
    console.log(`compatibility manifest: entry ${version} already present, nothing to do`);
    return;
  }
  fs.writeFileSync(compatibilityPath, serializeManifest(next));
  const added = next.versions.at(-1);
  console.log(`compatibility manifest: added ${version} (${JSON.stringify(added.stack)})`);
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
const selfPath = fileURLToPath(import.meta.url);
const isDirectRun =
  invokedPath.length > 0 &&
  (process.platform === 'win32'
    ? invokedPath.toLowerCase() === selfPath.toLowerCase()
    : invokedPath === selfPath);
if (isDirectRun) {
  try {
    main();
  } catch (error) {
    console.error(`compatibility manifest: ${error.message}`);
    process.exitCode = 1;
  }
}
