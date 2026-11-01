type Plugin = any;
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const require = createRequire(import.meta.url);

function resolveScript(root: string): string {
	try {
		const pkgJson = require.resolve('@flexicms/core/package.json', { paths: [root] });
		return path.join(path.dirname(pkgJson), 'scripts', 'generate-import-map.ts');
	} catch {
		// Fallback for the monorepo workspace during development.
		return path.join(root, 'packages', 'core', 'scripts', 'generate-import-map.ts');
	}
}

function runScript(scriptPath: string, root: string): void {
	try {
		if (process.platform === 'win32') {
			execFileSync('cmd.exe', ['/c', 'npx', 'tsx', scriptPath], { cwd: root, stdio: 'inherit' });
		} else {
			execFileSync('npx', ['tsx', scriptPath], { cwd: root, stdio: 'inherit' });
		}
	} catch {
		// El script ya imprimió el motivo; evitamos el stack trace ruidoso.
	}
}

let running: Promise<void> | null = null;
function runOnce(root: string): Promise<void> {
	if (running) return running;
	running = (async () => {
		try {
			runScript(resolveScript(root), root);
		} finally {
			running = null;
		}
	})();
	return running;
}

export function flexicmsImportMapPlugin(root: string): Plugin {
	let timer: NodeJS.Timeout | null = null;
	const schedule = () => {
		if (timer) clearTimeout(timer);
		timer = setTimeout(() => { void runOnce(root); }, 200);
	};

	return {
		name: 'flexicms-import-map',
		async buildStart() {
			await runOnce(root);
		},
		configureServer(server: any) {
			const watchTargets = [
				path.join(root, 'flexicms.config.ts'),
				path.join(root, 'src', 'collections'),
				path.join(root, 'src', 'globals'),
			];
			for (const t of watchTargets) {
				try { server.watcher.add(t); } catch { /* ignore */ }
			}
			const scriptPath = resolveScript(root);
			server.watcher.on('change', (file: string) => {
				const normalized = file.replace(/\\/g, '/');
				if (normalized.endsWith('importMap.js')) return;
				if (normalized.includes('/src/') || normalized.endsWith('flexicms.config.ts')) {
					try {
						runScript(scriptPath, root);
					} catch {
						// ignore
					}
				}
			});
			server.watcher.on('add', schedule);
			server.watcher.on('unlink', schedule);
		},
	};
}
