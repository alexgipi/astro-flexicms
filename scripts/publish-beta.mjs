#!/usr/bin/env node
/**
 * Release wrapper with an explicit allowlist of the 16 publishable packages.
 * Runs the gates, packs each package into a clean tarball (pnpm pack + publish
 * manifest cleanup), publishes with pnpm (never npm publish) and verifies the
 * registry version and dist-tag afterwards. Idempotent: skips versions that
 * already exist in the registry.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PUBLISHABLE_PACKAGES, packPackage, repoRoot, run } from './lib/packages.mjs';

const ALLOWED_DIRS = new Set(PUBLISHABLE_PACKAGES);
const EXPECTED_COUNT = 16;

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

/**
 * Templates are downloaded from the release tag `v<version>`, so the tag must
 * already exist on the remote and point to the exact commit being published.
 */
function checkReleaseTag() {
  const releaseTag = `v${version}`;
  const head = run('git', ['rev-parse', 'HEAD'], { stdio: 'pipe' }).stdout.trim();
  const remote = run(
    'git',
    ['ls-remote', '--tags', 'origin', `refs/tags/${releaseTag}`, `refs/tags/${releaseTag}^{}`],
    { stdio: 'pipe', allowFailure: true },
  );
  const lines = String(remote.stdout ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const peeled = lines.find((line) => line.endsWith(`refs/tags/${releaseTag}^{}`));
  const direct = lines.find((line) => line.endsWith(`refs/tags/${releaseTag}`));
  const remoteCommit = (peeled ?? direct)?.split(/\s+/)[0];

  if (!remoteCommit) {
    return {
      ok: false,
      message: `Remote tag ${releaseTag} not found. Create and push it first: git tag ${releaseTag} && git push origin ${releaseTag}`,
    };
  }
  if (remoteCommit !== head) {
    return {
      ok: false,
      message: `Remote tag ${releaseTag} points to ${remoteCommit}, but HEAD is ${head}. Tag and push the commit being published.`,
    };
  }
  return { ok: true, message: `Release tag ${releaseTag} verified at ${remoteCommit}` };
}

const tagCheck = checkReleaseTag();
if (!tagCheck.ok) {
  if (dryRun) {
    console.warn(`[publish:${tag}] warning: ${tagCheck.message}`);
  } else {
    throw new Error(tagCheck.message);
  }
} else {
  console.log(`[publish:${tag}] ${tagCheck.message}`);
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
  if (!skipSmokeApp) step('smoke:app (Q4)', 'pnpm', ['smoke:app']);
  if (!skipTests) {
    step('tests de paquetes', 'pnpm', ['test:packages']);
  }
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

      if (!dryRun) {
        let ok = false;
        let lastTags = {};
        for (let attempt = 0; attempt < 8; attempt++) {
          if (!(await versionExists(name, version))) {
            await new Promise((r) => setTimeout(r, 3000));
            continue;
          }
          lastTags = await distTags(name);
          if (lastTags[tag] === version) {
            ok = true;
            break;
          }
          await new Promise((r) => setTimeout(r, 3000));
        }
        if (!ok) {
          throw new Error(
            `Registry verification failed for ${name}@${version}: dist-tag "${tag}" is ${JSON.stringify(lastTags[tag] ?? null)}`,
          );
        }
      }
      published.push(name);
    } finally {
      packed.cleanup();
    }
  } catch (error) {
    console.error(`✗ ${name}@${version}: ${error instanceof Error ? error.message : String(error)}`);
    failed.push(name);
  }
}

console.log('\nRelease summary');
console.log(`  published: ${published.length}${published.length ? ` (${published.join(', ')})` : ''}`);
console.log(`  skipped:   ${skipped.length}${skipped.length ? ` (${skipped.join(', ')})` : ''}`);
console.log(`  failed:    ${failed.length}${failed.length ? ` (${failed.join(', ')})` : ''}`);
if (failed.length) process.exit(1);
