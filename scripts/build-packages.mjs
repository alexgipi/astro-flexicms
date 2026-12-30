#!/usr/bin/env node
/** Build every publishable package in a dependency-safe order. */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');

export const PUBLISHABLE_PACKAGES = [
  'translations',
  'email-nodemailer',
  'email-resend',
  'storage-s3',
  'richtext',
  'live-preview',
  'json-tree-viewer',
  'ai',
  'ai-ui',
  'plugin-ai',
  'plugin-stripe',
  'core',
  'db',
  'astro',
  'cli',
  'upgrade',
  'create-flexicms-app',
];

const only = process.argv.slice(2);

function buildPackage(name) {
  const cwd = path.join(repoRoot, 'packages', name);
  if (!fs.existsSync(path.join(cwd, 'package.json'))) {
    throw new Error(`Unknown package dir: ${name}`);
  }
  const result = spawnSync(process.execPath, [path.join(scriptDir, 'build-package.mjs')], {
    cwd,
    stdio: 'inherit',
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

const targets = only.length ? only : PUBLISHABLE_PACKAGES;
for (const name of targets) buildPackage(name);
