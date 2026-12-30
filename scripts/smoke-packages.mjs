#!/usr/bin/env node
/**
 * Q3: Node import + TypeScript resolution smoke test against packed tarballs
 * installed in an isolated project with pnpm (strict, no hoisting from the monorepo).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { packPackage, repoRoot, run } from './lib/packages.mjs';

const require = createRequire(path.join(repoRoot, 'package.json'));
const tscBin = require.resolve('typescript/bin/tsc');

const dirs = [
  'translations', 'email-nodemailer', 'email-resend', 'storage-s3', 'richtext',
  'live-preview', 'json-tree-viewer', 'ai', 'ai-ui', 'plugin-ai', 'plugin-stripe',
  'core', 'db', 'astro', 'cli', 'upgrade', 'create-flexicms-app',
];

const tarballDir = process.env.SMOKE_TARBALL_DIR ?? path.join(os.tmpdir(), 'flexicms-validate');
fs.mkdirSync(tarballDir, { recursive: true });

const tarballs = {};
for (const dir of dirs) {
  const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'packages', dir, 'package.json'), 'utf8'));
  const file = path.join(tarballDir, `${pkg.name.replace(/^@/, '').replace(/\//g, '-')}-${pkg.version}.tgz`);
  if (!fs.existsSync(file)) {
    run('node', ['scripts/build-packages.mjs', dir], { cwd: repoRoot });
    const packed = packPackage(dir, { outDir: tarballDir });
    tarballs[dir] = packed.tgz;
    packed.cleanup();
  } else {
    tarballs[dir] = file;
  }
}

const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flexicms-smoke-'));
const fileSpecs = dirs.map((dir) => `file:${path.resolve(tarballs[dir]).replace(/\\/g, '/')}`);
fs.writeFileSync(
  path.join(projectDir, 'package.json'),
  JSON.stringify(
    {
      name: 'flexicms-smoke-consumer',
      private: true,
      type: 'module',
      dependencies: Object.fromEntries(dirs.map((dir, i) => {
        const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'packages', dir, 'package.json'), 'utf8'));
        return [pkg.name, fileSpecs[i]];
      })),
      devDependencies: { '@types/node': '^26.4.1' },
    },
    null,
    2,
  ) + '\n',
);
// pnpm v11 workspace settings: redirect every transitive @flexicms/* dependency to its local tarball.
fs.writeFileSync(path.join(projectDir, 'pnpm-workspace.yaml'), 'allowBuilds:\n  esbuild: true\n  sharp: true\noverrides:\n' +
  dirs.map((dir, i) => {
    const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'packages', dir, 'package.json'), 'utf8'));
    return `  '${pkg.name}': '${fileSpecs[i]}'`;
  }).join('\n') + '\n');

console.log(`[smoke] installing 17 tarballs into ${projectDir}`);
run('pnpm', ['install'], { cwd: projectDir, stdio: 'inherit' });

// --- Node imports of applicable server entrypoints ---
const nodeEntries = [];
for (const dir of dirs) {
  const repoManifest = JSON.parse(fs.readFileSync(path.join(repoRoot, 'packages', dir, 'package.json'), 'utf8'));
  const name = repoManifest.name;
  const manifest = JSON.parse(fs.readFileSync(path.join(projectDir, 'node_modules', ...name.split('/'), 'package.json'), 'utf8'));
  if (['ai-ui', 'json-tree-viewer', 'astro'].includes(dir)) continue;
  if (dir === 'richtext') {
    nodeEntries.push(`${name}/server`);
    continue;
  }
  if (dir === 'cli') {
    nodeEntries.push(name);
    continue;
  }
  if (dir === 'live-preview') {
    nodeEntries.push(name);
    continue;
  }
  if (dir === 'create-flexicms-app') {
    nodeEntries.push(name);
    continue;
  }
  for (const key of Object.keys(manifest.exports ?? {})) {
    if (key === './package.json' || key.includes('*') || key === './scripts/generate-import-map') continue;
    const value = manifest.exports[key];
    const target = typeof value === 'string' ? value : value.import ?? value.default;
    if (typeof target !== 'string' || !target.endsWith('.js')) continue;
    nodeEntries.push(key === '.' ? name : `${name}/${key.slice(2)}`);
  }
}
const importScript = [
  ...nodeEntries.map((spec, i) => `try { await import(${JSON.stringify(spec)}); } catch (e) { console.error('IMPORT FAIL', ${JSON.stringify(spec)}, e && e.message ? e.message : e); failures.push(${JSON.stringify(spec)}); }`),
].join('\n');
fs.writeFileSync(
  path.join(projectDir, 'smoke-imports.mjs'),
  `const failures = [];\n${importScript}\nif (failures.length) { console.error('Failed imports:', failures); process.exit(1); }\nconsole.log('Node imports OK:', ${nodeEntries.length}, 'entrypoints');\n`,
);
console.log(`[smoke] importing ${nodeEntries.length} Node entrypoints`);
run(process.execPath, ['smoke-imports.mjs'], { cwd: projectDir, stdio: 'inherit' });

// --- TypeScript consumer resolution (NodeNext + Bundler) ---
const typeSpecifiers = [];
for (const dir of dirs) {
  const repoManifest = JSON.parse(fs.readFileSync(path.join(repoRoot, 'packages', dir, 'package.json'), 'utf8'));
  const name = repoManifest.name;
  const manifest = JSON.parse(fs.readFileSync(path.join(projectDir, 'node_modules', ...name.split('/'), 'package.json'), 'utf8'));
  for (const key of Object.keys(manifest.exports ?? {})) {
    if (key === './package.json' || key.includes('*')) continue;
    const value = manifest.exports[key];
    if (typeof value === 'string') {
      if (!/\.(css|astro)$/.test(value)) typeSpecifiers.push(key === '.' ? name : `${name}/${key.slice(2)}`);
      continue;
    }
    const typesTarget = value.types;
    if (!typesTarget) continue;
    if (/\.(css|astro)$/.test(typesTarget)) continue;
    typeSpecifiers.push(key === '.' ? name : `${name}/${key.slice(2)}`);
  }
  // A wildcard locale import for translations.
  if (dir === 'translations') typeSpecifiers.push(`${name}/languages/en`);
}
const lines = typeSpecifiers.map((spec, i) => `import type * as m${i} from ${JSON.stringify(spec)};`);
fs.writeFileSync(path.join(projectDir, 'consumer.ts'), lines.join('\n') + '\n');

const configs = {
  nodenext: {
    compilerOptions: {
      target: 'ES2022',
      module: 'NodeNext',
      moduleResolution: 'NodeNext',
      strict: true,
      skipLibCheck: true,
      noEmit: true,
      types: ['node'],
    },
    include: ['consumer.ts'],
  },
  bundler: {
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'Bundler',
      strict: true,
      skipLibCheck: true,
      noEmit: true,
      types: ['node'],
    },
    include: ['consumer.ts'],
  },
};
for (const [name, config] of Object.entries(configs)) {
  const cfgPath = path.join(projectDir, `tsconfig.${name}.json`);
  fs.writeFileSync(cfgPath, JSON.stringify(config, null, 2));
  console.log(`[smoke] tsc --noEmit (${name})`);
  run(process.execPath, [tscBin, '-p', cfgPath], { cwd: projectDir, stdio: 'inherit' });
}
console.log(`[smoke] Q3 OK (${nodeEntries.length} Node imports, ${typeSpecifiers.length} TS entrypoints, NodeNext + Bundler)`);
console.log(`[smoke] project kept at ${projectDir}`);
