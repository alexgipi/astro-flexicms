import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { brotliCompress, constants } from 'node:zlib';
import { promisify } from 'node:util';

const brotliAsync = promisify(brotliCompress);

/**
 * Mismo binario que sirve jsDelivr para Monaco 0.55.1 (Brotli 11): el worker
 * de TypeScript pasa de ~1,35 MB (calidad 4) a ~1,1 MB, igual que Payload.
 * Se precomprime una vez y se sirve ya comprimido con caché de disco.
 */
const MONACO_BR_QUALITY = 11;
const PRECOMPRESS_CONCURRENCY = 4;
const COMPRESSIBLE_ASSET = /\.(?:js|mjs|css|json)$/i;

let cachedVsDir: string | null = null;
let cacheDirPromise: Promise<string> | null = null;
const pending = new Map<string, Promise<string | null>>();
let warmupPromise: Promise<void> | null = null;

function findVsDirFromEntry(entry: string): string | null {
	let dir = path.dirname(entry);
	for (let depth = 0; depth < 5; depth += 1) {
		if (
			existsSync(path.join(dir, 'loader.js')) &&
			existsSync(path.join(dir, 'editor', 'editor.main.js'))
		) {
			return dir;
		}
		const parent = path.dirname(dir);
		if (parent === dir) break;
		dir = parent;
	}
	return null;
}

function tryResolve(requireBase: string, specifier: string): string | null {
	try {
		const entry = createRequire(requireBase).resolve(specifier);
		return findVsDirFromEntry(entry);
	} catch {
		return null;
	}
}

/** Localiza `node_modules/monaco-editor/min/vs` (0.55.1 apunta a editor/editor.main.js). */
export function resolveMonacoVsDir(): string {
	if (cachedVsDir) return cachedVsDir;

	const candidates = [import.meta.url, path.join(process.cwd(), 'package.json')];
	for (const base of candidates) {
		const dir = tryResolve(base, 'monaco-editor');
		if (dir) {
			cachedVsDir = dir;
			return dir;
		}
	}

	// En producción el chunk de la ruta vive en el proyecto consumidor;
	// `@flexicms/astro` sí resuelve `monaco-editor` desde su propio package.
	try {
		const astroEntry = createRequire(path.join(process.cwd(), 'package.json')).resolve(
			'@flexicms/astro',
		);
		const dir = tryResolve(astroEntry, 'monaco-editor');
		if (dir) {
			cachedVsDir = dir;
			return dir;
		}
	} catch {
		// se lanza el error de abajo
	}

	throw new Error('[flexicms] No se encontró monaco-editor/min/vs; ¿falta la dependencia monaco-editor?');
}

async function readMonacoVersion(vsDir: string): Promise<string> {
	try {
		const raw = await readFile(path.resolve(vsDir, '..', '..', 'package.json'), 'utf8');
		const parsed = JSON.parse(raw) as { version?: unknown };
		if (typeof parsed.version === 'string' && parsed.version.trim()) return parsed.version.trim();
	} catch {
		// fallback estable
	}
	return 'unknown';
}

async function ensureDir(dir: string): Promise<boolean> {
	try {
		await mkdir(dir, { recursive: true });
		return true;
	} catch {
		return false;
	}
}

async function resolveCacheDir(vsDir: string): Promise<string> {
	if (!cacheDirPromise) {
		cacheDirPromise = (async () => {
			const version = await readMonacoVersion(vsDir);
			const configured = process.env.FLEXICMS_MONACO_CACHE_DIR?.trim();
			const roots = [
				...(configured ? [configured] : []),
				path.join(process.cwd(), '.astro', 'flexicms-monaco-br'),
				path.join(os.tmpdir(), 'flexicms-monaco-br'),
			];
			for (const root of roots) {
				const dir = path.join(root, version);
				if (await ensureDir(dir)) return dir;
			}
			return '';
		})();
	}
	return cacheDirPromise;
}

async function brPathFor(relative: string, vsDir = resolveMonacoVsDir()): Promise<string | null> {
	const base = await resolveCacheDir(vsDir);
	if (!base) return null;
	const parts = relative.split('/');
	return path.join(base, ...parts) + '.br';
}

async function existsWithContent(filePath: string): Promise<boolean> {
	try {
		const info = await stat(filePath);
		return info.isFile() && info.size > 0;
	} catch {
		return false;
	}
}

/**
 * Devuelve la ruta del `.br` (Brotli 11) del asset, generándolo la primera vez
 * y reutilizándolo después. Deduplica peticiones concurrentes.
 */
export async function ensureMonacoBr(
	relative: string,
	vsDir = resolveMonacoVsDir(),
): Promise<string | null> {
	const key = `${vsDir}:${relative}`;
	const inFlight = pending.get(key);
	if (inFlight) return inFlight;

	const task = (async () => {
		const sourcePath = path.join(vsDir, ...relative.split('/'));
		const brPath = await brPathFor(relative, vsDir);
		if (!brPath) return null;
		if (await existsWithContent(brPath)) return brPath;
		try {
			const source = await readFile(sourcePath);
			const compressed = await brotliAsync(source, {
				params: { [constants.BROTLI_PARAM_QUALITY]: MONACO_BR_QUALITY },
			});
			await mkdir(path.dirname(brPath), { recursive: true });
			await writeFile(brPath, compressed);
			return brPath;
		} catch {
			return null;
		}
	})();

	pending.set(key, task);
	try {
		return await task;
	} finally {
		pending.delete(key);
	}
}

async function listCompressibleFiles(
	dir: string,
	prefix = '',
): Promise<Array<{ relative: string; size: number }>> {
	const entries = await readdir(dir, { withFileTypes: true });
	const out: Array<{ relative: string; size: number }> = [];
	for (const entry of entries) {
		const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
		const fullPath = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			out.push(...(await listCompressibleFiles(fullPath, relative)));
		} else if (entry.isFile() && COMPRESSIBLE_ASSET.test(entry.name)) {
			try {
				out.push({ relative, size: (await stat(fullPath)).size });
			} catch {
				// archivo desaparecido entre readdir y stat
			}
		}
	}
	return out;
}

/**
 * Precomprime en segundo plano todo `min/vs` (Brotli 11, igual que el CDN de
 * Payload). Los workers más pesados arrancan primero; las peticiones que
 * lleguen antes de que termine esperan a su archivo concreto.
 */
export function precompressMonacoAssets(): Promise<void> {
	if (warmupPromise) return warmupPromise;
	warmupPromise = (async () => {
		try {
			const vsDir = resolveMonacoVsDir();
			const files = await listCompressibleFiles(vsDir);
			files.sort((a, b) => b.size - a.size);
			const queue = files.map((entry) => entry.relative);
			const worker = async () => {
				while (queue.length > 0) {
					const relative = queue.shift();
					if (!relative) return;
					await ensureMonacoBr(relative, vsDir);
				}
			};
			await Promise.all(
				Array.from({ length: Math.min(PRECOMPRESS_CONCURRENCY, queue.length) }, () => worker()),
			);
		} catch {
			// Si no hay monaco o no se puede escribir el cache, la ruta sirve raw.
		}
	})();
	return warmupPromise;
}
