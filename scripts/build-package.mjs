#!/usr/bin/env node
/**
 * Build a single workspace package into dist/ (ESM + .d.ts + assets that Vite/Astro must process).
 * Run from the package directory: `node ../../scripts/build-package.mjs`
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');
const require = createRequire(path.join(repoRoot, 'package.json'));
const ts = require('typescript');

const pkgDir = process.cwd();
const pkgName = path.basename(pkgDir);
const pkg = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));

const MIXED_PACKAGES = new Set(['ai-ui', 'json-tree-viewer', 'richtext', 'astro', 'upgrade']);
const ASSET_EXTENSIONS = new Set([
  '.svelte', '.astro', '.css',
  '.md', '.json', '.svg', '.png', '.jpg', '.jpeg', '.gif', '.webp',
  '.woff', '.woff2', '.ttf', '.eot', '.ico', '.wasm', '.txt', '.html',
]);
const LEAVE_EXTENSIONS = [
  '.js', '.mjs', '.cjs', '.json', '.svelte', '.astro', '.css', '.md',
  '.svg', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.wasm', '.txt',
];

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules') continue;
      walk(full, out);
    } else {
      out.push(full);
    }
  }
  return out;
}

function isTestFile(file) {
  return /\.(test|spec)\.[cm]?[jt]sx?$/.test(file) || file.endsWith('test-setup.ts');
}

function cleanDist() {
  const dist = path.join(pkgDir, 'dist');
  fs.rmSync(dist, { recursive: true, force: true });
  for (const file of fs.readdirSync(pkgDir)) {
    if (file.endsWith('.tsbuildinfo')) fs.rmSync(path.join(pkgDir, file), { force: true });
  }
}

function compilerOptions(outDir, rootDir) {
  return {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    declaration: true,
    outDir,
    rootDir,
    skipLibCheck: true,
    esModuleInterop: true,
    allowSyntheticDefaultImports: true,
    resolveJsonModule: true,
    rewriteRelativeImportExtensions: true,
    jsx: ts.JsxEmit.Preserve,
    lib: ['lib.esnext.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
    types: ['node'],
    noEmitOnError: false,
    strict: true,
    declarationMap: false,
    sourceMap: false,
    removeComments: false,
    newLine: ts.NewLineKind.LineFeed,
  };
}

function compile(rootNames, outDir, rootDir) {
  if (rootNames.length === 0) return;
  const ambientRoots = [];
  const astroTypes = path.join(repoRoot, 'packages', 'astro', 'src', 'types.d.ts');
  if (fs.existsSync(astroTypes)) ambientRoots.push(astroTypes);
  const program = ts.createProgram([...rootNames, ...ambientRoots], compilerOptions(outDir, rootDir));
  const emitResult = program.emit();
  const diagnostics = ts
    .getPreEmitDiagnostics(program)
    .concat(emitResult.diagnostics)
    .filter((d) => d.category === ts.DiagnosticCategory.Error)
    .filter((d) => d.code !== 6059);
  if (diagnostics.length > 0) {
    const formatted = diagnostics
      .slice(0, 40)
      .map((d) => {
        const msg = ts.flattenDiagnosticMessageText(d.messageText, '\n');
        if (d.file && d.start !== undefined) {
          const pos = d.file.getLineAndCharacterOfPosition(d.start);
          return `${path.relative(repoRoot, d.file.fileName)}:${pos.line + 1}:${pos.character + 1} TS${d.code}: ${msg}`;
        }
        return `TS${d.code}: ${msg}`;
      })
      .join('\n');
    console.warn(`[build:${pkgName}] TypeScript diagnostics (emitted anyway):\n${formatted}`);
  }
  if (emitResult.emitSkipped) {
    throw new Error(`[build:${pkgName}] tsc emit skipped`);
  }
}

function resolveRelativeSpecifier(spec, fromDistFile, isDts) {
  const [pathnamePart, suffix = ''] = splitSuffix(spec);
  const dir = path.dirname(fromDistFile);
  const target = path.resolve(dir, pathnamePart);
  const candidatesFor = (base) => {
    const candidates = [];
    if (base.endsWith('.ts') || base.endsWith('.tsx')) {
      candidates.push(base.replace(/\.(ts|tsx)$/, '.js'));
    } else if (base.endsWith('.mts')) {
      candidates.push(base.replace(/\.mts$/, '.mjs'));
    } else if (base.endsWith('.cts')) {
      candidates.push(base.replace(/\.cts$/, '.cjs'));
    } else if (base.endsWith('.svelte') || base.endsWith('.astro')) {
      // Runes TS modules (`Foo.svelte.ts` -> `Foo.svelte.js`) emit an adjacent .js file;
      // real Svelte/Astro components stay as source for Vite/Astro to compile.
      if (isDts) {
        if (fs.existsSync(base + '.d.ts') || fs.existsSync(base + '.js') || fs.existsSync(base)) {
          return [base + '.js'];
        }
        return [base];
      }
      if (fs.existsSync(base + '.js')) return [base + '.js'];
      return [base];
    } else if (LEAVE_EXTENSIONS.some((ext) => base.endsWith(ext))) {
      return [base];
    } else {
      for (const ext of ['.js', '.mjs', '.cjs', '.json', '.svelte', '.astro', '.css']) {
        candidates.push(base + ext);
      }
      candidates.push(path.join(base, 'index.js'));
      for (const ext of ['.svelte', '.astro', '.css']) {
        candidates.push(path.join(base, 'index' + ext));
      }
    }
    return candidates;
  };
  const candidates = candidatesFor(target);
  for (const candidate of candidates) {
    const exists = fs.existsSync(candidate) && fs.statSync(candidate).isFile();
    // Declaration files may import `./Foo.svelte.js` while only `Foo.svelte.d.ts` is shipped.
    const dtsStub =
      isDts &&
      /\.(svelte|astro)\.js$/.test(candidate) &&
      fs.existsSync(candidate.replace(/\.js$/, '.d.ts'));
    if (exists || dtsStub) {
      let rel = path.relative(dir, candidate).replace(/\\/g, '/');
      if (!rel.startsWith('.')) rel = './' + rel;
      return rel + suffix;
    }
  }
  if (pathnamePart.endsWith('.ts') || pathnamePart.endsWith('.tsx')) {
    return pathnamePart.replace(/\.(ts|tsx)$/, '.js') + suffix;
  }
  return spec;
}

function splitSuffix(spec) {
  const idx = spec.search(/[?#]/);
  if (idx === -1) return [spec, ''];
  return [spec.slice(0, idx), spec.slice(idx)];
}

function rewriteSpecifiersInCode(code, filePath, isDts) {
  const isRelative = (s) => s.startsWith('./') || s.startsWith('../');
  let out = code;

  // Static import/export ... from '...'
  out = out.replace(/(\bfrom\s*['"])(\.{1,2}\/[^'"]+)(['"])/g, (m, pre, spec, post) => {
    if (!isRelative(spec)) return m;
    return pre + resolveRelativeSpecifier(spec, filePath, isDts) + post;
  });
  // Side-effect import '...'
  out = out.replace(/(\bimport\s*['"])(\.{1,2}\/[^'"]+)(['"])/g, (m, pre, spec, post) => {
    if (!isRelative(spec)) return m;
    return pre + resolveRelativeSpecifier(spec, filePath, isDts) + post;
  });
  // Dynamic import('...')
  out = out.replace(/(\bimport\s*\(\s*['"])(\.{1,2}\/[^'"]+)(['"]\s*\))/g, (m, pre, spec, post) => {
    if (!isRelative(spec)) return m;
    return pre + resolveRelativeSpecifier(spec, filePath, isDts) + post;
  });
  // new URL('./file.ts', import.meta.url)
  out = out.replace(/(new\s+URL\s*\(\s*['"])(\.{1,2}\/[^'"]+)(['"]\s*,\s*import\.meta\.url)/g, (m, pre, spec, post) => {
    if (!isRelative(spec)) return m;
    if (/\.(ts|tsx)$/.test(spec)) {
      return pre + spec.replace(/\.(ts|tsx)$/, '.js') + post;
    }
    return m;
  });
  // Relative string paths ending in .ts (e.g. injected Astro route entrypoints) when a compiled .js exists.
  if (!isDts) {
    out = out.replace(/(['"])(\.{1,2}\/[^'"]+?)\.(ts|tsx)(['"])/g, (m, pre, spec, _ext, post) => {
      const candidate = path.resolve(path.dirname(filePath), spec + '.js');
      if (fs.existsSync(candidate)) return pre + spec + '.js' + post;
      return m;
    });
  }
  return out;
}

function postprocessDist() {
  const dist = path.join(pkgDir, 'dist');
  for (const file of walk(dist)) {
    if (!/\.(js|mjs|cjs|d\.ts)$/.test(file)) continue;
    const isDts = file.endsWith('.d.ts');
    const source = fs.readFileSync(file, 'utf8');
    const next = rewriteSpecifiersInCode(source, file, isDts);
    if (next !== source) fs.writeFileSync(file, next);
  }
}

function copyAssets() {
  const srcDir = path.join(pkgDir, 'src');
  const distDir = path.join(pkgDir, 'dist');
  for (const file of walk(srcDir)) {
    const rel = path.relative(srcDir, file);
    const ext = path.extname(file);
    if (!ASSET_EXTENSIONS.has(ext)) continue;
    if (isTestFile(file)) continue;
    const dest = path.join(distDir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    let content = fs.readFileSync(file);
    if (ext === '.svelte' || ext === '.astro') {
      // Only rewrite explicit .ts specifiers; Vite resolves extensionless imports to the emitted .js.
      const text = content.toString('utf8').replace(
        /([\s'"])(\.{1,2}\/[^'"\s?]+)\.(ts|tsx)(?=['"?\s)])/g,
        (m, pre, spec) => pre + spec + '.js',
      );
      content = Buffer.from(text, 'utf8');
    }
    fs.writeFileSync(dest, content);
  }
}

function buildTypedPackage() {
  const srcDir = path.join(pkgDir, 'src');
  const distDir = path.join(pkgDir, 'dist');
  const rootNames = walk(srcDir).filter(
    (f) => /\.tsx?$/.test(f) && !f.endsWith('.d.ts') && !isTestFile(f),
  );
  compile(rootNames, distDir, srcDir);

  if (MIXED_PACKAGES.has(pkgName)) copyAssets();

  if (pkgName === 'astro') {
    // Ambient declarations referenced from index.js/index.d.ts (App.Locals + virtual Vite modules).
    for (const name of ['types.d.ts', 'virtual-modules.d.ts']) {
      const src = path.join(srcDir, name);
      if (fs.existsSync(src)) fs.copyFileSync(src, path.join(distDir, name));
    }
  }

  // Stub declarations for Svelte/Astro component assets so `.svelte.js`/`.astro.js`
  // imports in emitted .d.ts resolve under NodeNext/Bundler (real runes-module
  // declarations emitted by tsc are preserved).
  if (MIXED_PACKAGES.has(pkgName)) {
    for (const file of walk(distDir)) {
      if (!/\.(svelte|astro)$/.test(file)) continue;
      const dts = file + '.d.ts';
      if (fs.existsSync(dts)) continue;
      fs.writeFileSync(dts, 'declare const component: any;\nexport default component;\n');
    }
  }

  if (pkgName === 'core') {
    // Public helper script: bundle-only imports of the already emitted modules.
    const scriptSource = fs
      .readFileSync(path.join(pkgDir, 'scripts', 'generate-import-map.ts'), 'utf8')
      .replace(/(['"])\.\.\/src\//g, '$1../');
    const transpiled = ts.transpileModule(scriptSource, {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext,
      },
      fileName: 'generate-import-map.ts',
    });
    const outFile = path.join(distDir, 'scripts', 'generate-import-map.js');
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, transpiled.outputText);
    fs.writeFileSync(
      path.join(distDir, 'scripts', 'generate-import-map.d.ts'),
      'export {};\n',
    );
  }

  if (pkgName === 'db') {
    const scriptsDir = path.join(pkgDir, 'scripts');
    const scriptRoots = walk(scriptsDir).filter(
      (f) => /\.tsx?$/.test(f) && !f.endsWith('.d.ts') && !isTestFile(f),
    );
    for (const file of scriptRoots) {
      const rel = path.relative(scriptsDir, file).replace(/\.(ts|tsx)$/, '.js');
      const outFile = path.join(distDir, 'scripts', rel);
      fs.mkdirSync(path.dirname(outFile), { recursive: true });
      const source = fs.readFileSync(file, 'utf8');
      const result = ts.transpileModule(source, {
        compilerOptions: {
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.ESNext,
          rewriteRelativeImportExtensions: true,
        },
        fileName: file,
      });
      fs.writeFileSync(outFile, result.outputText);
    }
  }

  postprocessDist();
}

function runPackageScript(script) {
  const { spawnSync } = require('node:child_process');
  const result = spawnSync(
    process.platform === 'win32' ? 'cmd.exe' : 'pnpm',
    process.platform === 'win32' ? ['/c', 'pnpm', script] : [script],
    { cwd: pkgDir, stdio: 'inherit' },
  );
  if (result.status !== 0) throw new Error(`[build:${pkgName}] pnpm ${script} failed`);
}

function buildTranslations() {
  runPackageScript('build');
}

function buildCreateApp() {
  runPackageScript('build');
}

const started = Date.now();
console.log(`[build:${pkgName}] starting`);
cleanDist();
if (pkgName === 'translations') {
  buildTranslations();
} else if (pkgName === 'create-flexicms-app') {
  buildCreateApp();
} else {
  buildTypedPackage();
}
console.log(`[build:${pkgName}] done in ${Date.now() - started}ms`);
