import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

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

export function run(command, args = [], options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? repoRoot,
    stdio: options.stdio ?? 'inherit',
    encoding: 'utf8',
    shell: process.platform === 'win32',
    env: { ...process.env, ...(options.env ?? {}) },
  });
  if (result.status !== 0 && !options.allowFailure) {
    throw new Error(`Command failed (${result.status}): ${command} ${args.join(' ')}`);
  }
  return result;
}

export function packPackage(dirName, options = {}) {
  const pkgDir = path.join(repoRoot, 'packages', dirName);
  const pkg = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), `flexicms-pack-${dirName}-`));
  const rawDir = path.join(workDir, 'raw');
  const extractDir = path.join(workDir, 'extract');
  fs.mkdirSync(rawDir, { recursive: true });
  fs.mkdirSync(extractDir, { recursive: true });

  const packArgs = ['pack', '--pack-destination', rawDir];
  run('pnpm', packArgs, { cwd: pkgDir, stdio: options.stdio ?? 'pipe' });

  const rawTgz = fs
    .readdirSync(rawDir)
    .find((file) => file.endsWith('.tgz'));
  if (!rawTgz) throw new Error(`pnpm pack did not create a tarball for ${pkg.name}`);
  const rawPath = path.join(rawDir, rawTgz);

  run('tar', ['-xzf', rawPath, '-C', extractDir], { stdio: 'pipe' });
  const packageDir = path.join(extractDir, 'package');
  const manifestPath = path.join(packageDir, 'package.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  // Publish manifest cleanup: no workspace build scripts or dev-only tooling exposed to consumers.
  delete manifest.scripts;
  delete manifest.devDependencies;
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');

  for (const entry of ['bin']) {
    if (manifest.bin) {
      for (const target of Object.values(manifest.bin)) {
        const file = path.join(packageDir, String(target).replace(/^\.\//, ''));
        if (fs.existsSync(file)) {
          try {
            fs.chmodSync(file, 0o755);
          } catch {
            /* best effort on Windows */
          }
        }
      }
    }
  }

  const cleanDir = options.outDir ?? path.join(repoRoot, '.packages');
  fs.mkdirSync(cleanDir, { recursive: true });
  const cleanName = `${pkg.name.replace(/^@/, '').replace(/\//g, '-')}-${pkg.version}.tgz`;
  const cleanPath = path.join(cleanDir, cleanName);
  fs.rmSync(cleanPath, { force: true });
  run('tar', ['-czf', cleanPath, '-C', extractDir, 'package'], { stdio: 'pipe' });

  return {
    dirName,
    pkgDir,
    sourceManifest: pkg,
    workDir,
    rawPath,
    tgz: cleanPath,
    extractDir: packageDir,
    manifest,
    cleanup() {
      fs.rmSync(workDir, { recursive: true, force: true });
    },
  };
}

export function readTarballEntries(tgz) {
  const result = run('tar', ['-tzf', tgz], { stdio: 'pipe' });
  return String(result.stdout)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}
