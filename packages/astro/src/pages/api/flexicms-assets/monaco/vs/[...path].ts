import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type { APIRoute } from 'astro';
import { isCompressionEnabled, negotiateEncoding } from '../../../../../lib/http-compression';
import { ensureMonacoBr, resolveMonacoVsDir } from '../../../../../lib/monaco-assets-server';

/**
 * Sirve el build preempaquetado `monaco-editor/min/vs` (loader.js + chunks
 * minificados y workers) sin pasar por Vite ni por un CDN. Equivale al
 * `vs` que Payload carga desde jsDelivr: misma versión de Monaco (0.55.1) y
 * Brotli calidad 11 precomprimido, con los mismos tamaños transferidos.
 *
 * Ruta inyectada por `injectAdminRoutes`; el middleware de FlexiCMS sale
 * antes de resolver sesión para este prefijo (los assets son públicos y se
 * piden muchos por página).
 */
export const prerender = false;

const CONTENT_TYPES: Record<string, string> = {
	'.js': 'text/javascript; charset=utf-8',
	'.mjs': 'text/javascript; charset=utf-8',
	'.css': 'text/css; charset=utf-8',
	'.json': 'application/json; charset=utf-8',
	'.map': 'application/json; charset=utf-8',
	'.ttf': 'font/ttf',
	'.woff': 'font/woff',
	'.woff2': 'font/woff2',
	'.svg': 'image/svg+xml',
	'.png': 'image/png',
};

export const GET: APIRoute = async ({ params, request }) => {
	const relative = params.path ?? '';
	const segments = relative.split('/');
	if (
		!relative ||
		segments.some((segment) => !segment || segment === '.' || segment === '..' || segment.includes('\\'))
	) {
		return new Response('Not Found', { status: 404 });
	}

	let root: string;
	try {
		root = resolveMonacoVsDir();
	} catch (error) {
		console.error(error);
		return new Response('Not Found', { status: 404 });
	}

	const filePath = path.resolve(root, ...segments);
	if (!filePath.startsWith(root + path.sep)) {
		return new Response('Not Found', { status: 404 });
	}
	try {
		const info = await stat(filePath);
		if (!info.isFile()) return new Response('Not Found', { status: 404 });
	} catch {
		return new Response('Not Found', { status: 404 });
	}

	const ext = path.extname(filePath).toLowerCase();
	const isHashed = /-[A-Za-z0-9_-]{8,}\.(?:js|css|mjs)$/.test(path.basename(filePath));
	const cacheControl = isHashed
		? 'public, max-age=31536000, immutable'
		: 'public, max-age=3600';
	const contentType = CONTENT_TYPES[ext] ?? 'application/octet-stream';

	const acceptEncoding = request?.headers.get('accept-encoding') ?? '';
	const wantsBr =
		isCompressionEnabled() && negotiateEncoding(acceptEncoding).encoding === 'br';
	if (wantsBr) {
		const brPath = await ensureMonacoBr(relative, root);
		if (brPath) {
			try {
				const compressed = await readFile(brPath);
				return new Response(new Uint8Array(compressed), {
					status: 200,
					headers: {
						'Content-Type': contentType,
						'Content-Length': String(compressed.byteLength),
						'Content-Encoding': 'br',
						Vary: 'Accept-Encoding',
						'Cache-Control': cacheControl,
					},
				});
			} catch {
				// fallback a fichero sin comprimir
			}
		}
	}

	let data: Buffer;
	try {
		data = await readFile(filePath);
	} catch {
		return new Response('Not Found', { status: 404 });
	}
	return new Response(new Uint8Array(data), {
		status: 200,
		headers: {
			'Content-Type': contentType,
			'Content-Length': String(data.byteLength),
			Vary: 'Accept-Encoding',
			'Cache-Control': cacheControl,
		},
	});
};
