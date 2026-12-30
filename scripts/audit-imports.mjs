#!/usr/bin/env node
/**
 * Q2: audits bare imports in package sources, emitted JS and public .d.ts files.
 * Every bare import must be declared in the importing package's manifest, except
 * Node builtins, self-references and the consumer-provided Vite virtual aliases.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { builtinModules } from 'node:module';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');
const require = createRequire(path.join(repoRoot, 'package.json'));
const ts = require('typescript');

export const PUBLISHABLE_PACKAGES = [
  'ai', 'ai-ui', 'astro', 'cli', 'core', 'db',
  'email-nodemailer', 'email-resend', 'json-tree-viewer',
  'live-preview', 'plugin-ai', 'plugin-stripe', 'richtext',
  'storage-s3', 'translations', 'upgrade', 'create-flexicms-app',
];

const BUILTINS = new Set([...builtinModules, ...builtinModules.map((m) => `node:${m}`)]);
const VIRTUAL_ALIASES = new Set(['@flexicms/config', '@flexicms/import-map']);
const SOURCE_EXT = /\.(ts|tsx|js|mjs|cjs)$/;
const SVELTE_ASTRO_EXT = /\.(svelte|astro)$/;
const TEST_FILE = /(\.(test|spec)\.[cm]?[jt]sx?$|(^|[\\/])test-setup\.ts$)/;

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules') continue;
      walk(full, out);
    } else out.push(full);
  }
  return out;
}

function packageNameOf(specifier) {
  if (specifier.startsWith('@')) {
    const parts = specifier.split('/');
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : specifier;
  }
  return specifier.split('/')[0];
}

function collectFromTsLike(filePath) {
  const text = fs.readFileSync(filePath, 'utf8');
  const sourceFile = ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true);
  const specs = [];
  const visit = (node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      specs.push(node.moduleSpecifier.text);
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      specs.push(node.moduleSpecifier.text);
    } else if (ts.isCallExpression(node) && node.arguments.length > 0) {
      const isDynamicImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
      const isRequire = ts.isIdentifier(node.expression) && node.expression.text === 'require';
      const arg = node.arguments[0];
      if ((isDynamicImport || isRequire) && ts.isStringLiteralLike(arg)) {
        specs.push(arg.text);
      }
    } else if (ts.isImportTypeNode(node)) {
      const arg = node.argument;
      if (ts.isLiteralTypeNode(arg) && ts.isStringLiteral(arg.literal)) specs.push(arg.literal.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return specs;
}

function collectFromSvelteOrAstro(filePath) {
  const text = fs.readFileSync(filePath, 'utf8');
  const specs = [];
  const patterns = [
    /(?:^|\n)\s*import\s+(?:type\s+)?(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g,
    /(?:^|\n)\s*export\s+(?:type\s+)?(?:\*|\{[^}]*\})\s+from\s+['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const re of patterns) {
    let m;
    while ((m = re.exec(text))) specs.push(m[1]);
  }
  return specs;
}

function collectImports(filePath) {
  if (SOURCE_EXT.test(filePath)) return collectFromTsLike(filePath);
  if (SVELTE_ASTRO_EXT.test(filePath)) return collectFromSvelteOrAstro(filePath);
  return [];
}

export function auditImports({ includeDist = true } = {}) {
  const failures = [];
  for (const dirName of PUBLISHABLE_PACKAGES) {
    const pkgDir = path.join(repoRoot, 'packages', dirName);
    const manifest = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
    const declared = new Set([
      ...Object.keys(manifest.dependencies ?? {}),
      ...Object.keys(manifest.peerDependencies ?? {}),
      ...Object.keys(manifest.optionalDependencies ?? {}),
    ]);
    const devOnly = new Set(Object.keys(manifest.devDependencies ?? {}));

    const files = [
      ...walk(path.join(pkgDir, 'src')),
      ...walk(path.join(pkgDir, 'scripts')),
    ].filter((file) => !TEST_FILE.test(file));
    if (includeDist && fs.existsSync(path.join(pkgDir, 'dist'))) {
      files.push(
        ...walk(path.join(pkgDir, 'dist')).filter(
          // The packaged consumer template has its own dependency tree.
          (file) => !path.relative(pkgDir, file).replace(/\\/g, '/').startsWith('dist/templates/'),
        ),
      );
    }

    const missing = new Map();
    for (const file of files) {
      if (!SOURCE_EXT.test(file) && !SVELTE_ASTRO_EXT.test(file)) continue;
      const specs = collectImports(file);
      for (const spec of specs) {
        if (!spec || spec.startsWith('.') || spec.startsWith('/') || spec.startsWith('#') || spec.startsWith('node:')) continue;
        if (spec.includes('${') || spec.startsWith('data:') || spec.startsWith('http')) continue;
        if (spec.startsWith('astro:') || spec.startsWith('virtual:')) continue;
        if (BUILTINS.has(spec) || VIRTUAL_ALIASES.has(spec)) continue;
        const name = packageNameOf(spec);
        if (name === manifest.name) continue;
        if (BUILTINS.has(name)) continue;
        if (!declared.has(name)) {
          const key = name;
          if (!missing.has(key)) missing.set(key, new Set());
          missing.get(key).add(path.relative(repoRoot, file));
        }
      }
    }
    for (const [name, where] of missing) {
      failures.push(
        `${manifest.name}: undeclared import "${name}" in ${[...where].slice(0, 6).join(', ')}` +
          (devOnly.has(name) ? ' (only present in devDependencies)' : ''),
      );
    }
  }
  return failures;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const failures = auditImports();
  if (failures.length) {
    console.error('Import audit failed:');
    for (const failure of failures) console.error(` - ${failure}`);
    process.exit(1);
  }
  console.log('Import audit OK: all bare imports are declared in their package manifests.');
}
