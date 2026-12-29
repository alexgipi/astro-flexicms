#!/usr/bin/env node
/**
 * Q1/Q3-adjacent packaging gate: packs all 16 publishable packages (clean publish manifest),
 * validates the tarball contents/manifests/relative imports, and runs publint + attw.
 * Usage: node scripts/validate-packages.mjs [package-dir ...]
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import {
  PUBLISHABLE_PACKAGES,
  packPackage,
  readTarballEntries,
  repoRoot,
  run,
} from './lib/packages.mjs';
import { auditImports } from './audit-imports.mjs';

const require = createRequire(path.join(repoRoot, 'package.json'));
const ts = require('typescript');

const args = process.argv.slice(2);
const only = args.filter((arg) => !arg.startsWith('--'));
const targets = only.length ? only : PUBLISHABLE_PACKAGES;

const CANONICAL_REPO = 'https://github.com/alexgipi/astro-flexicms.git';
const ALLOWED_NON_DIST = /^(package\.json|README(\.md)?|LICENSE(\.md)?|bin\/.+)$/;

// Lockstep: every publishable package must share the same semver version.
const sourceVersions = PUBLISHABLE_PACKAGES.map((dirName) => {
  const manifestPath = path.join(repoRoot, 'packages', dirName, 'package.json');
  return JSON.parse(fs.readFileSync(manifestPath, 'utf8')).version;
});
const uniqueVersions = [...new Set(sourceVersions)];
if (uniqueVersions.length !== 1) {
  console.error(`Lockstep version violated across publishable packages: ${uniqueVersions.join(', ')}`);
  process.exit(1);
}
const rootManifest = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
const expectedNodeEngine = rootManifest.engines?.node;
if (!expectedNodeEngine) {
  console.error('Root package.json must declare engines.node');
  process.exit(1);
}
const expectedVersion = uniqueVersions[0];
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(expectedVersion)) {
  console.error(`Invalid publishable package version: ${expectedVersion}`);
  process.exit(1);
}

function fail(list, message) {
  list.push(message);
}

function checkManifest(dirName, manifest, entries, extractedDir, errors) {
  const required = [
    'name', 'version', 'description', 'license', 'author', 'repository', 'homepage',
    'bugs', 'keywords', 'engines', 'type', 'files',
  ];
  for (const field of required) {
    if (manifest[field] === undefined) fail(errors, `missing manifest field "${field}"`);
  }
  if (manifest.private) fail(errors, 'manifest is private');
  if (manifest.version !== expectedVersion) {
    fail(errors, `unexpected version ${manifest.version} (expected lockstep version ${expectedVersion})`);
  }
  if (manifest.license !== 'MIT') fail(errors, `license must be MIT`);
  if (manifest.type !== 'module') fail(errors, `type must be module`);
  if (!manifest.engines || manifest.engines.node !== expectedNodeEngine) {
    fail(errors, `engines.node must be ${expectedNodeEngine}`);
  }
  if (!Array.isArray(manifest.files) || !manifest.files.includes('dist')) fail(errors, 'files must include dist');
  if (manifest.repository?.url !== CANONICAL_REPO) fail(errors, `repository.url must be ${CANONICAL_REPO}`);
  if (manifest.repository?.directory !== `packages/${dirName}`) {
    fail(errors, `repository.directory must be packages/${dirName}`);
  }
  if (!manifest.bugs?.url) fail(errors, 'bugs.url missing');
  if (!Array.isArray(manifest.keywords) || manifest.keywords.length === 0) fail(errors, 'keywords missing');
  if (manifest.name.startsWith('@flexicms/') && manifest.publishConfig?.access !== 'public') {
    fail(errors, 'publishConfig.access must be public');
  }
  if (JSON.stringify(manifest).includes('workspace:')) fail(errors, 'manifest still contains workspace:');
  if (manifest.scripts) fail(errors, 'published manifest should not expose scripts');

  // Tarball file allowlist / forbidden artifacts.
  for (const entry of entries) {
    if (!entry.startsWith('package/')) {
      fail(errors, `tarball entry outside package/: ${entry}`);
      continue;
    }
    const rel = entry.slice('package/'.length);
    if (!rel || rel.endsWith('/')) continue;
    if (!rel.startsWith('dist/') && !ALLOWED_NON_DIST.test(rel)) {
      fail(errors, `unexpected top-level tarball file: ${rel}`);
    }
    if (/(^|\/)(node_modules|\.astro|\.git)(\/|$)/.test(rel)) {
      fail(errors, `forbidden path in tarball: ${rel}`);
    }
    if (/(^|\/)uploads\//.test(rel) && !rel.startsWith('dist/uploads/')) {
      fail(errors, `forbidden path in tarball: ${rel}`);
    }
    if (/\.tsbuildinfo$/.test(rel)) fail(errors, `tsbuildinfo in tarball: ${rel}`);
    if (/\.(test|spec)\.[cm]?[jt]sx?$/.test(rel)) fail(errors, `test file in tarball: ${rel}`);
    if (/(^|\/)\.env/.test(rel) && !rel.endsWith('.env.example')) {
      fail(errors, `secret/env file in tarball: ${rel}`);
    }
    // The consumer starter template ships source by design; validate its shape separately.
    if (rel.startsWith('dist/templates/')) {
      if (/(^|\/)(node_modules|uploads|\.astro|\.git|dist)(\/|$)/.test(rel.replace(/^dist\/templates\/[^/]+\//, ''))) {
        fail(errors, `generated/local file in packaged template: ${rel}`);
      }
      continue;
    }
    if (/(^|\/)src\//.test(rel)) fail(errors, `source directory in tarball: ${rel}`);
    if (/\.ts$/.test(rel) && !rel.endsWith('.d.ts')) fail(errors, `uncompiled TypeScript in tarball: ${rel}`);
  }

  if (dirName === 'create-flexicms-app') {
    if (entries.some((e) => e.startsWith('package/dist/templates/'))) {
      fail(errors, 'templates must not be bundled in create-flexicms-app (downloaded from GitHub)');
    }
    const downloader = entries.find((e) => e === 'package/dist/lib/download-template.js');
    if (!downloader) fail(errors, 'template downloader missing from create-flexicms-app tarball');
    const bin = entries.find((e) => e === 'package/bin/cli.js');
    if (!bin) fail(errors, 'bin/cli.js missing from create-flexicms-app tarball');
  }

  // All exported targets exist and point to dist / allowed package.json.
  const allPackageFiles = entries
    .filter((e) => e.startsWith('package/') && !e.endsWith('/'))
    .map((e) => e.slice('package/'.length));

  const targetExists = (target, key) => {
    if (typeof target !== 'string') return false;
    if (target === './package.json') return true;
    if (!target.startsWith('./dist/') && !target.startsWith('./bin/')) return false;
    if (target.includes('*')) {
      const pattern = '^' + target.replace(/^\.\//, '').replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$';
      const re = new RegExp(pattern);
      const matched = allPackageFiles.some((f) => re.test(f));
      if (!matched) fail(errors, `export "${key}" wildcard target matches no files: ${target}`);
      return matched;
    }
    const rel = target.replace(/^\.\//, '');
    const exists = fs.existsSync(path.join(extractedDir, rel));
    if (!exists) fail(errors, `export "${key}" target missing in tarball: ${target}`);
    return exists;
  };

  const checkConditional = (value, key) => {
    if (typeof value === 'string') {
      targetExists(value, key);
      if (/\.(ts|tsx)$/.test(value) && !value.endsWith('.d.ts')) {
        fail(errors, `export "${key}" points to source TypeScript: ${value}`);
      }
      return;
    }
    if (!value || typeof value !== 'object') return;
    const keys = Object.keys(value);
    if (keys.includes('types') && keys[0] !== 'types') {
      fail(errors, `export "${key}" conditions must list "types" first (got ${keys.join(', ')})`);
    }
    for (const cond of keys) {
      if (cond === 'types' && typeof value[cond] === 'string' && keys.includes('import')) {
        if (!value[cond].endsWith('.d.ts') && !value[cond].includes('*')) {
          fail(errors, `export "${key}" types target should be .d.ts: ${value[cond]}`);
        }
      }
      targetExists(value[cond], `${key}:${cond}`);
    }
    if (keys !== undefined && keys.length > 0 && !keys.includes('default') && !keys.includes('import') && !value.includes?.('.')) {
      // assets wildcard entries are fine; JS entries must have import/default
    }
  };

  if (manifest.main) {
    targetExists(manifest.main, 'main');
    if (!manifest.main.endsWith('.js')) fail(errors, `main must point to .js: ${manifest.main}`);
  }
  if (manifest.types) {
    targetExists(manifest.types, 'types');
    if (!manifest.types.endsWith('.d.ts')) fail(errors, `types must point to .d.ts: ${manifest.types}`);
  }
  if (manifest.bin) {
    for (const [bin, target] of Object.entries(manifest.bin)) {
      if (!targetExists(target, `bin:${bin}`)) continue;
    }
  }
  for (const [key, value] of Object.entries(manifest.exports ?? {})) {
    if (key === './package.json') continue;
    checkConditional(value, key);
  }
}

function checkRelativeImports(extractedDir, entries, errors) {
  const files = entries
    .filter((e) => e.startsWith('package/dist/') && !e.startsWith('package/dist/templates/'))
    .map((e) => e.slice('package/'.length));
  for (const rel of files) {
    if (!/\.(js|mjs|cjs)$/.test(rel)) continue;
    const file = path.join(extractedDir, rel);
    const text = fs.readFileSync(file, 'utf8');
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const fromName = rel;
    const visit = (node) => {
      let spec = null;
      let kind = null;
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
        spec = node.moduleSpecifier.text;
        kind = 'import';
      } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        spec = node.moduleSpecifier.text;
        kind = 'export';
      } else if (
        ts.isCallExpression(node) &&
        node.expression.kind === ts.SyntaxKind.ImportKeyword &&
        node.arguments.length > 0 &&
        ts.isStringLiteralLike(node.arguments[0])
      ) {
        spec = node.arguments[0].text;
        kind = 'dynamic import';
      } else if (
        ts.isNewExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'URL' &&
        node.arguments?.length >= 1 &&
        ts.isStringLiteral(node.arguments[0])
      ) {
        spec = node.arguments[0].text;
        kind = 'URL';
      }
      if (spec && (spec.startsWith('./') || spec.startsWith('../'))) {
        const clean = spec.split(/[?#]/)[0];
        if (/\.(ts|tsx)$/.test(clean) && !clean.endsWith('.d.ts')) {
          fail(errors, `${fromName}: ${kind} references uncompiled TypeScript "${spec}"`);
        } else if (!path.extname(clean) && kind !== 'URL') {
          fail(errors, `${fromName}: ${kind} has extensionless relative specifier "${spec}"`);
        } else if (kind !== 'URL') {
          const target = path.resolve(path.dirname(file), clean);
          if (!fs.existsSync(target)) fail(errors, `${fromName}: ${kind} target missing "${spec}"`);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }

  for (const rel of files) {
    if (!/\.d\.ts$/.test(rel)) continue;
    const file = path.join(extractedDir, rel);
    const text = fs.readFileSync(file, 'utf8');
    if (text.includes('.tsbuildinfo')) fail(errors, `${rel}: references tsbuildinfo`);
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const specs = [];
    const visit = (node) => {
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) specs.push(node.moduleSpecifier.text);
      else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) specs.push(node.moduleSpecifier.text);
      else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) {
        specs.push(node.argument.literal.text);
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
    for (const spec of specs) {
      if (!spec.startsWith('./') && !spec.startsWith('../')) continue;
      const clean = spec.split(/[?#]/)[0];
      const target = path.resolve(path.dirname(file), clean);
      if (!fs.existsSync(target)) {
        const tsTarget = target.replace(/\.js$/, '.d.ts');
        const assetOk = /\.(svelte|astro|css)$/.test(clean);
        if (!(assetOk && fs.existsSync(target)) && !fs.existsSync(tsTarget)) {
          fail(errors, `${rel}: declaration relative import missing "${spec}"`);
        }
      }
    }
  }
}

function runGate(label, command, args) {
  const result = run(command, args, { stdio: 'pipe', allowFailure: true });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  return { label, status: result.status, output };
}

const allFailures = [];
const outDir = path.join(os.tmpdir(), 'flexicms-validate');
fs.mkdirSync(outDir, { recursive: true });

for (const dirName of targets) {
  const errors = [];
  let packed;
  try {
    packed = packPackage(dirName, { outDir });
  } catch (error) {
    console.error(`✗ ${dirName}: pack failed: ${error.message}`);
    allFailures.push(`${dirName}: pack failed`);
    continue;
  }
  const { manifest, tgz, extractDir } = packed;
  const entries = readTarballEntries(tgz);
  checkManifest(dirName, manifest, entries, extractDir, errors);
  checkRelativeImports(extractDir, entries, errors);

  const publint = runGate('publint', 'pnpm', ['exec', 'publint', tgz]);
  if (publint.status !== 0) {
    fail(errors, `publint failed:\n${publint.output.trim()}`);
  }

  // attw checks JS/TS entrypoints; non-JS asset exports (e.g. CSS) are excluded.
  const assetEntrypoints = Object.entries(manifest.exports ?? {})
    .filter(([key, value]) => {
      if (key === './package.json') return false;
      const targets = [];
      const visit = (v) => {
        if (typeof v === 'string') targets.push(v);
        else if (v && typeof v === 'object') Object.values(v).forEach(visit);
      };
      visit(value);
      return targets.length > 0 && targets.every((t) => /\.(css|astro)$/.test(t));
    })
    .map(([key]) => key);
  const attwArgs = ['exec', 'attw', tgz, '--profile', 'esm-only'];
  if (assetEntrypoints.length) attwArgs.push('--exclude-entrypoints', ...assetEntrypoints);
  const attw = runGate('attw', 'pnpm', attwArgs);
  if (attw.status !== 0) {
    fail(errors, `attw failed:\n${attw.output.trim()}`);
  }

  packed.cleanup();
  if (errors.length) {
    console.error(`✗ ${dirName} (${manifest.name}@${manifest.version})`);
    for (const error of errors) console.error(`  - ${error}`);
    allFailures.push(`${dirName}: ${errors.length} error(s)`);
  } else {
    console.log(`✓ ${dirName} (${manifest.name}@${manifest.version})`);
  }
}

// Q2 import/dependency audit is part of the gate.
const importFailures = auditImports();
for (const failure of importFailures) {
  console.error(`✗ import audit: ${failure}`);
  allFailures.push(failure);
}

if (allFailures.length) {
  console.error(`\nPackage validation failed (${allFailures.length} issue(s)).`);
  process.exit(1);
}
console.log('\nPackage validation OK (manifest, tarball, imports, publint, attw).');
