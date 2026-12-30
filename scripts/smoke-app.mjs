#!/usr/bin/env node
/**
 * Q4: real consumer app smoke test with all 17 tarballs installed by pnpm (strict,
 * no monorepo access). Generates the app with create-flexicms-app from its tarball,
 * installs, builds, starts dev, checks Admin + health API, runs the published CLI
 * (`generate:types`, `migrate:status`) and a DB maintenance command.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { packPackage, repoRoot, run } from './lib/packages.mjs';

const require = createRequire(path.join(repoRoot, 'package.json'));
const pg = require('pg');
const { Client } = pg;

const dirs = [
  'translations', 'email-nodemailer', 'email-resend', 'storage-s3', 'richtext',
  'live-preview', 'json-tree-viewer', 'ai', 'ai-ui', 'plugin-ai', 'plugin-stripe',
  'core', 'db', 'astro', 'cli', 'upgrade', 'create-flexicms-app',
];
const tarballDir = process.env.SMOKE_TARBALL_DIR ?? path.join(os.tmpdir(), 'flexicms-validate');
fs.mkdirSync(tarballDir, { recursive: true });
const byName = {};
const fileSpecs = [];
for (const dir of dirs) {
  const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'packages', dir, 'package.json'), 'utf8'));
  const file = path.join(tarballDir, `${pkg.name.replace(/^@/, '').replace(/\//g, '-')}-${pkg.version}.tgz`);
  if (!fs.existsSync(file)) {
    const packed = packPackage(dir, { outDir: tarballDir });
    fs.copyFileSync(packed.tgz, file);
    packed.cleanup();
  }
  byName[pkg.name] = `file:${resolve(file).replace(/\\/g, '/')}`;
  fileSpecs.push([pkg.name, byName[pkg.name]]);
}

const dbName = `flexicms_smoke_${Date.now()}`;
const adminUrl = process.env.SMOKE_DATABASE_ADMIN_URL ?? 'postgres://postgres:Play69!!@127.0.0.1:5432/postgres';
const dbUrlObj = new URL(adminUrl);
dbUrlObj.pathname = `/${dbName}`;
const dbUrl = dbUrlObj.toString();
const pgAdmin = new Client({ connectionString: adminUrl });
await pgAdmin.connect();
await pgAdmin.query(`CREATE DATABASE ${dbName}`);
await pgAdmin.end();
console.log(`[smoke-app] created database ${dbName}`);

const harnessDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flexicms-app-smoke-'));
fs.writeFileSync(
  path.join(harnessDir, 'package.json'),
  JSON.stringify({ name: 'smoke-harness', private: true }, null, 2) + '\n',
);
fs.writeFileSync(
  path.join(harnessDir, 'pnpm-workspace.yaml'),
  'allowBuilds:\n  esbuild: true\n  sharp: true\n',
);
// Dev mode: run the repository CLI checkout so create-flexicms-app resolves
// templates/ from the local repository (resolveLocalTemplateDirectory) instead of
// downloading from GitHub. Lets template changes be gated before pushing a branch.
const useLocalTemplate = process.env.SMOKE_LOCAL_TEMPLATE === '1';
let cliPath = path.join(harnessDir, 'node_modules', 'create-flexicms-app', 'bin', 'cli.js');
if (useLocalTemplate) {
  cliPath = path.join(repoRoot, 'packages', 'create-flexicms-app', 'bin', 'cli.js');
  console.log('[smoke-app] SMOKE_LOCAL_TEMPLATE=1: using the local templates/ checkout');
} else {
  console.log('[smoke-app] installing create-flexicms-app tarball in harness');
  run('pnpm', ['add', byName['create-flexicms-app']], { cwd: harnessDir, stdio: 'pipe' });
}
const appDir = path.join(harnessDir, 'smoke-app');
const templateRef = process.env.SMOKE_TEMPLATE_REF;
console.log(
  `[smoke-app] generating application${templateRef ? ` (template ref ${templateRef})` : ''}`,
);
run(
  process.execPath,
  [
    cliPath,
    '--name', 'smoke-app',
    '--template', 'basic',
    ...(templateRef ? ['--branch', templateRef] : []),
    '--db', 'postgres',
    '--db-connection-string', dbUrl,
    '--no-deps',
    '--no-git',
    '--use-pnpm',
  ],
  { cwd: harnessDir, stdio: 'inherit' },
);

const appPkgPath = path.join(appDir, 'package.json');
const appPkg = JSON.parse(fs.readFileSync(appPkgPath, 'utf8'));
for (const group of ['dependencies', 'devDependencies', 'optionalDependencies']) {
  const deps = appPkg[group];
  if (!deps) continue;
  for (const [name, value] of Object.entries(deps)) {
    if ((name === 'flexicms' || name.startsWith('@flexicms/')) && typeof value === 'string') {
      if (!byName[name]) throw new Error(`Unexpected FlexiCMS dependency in template: ${name}`);
      deps[name] = byName[name];
    }
  }
}
fs.writeFileSync(appPkgPath, JSON.stringify(appPkg, null, 2) + '\n');
// Redirect transitive @flexicms/* dependencies to local tarballs as a local registry substitute.
// Everything else must resolve exactly as the published template declares: no version overrides here.
fs.writeFileSync(
  path.join(appDir, 'pnpm-workspace.yaml'),
  'allowBuilds:\n  esbuild: true\n  sharp: true\n  "@swc/core": true\noverrides:\n' +
    fileSpecs.map(([name, spec]) => `  '${name}': '${spec}'`).join('\n') + '\n',
);

// Ensure the generated template has no workspace:/monorepo references.
const serializedPkg = fs.readFileSync(appPkgPath, 'utf8');
if (serializedPkg.includes('workspace:')) {
  throw new Error('Generated package.json still contains workspace:');
}

// Versions coordinated with the Astro/Tiptap stack must be exact so the smoke installs
// the same dependency graph that a real user gets from the published template.
// The template declares only the Tiptap peers (@tiptap/core/@tiptap/pm) and the Astro
// stack: the editor extensions are regular dependencies of @flexicms/richtext and
// @flexicms/astro, so they must resolve transitively in lockstep (coordinatedDeps).
const pinnedDeps = [
  'astro',
  '@astrojs/node',
  '@astrojs/svelte',
  '@tiptap/core',
  '@tiptap/pm',
];
for (const name of pinnedDeps) {
  const spec = appPkg.dependencies?.[name];
  if (typeof spec !== 'string' || !/^\d+\.\d+\.\d+$/.test(spec)) {
    throw new Error(`Template dependency ${name} must be pinned to an exact version, got ${spec}`);
  }
}

// Tiptap extensions encapsulated in the FlexiCMS packages: not declared by the
// template anymore, but the generated lockfile must resolve them at the exact
// version the template pins for @tiptap/core so the editor stack stays in lockstep.
const coordinatedDeps = [
  '@tiptap/starter-kit',
  '@tiptap/extension-heading',
  '@tiptap/extension-bubble-menu',
  '@tiptap/extension-drag-handle',
  '@tiptap/extension-placeholder',
];

console.log('[smoke-app] pnpm install (strict)');
run('pnpm', ['install'], { cwd: appDir, stdio: 'inherit' });

for (const name of pinnedDeps) {
  const installedPkgPath = path.join(appDir, 'node_modules', ...name.split('/'), 'package.json');
  const installedPkg = JSON.parse(fs.readFileSync(installedPkgPath, 'utf8'));
  const expected = appPkg.dependencies[name];
  if (installedPkg.version !== expected) {
    throw new Error(
      `Unexpected resolved version for ${name}: template pins ${expected}, installed ${installedPkg.version}`,
    );
  }
}
console.log(`[smoke-app] verified ${pinnedDeps.length} pinned dependencies match the template`);

const tiptapCoreVersion = appPkg.dependencies['@tiptap/core'];
const lockfile = fs.readFileSync(path.join(appDir, 'pnpm-lock.yaml'), 'utf8');
for (const name of coordinatedDeps) {
  const pattern = new RegExp(`^\\s+'${name.replace(/\//g, '\\/')}@([^']+)'(\\s*:|$)`, 'gm');
  const specs = [...lockfile.matchAll(pattern)].map((m) => m[1].split('(')[0]);
  if (specs.length === 0) {
    throw new Error(`Coordinated dependency ${name} is missing from the generated lockfile`);
  }
  for (const spec of specs) {
    if (spec !== tiptapCoreVersion) {
      throw new Error(
        `Coordinated dependency ${name} resolved at ${spec}, expected ${tiptapCoreVersion} (lockstep with @tiptap/core)`,
      );
    }
  }
}
console.log(`[smoke-app] verified ${coordinatedDeps.length} coordinated Tiptap extensions resolve in lockstep`);

console.log('[smoke-app] pnpm build');
run('pnpm', ['build'], { cwd: appDir, stdio: 'inherit' });

console.log('[smoke-app] pnpm flexicms generate:types');
run('pnpm', ['flexicms', 'generate:types'], { cwd: appDir, stdio: 'inherit' });
const generatedTypes = path.join(appDir, 'flexicms-types.ts');
if (!fs.existsSync(generatedTypes)) throw new Error('generate:types did not create flexicms-types.ts');

console.log('[smoke-app] pnpm flexicms migrate:status');
run('pnpm', ['flexicms', 'migrate:status'], { cwd: appDir, stdio: 'inherit' });

console.log('[smoke-app] pnpm db:migrate-timestamps');
run('pnpm', ['db:migrate-timestamps'], { cwd: appDir, stdio: 'inherit' });

// Dev server smoke: health endpoint + Admin login route + Admin assets.
const port = 4399;
let devStarted = false;

async function waitFor(url, timeoutMs = 90000) {
  const started = Date.now();
  let lastError;
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(url, { redirect: 'manual' });
      return res;
    } catch (error) {
      lastError = error;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  throw new Error(`Timeout waiting for ${url}: ${lastError?.message ?? 'unknown error'}`);
}

try {
  console.log('[smoke-app] pnpm exec astro dev --background');
  run('pnpm', ['exec', 'astro', 'dev', '--port', String(port), '--background'], {
    cwd: appDir,
    stdio: 'inherit',
  });
  devStarted = true;

  const health = await waitFor(`http://localhost:${port}/api/flexicms/health`);
  const healthBody = await health.text();
  if (health.status !== 200 || !healthBody.includes('"ok":true')) {
    throw new Error(`Unexpected health response: ${health.status} ${healthBody}`);
  }

  let admin = await fetch(`http://localhost:${port}/admin/login`, { redirect: 'manual' });
  let adminHtml = await admin.text();
  if (admin.status >= 300 && admin.status < 400 && admin.headers.get('location')) {
    const next = new URL(admin.headers.get('location'), `http://localhost:${port}`);
    admin = await fetch(next, { redirect: 'manual' });
    adminHtml = await admin.text();
  }
  if (admin.status !== 200 || !/<html/i.test(adminHtml)) {
    throw new Error(`Unexpected /admin/login response: ${admin.status}\n${adminHtml.slice(0, 2000)}`);
  }

  const adminAssets = fs
    .readdirSync(path.join(appDir, 'dist', 'client'), { recursive: true })
    .map((f) => String(f))
    .filter((f) => /\.(css|js)$/.test(f));
  if (adminAssets.length === 0) throw new Error('No client assets were generated in dist/client');
  if (!adminAssets.some((f) => /\.css$/.test(f))) throw new Error('No Admin CSS assets in dist/client');

  console.log(`[smoke-app] dev OK (health ${health.status}, admin ${admin.status}, ${adminAssets.length} client assets)`);
} catch (error) {
  if (devStarted) {
    const logs = run('pnpm', ['exec', 'astro', 'dev', 'logs'], {
      cwd: appDir,
      stdio: 'pipe',
      allowFailure: true,
    });
    console.error('[smoke-app] dev logs:\n' + `${logs.stdout ?? ''}${logs.stderr ?? ''}`.slice(-6000));
  }
  throw error;
} finally {
  if (devStarted) {
    run('pnpm', ['exec', 'astro', 'dev', 'stop'], { cwd: appDir, stdio: 'pipe', allowFailure: true });
  }
  const pgDrop = new Client({ connectionString: adminUrl });
  await pgDrop.connect();
  await pgDrop.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await pgDrop.end();
}

console.log('[smoke-app] Q4 OK');
console.log(`[smoke-app] project kept at ${appDir}`);
