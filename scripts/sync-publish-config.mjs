#!/usr/bin/env node
/**
 * Generates the `publishConfig` main/types/exports/bin override map from the
 * workspace (source) manifest so every subpath resolves to dist/ in the tarball.
 * Run: node scripts/sync-publish-config.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');
const packagesDir = path.join(repoRoot, 'packages');

export const SCOPED_PACKAGES = [
  'ai', 'ai-ui', 'astro', 'cli', 'core', 'db',
  'email-nodemailer', 'email-resend', 'json-tree-viewer',
  'live-preview', 'plugin-ai', 'plugin-stripe', 'richtext',
  'storage-s3', 'translations', 'upgrade',
];

function toDistTarget(target, kind) {
  // target is like ./src/foo/bar.ts, ./scripts/tool.ts or ./src/styles/tokens.css
  if (target === './package.json') return target;
  const toDist = (value) =>
    value.replace(/^\.\/src\//, './dist/').replace(/^\.\/scripts\//, './dist/scripts/');
  if (kind === 'types') {
    if (/\.(ts|tsx)$/.test(target)) return toDist(target).replace(/\.(ts|tsx)$/, '.d.ts');
    if (/\.(js|mjs)$/.test(target)) return toDist(target).replace(/\.(js|mjs)$/, '.d.ts');
    return toDist(target);
  }
  if (/\.(ts|tsx)$/.test(target)) return toDist(target).replace(/\.(ts|tsx)$/, '.js');
  return toDist(target);
}

function mapConditionalValue(value) {
  if (typeof value === 'string') return toDistTarget(value, 'import');
  if (!value || typeof value !== 'object') return value;
  const out = {};
  for (const cond of ['types', 'svelte', 'import', 'default']) {
    if (cond in value) {
      out[cond] = toDistTarget(value[cond], cond === 'types' ? 'types' : 'import');
    }
  }
  for (const [cond, val] of Object.entries(value)) {
    if (!(cond in out)) out[cond] = mapConditionalValue(val);
  }
  return out;
}

function mapExports(exportsField) {
  const out = {};
  for (const [key, value] of Object.entries(exportsField)) {
    if (key === './package.json') {
      out[key] = './package.json';
      continue;
    }
    out[key] = mapConditionalValue(value);
  }
  return out;
}

for (const dir of SCOPED_PACKAGES) {
  const file = path.join(packagesDir, dir, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
  const existingAccess = pkg.publishConfig?.access ?? 'public';
  const publishConfig = { access: existingAccess };

  if (pkg.main) publishConfig.main = toDistTarget(pkg.main, 'import');
  if (pkg.types) publishConfig.types = toDistTarget(pkg.types, 'types');
  if (pkg.svelte) publishConfig.svelte = toDistTarget(pkg.svelte, 'import');
  if (pkg.exports) publishConfig.exports = mapExports(pkg.exports);
  pkg.publishConfig = publishConfig;
  fs.writeFileSync(file, JSON.stringify(pkg, null, 2) + '\n');
  console.log(`synced publishConfig: ${pkg.name} (${Object.keys(pkg.exports ?? {}).length} exports)`);
}
