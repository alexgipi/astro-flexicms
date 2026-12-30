#!/usr/bin/env node
/**
 * Release wrapper with an explicit allowlist of the 17 publishable packages.
 * Runs the gates, packs each package into a clean tarball (pnpm pack + publish
 * manifest cleanup), publishes with pnpm (never npm publish) and verifies the
 * registry dist-tags afterwards. Idempotent: skips versions that already exist
 * in the registry. Registry propagation is eventually consistent, so dist-tags
 * are verified in one polling block after all publishes finish.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PUBLISHABLE_PACKAGES, packPackage, repoRoot, run } from './lib/packages.mjs';
import { ensureReleaseTag } from './lib/release-tag.mjs';

const ALLOWED_DIRS = new Set(PUBLISHABLE_PACKAGES);
const EXPECTED_COUNT = 17;

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const skipGates = args.includes('--skip-gates');
const skipSmokePackages = args.includes('--skip-smoke-packages');
const skipSmokeApp = args.includes('--skip-smoke-app') || args.includes('--skip-smoke');
const skipTests = args.includes('--skip-tests');
const tagArgIndex = args.indexOf('--tag');
const tag = tagArgIndex >= 0 ? args[tagArgIndex + 1] : 'beta';
if (!tag) throw new Error('Missing value for --tag');

if (ALLOWED_DIRS.size !== EXPECTED_COUNT) {
  throw new Error(`Allowlist must contain exactly ${EXPECTED_COUNT} packages, got ${ALLOWED_DIRS.size}`);
}

const packages = PUBLISHABLE_PACKAGES.map((dir) => {
  if (!ALLOWED_DIRS.has(dir)) throw new Error(`Package ${dir} is not in the publish allowlist`);
  const pkgDir = path.join(repoRoot, 'packages', dir);
  if (!fs.existsSync(path.join(pkgDir, 'package.json'))) {
    throw new Error(`Missing package.json for allowlisted package ${dir}`);
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
  if (manifest.private) throw new Error(`${manifest.name} is marked private and cannot be published`);
  if (manifest.name.startsWith('@') && manifest.publishConfig?.access !== 'public') {
    throw new Error(`${manifest.name} must declare publishConfig.access "public"`);
  }
  return { dir, pkgDir, manifest };
});

const versions = new Set(packages.map((p) => p.manifest.version));
if (versions.size !== 1) {
  throw new Error(`Lockstep version violated: ${[...versions].join(', ')}`);
}
const version = packages[0].manifest.version;
if (tag === 'beta' && !version.includes('-beta.')) {
  throw new Error(`Refusing to publish ${version} to beta: version is not in the 0.1.0-beta.x line`);
}

console.log(`[publish:${tag}] ${packages.length} packages at ${version}${dryRun ? ' (dry-run)' : ''}`);

function step(label, command, cmdArgs) {
  console.log(`[publish:${tag}] ${label}`);
  run(command, cmdArgs, { cwd: repoRoot, stdio: 'inherit' });
}

if (!skipGates) {
  step('build:packages', 'pnpm', ['build:packages']);
  step('typecheck', 'pnpm', ['typecheck']);
  step('validate:packages (Q1/Q2)', 'pnpm', ['validate:packages']);
  if (!skipSmokePackages) step('smoke:packages (Q3)', 'pnpm', ['smoke:packages']);
  if (!skipTests) {
    step('tests de paquetes', 'pnpm', ['test:packages']);
  }
}

ensureReleaseTag({
  dryRun,
  log: (message) => console.log(`[publish:${tag}] ${message}`),
  repoRoot,
  run,
  version,
});

if (!skipGates && !skipSmokeApp) {
  step('smoke:app (Q4)', 'pnpm', ['smoke:app']);
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: { accept: 'application/json' } });
  if (res.status === 404) return { status: 404, json: null };
  if (!res.ok) throw new Error(`Registry request failed (${res.status}): ${url}`);
  return { status: res.status, json: await res.json() };
}

async function versionExists(name, ver) {
  const url = `https://registry.npmjs.org/${name.replace('/', '%2f')}/${encodeURIComponent(ver)}`;
  const { status } = await fetchJson(url);
  return status === 200;
}

async function distTags(name) {
  const url = `https://registry.npmjs.org/-/package/${name.replace('/', '%2f')}/dist-tags`;
  const { status, json } = await fetchJson(url);
  return status === 200 ? json : {};
}

const outDir = path.join(os.tmpdir(), 'flexicms-publish');
fs.mkdirSync(outDir, { recursive: true });

async function verifyReleaseTags(names) {
  const attempts = Number(process.env.PUBLISH_VERIFY_ATTEMPTS ?? 60);
  const delayMs = Number(process.env.PUBLISH_VERIFY_DELAY_MS ?? 5000);
  const pending = new Set(names);
  const lastTags = new Map();

  for (let attempt = 1; attempt <= attempts && pending.size > 0; attempt++) {
    await Promise.all(
      [...pending].map(async (name) => {
        try {
          const tags = await distTags(name);
          lastTags.set(name, tags);
          if (tags[tag] === version) {
            pending.delete(name);
          }
        } catch (error) {
          lastTags.set(name, { error: error instanceof Error ? error.message : String(error) });
        }
      }),
    );
    if (pending.size === 0 || attempt === attempts) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }

  return { lastTags, pending: [...pending] };
}

const published = [];
const skipped = [];
const failed = [];

for (const pkg of packages) {
  const { dir, manifest } = pkg;
  const name = manifest.name;
  try {
    if (await versionExists(name, version)) {
      console.log(`↷ skip ${name}@${version} (already published)`);
      skipped.push(name);
      continue;
    }
    const packed = packPackage(dir, { outDir });
    try {
      const publishArgs = [
        'publish',
        packed.tgz,
        '--tag',
        tag,
        '--no-git-checks',
        '--ignore-scripts',
      ];
      if (name.startsWith('@')) publishArgs.push('--access', 'public');
      if (dryRun) publishArgs.push('--dry-run');
      console.log(`[publish:${tag}] ${name}@${version}`);
      run('pnpm', publishArgs, { cwd: repoRoot, stdio: 'inherit' });
      published.push(name);
    } finally {
      packed.cleanup();
    }
  } catch (error) {
    console.error(`✗ ${name}@${version}: ${error instanceof Error ? error.message : String(error)}`);
    failed.push(name);
  }
}

const verificationFailed = [];
if (!dryRun) {
  const namesToVerify = packages
    .map((pkg) => pkg.manifest.name)
    .filter((name) => !failed.includes(name));
  if (namesToVerify.length) {
    console.log(
      `[publish:${tag}] verifying dist-tag "${tag}" -> ${version} for ${namesToVerify.length} packages...`,
    );
    const { lastTags, pending } = await verifyReleaseTags(namesToVerify);
    verificationFailed.push(...pending);
    for (const name of pending) {
      console.error(
        `✗ ${name}@${version}: dist-tag "${tag}" not verified in time (last registry dist-tags: ${JSON.stringify(lastTags.get(name) ?? null)})`,
      );
    }
    if (pending.length === 0) {
      console.log(
        `[publish:${tag}] verified dist-tag "${tag}" -> ${version} for ${namesToVerify.length} packages`,
      );
    }
  }
}

console.log('\nRelease summary');
console.log(`  published: ${published.length}${published.length ? ` (${published.join(', ')})` : ''}`);
console.log(`  skipped:   ${skipped.length}${skipped.length ? ` (${skipped.join(', ')})` : ''}`);
console.log(`  failed:    ${failed.length}${failed.length ? ` (${failed.join(', ')})` : ''}`);
console.log(
  `  unverified: ${verificationFailed.length}${verificationFailed.length ? ` (${verificationFailed.join(', ')})` : ''}`,
);
if (failed.length || verificationFailed.length) process.exit(1);
