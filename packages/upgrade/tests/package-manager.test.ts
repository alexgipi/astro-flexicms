import { beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { detectPackageManager, installCommand } from '../src/package-manager';

/** S3 — detección del gestor (lockfile → packageManager → user agent) y allowlist. */

let dir: string;

beforeEach(async () => {
	dir = await mkdtemp(path.join(tmpdir(), 'flexicms-upgrade-pm-'));
});

async function writeProject(files: Record<string, string>): Promise<string> {
	for (const [name, contents] of Object.entries(files)) {
		await writeFile(path.join(dir, name), contents);
	}
	return dir;
}

describe('detectPackageManager (S3)', () => {
	it('detecta por lockfile con prioridad pnpm > yarn > bun > npm', async () => {
		expect((await writeProject({ 'pnpm-lock.yaml': '' })).length).toBeGreaterThan(0);
		expect(detectPackageManager(dir)).toEqual({ name: 'pnpm', reason: 'lockfile' });
		await rm(path.join(dir, 'pnpm-lock.yaml'));
		await writeFile(path.join(dir, 'yarn.lock'), '');
		expect(detectPackageManager(dir)).toEqual({ name: 'yarn', reason: 'lockfile' });
		await rm(path.join(dir, 'yarn.lock'));
		await writeFile(path.join(dir, 'bun.lockb'), '');
		expect(detectPackageManager(dir)).toEqual({ name: 'bun', reason: 'lockfile' });
		await rm(path.join(dir, 'bun.lockb'));
		await writeFile(path.join(dir, 'package-lock.json'), '');
		expect(detectPackageManager(dir)).toEqual({ name: 'npm', reason: 'lockfile' });
	});

	it('detecta por packageManager cuando no hay lockfile', async () => {
		await writeProject({ 'package.json': JSON.stringify({ name: 'x', packageManager: 'pnpm@11.1.3' }) });
		expect(detectPackageManager(dir)).toEqual({ name: 'pnpm', reason: 'packageManager' });
	});

	it('detecta por user agent (pnpm dlx / npx)', async () => {
		await writeProject({ 'package.json': JSON.stringify({ name: 'x' }) });
		expect(detectPackageManager(dir, { userAgent: 'pnpm/11.1.3 npm/? node/v22.23.4' })).toEqual({
			name: 'pnpm',
			reason: 'user-agent',
		});
		expect(detectPackageManager(dir, { userAgent: 'npm/10.0.0 node/v22.23.4' })).toEqual({
			name: 'npm',
			reason: 'user-agent',
		});
	});

	it('cae a npm por defecto', async () => {
		await writeProject({ 'package.json': JSON.stringify({ name: 'x' }) });
		expect(detectPackageManager(dir, { userAgent: '' })).toEqual({ name: 'npm', reason: 'default' });
	});
});

describe('installCommand (S3 allowlist)', () => {
	it('solo permite el comando fijo de cada gestor, sin flags del usuario', () => {
		expect(installCommand('pnpm')).toEqual(['pnpm', 'install']);
		expect(installCommand('npm')).toEqual(['npm', 'install', '--legacy-peer-deps']);
		expect(installCommand('yarn')).toEqual(['yarn']);
		expect(installCommand('bun')).toEqual(['bun', 'install']);
	});
});
