import { Readable } from 'node:stream';
import {
	brotliCompress,
	constants,
	createBrotliCompress,
	createGzip,
	gzip,
} from 'node:zlib';
import { promisify } from 'node:util';

const brotliAsync = promisify(brotliCompress);
const gzipAsync = promisify(gzip);

const MIN_SIZE = 1024;
/** Por encima de este tamaño se comprime en streaming (sin cargar todo en memoria). */
const MAX_BUFFERED_BYTES = 1024 * 1024;
const COMPRESSIBLE_TYPE =
	/^(?:text\/|image\/svg\+xml|application\/(?:javascript|ecmascript|x-javascript|wasm|(?:[\w.+-]+\+)?(?:json|xml)))/i;
const DISABLED_VALUES = new Set(['0', 'false', 'off', 'no']);

type Encoding = 'br' | 'gzip';
type Reader = ReadableStreamDefaultReader<Uint8Array>;

/** Caché acotada para respuestas realmente públicas e inmutables (assets hasheados, min/vs). */
const immutableCache = new Map<string, Buffer>();
const IMMUTABLE_CACHE_MAX_BYTES = 16 * 1024 * 1024;
let immutableCacheBytes = 0;

/**
 * Interruptor de despliegue: `FLEXICMS_COMPRESS=0|false|off|no` desactiva la
 * compresión propia (p. ej. detrás de nginx/CDN que ya comprima). Sin la
 * variable (o con `1|true|on|yes`) queda activada por defecto.
 */
export function isCompressionEnabled(): boolean {
	const raw = typeof process !== 'undefined' ? process.env.FLEXICMS_COMPRESS : undefined;
	if (raw === undefined) return true;
	const normalized = raw.trim().toLowerCase();
	if (normalized === '') return true;
	return !DISABLED_VALUES.has(normalized);
}

function parseQ(value: string | undefined): number {
	if (value === undefined) return 0;
	const trimmed = value.trim();
	if (!/^(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/.test(trimmed)) return 0;
	return Number.parseFloat(trimmed);
}

interface Negotiation {
	encoding: Encoding | null;
	/** `false` solo si el cliente rechazó también `identity`. */
	acceptable: boolean;
}

/**
 * Negociación HTTP de `Accept-Encoding` (RFC 9110): `*`, `identity`,
 * duplicados, `q=0`, `x-gzip` y empate `br` > `gzip`. Cabecera ausente o vacía
 * → sin compresión (identity).
 */
export function negotiateEncoding(header: string | null | undefined): Negotiation {
	const raw = header?.trim() ?? '';
	if (!raw) return { encoding: null, acceptable: true };

	let br: number | undefined;
	let gzipQ: number | undefined;
	let identity: number | undefined;
	let wildcard: number | undefined;

	const keepMax = (current: number | undefined, next: number): number =>
		current === undefined || next > current ? next : current;

	for (const entry of raw.split(',')) {
		const [rawName, ...params] = entry.trim().split(';');
		const name = rawName?.trim().toLowerCase();
		if (!name) continue;
		let q = 1;
		for (const param of params) {
			const [rawKey, ...rest] = param.trim().split('=');
			if (rawKey?.trim().toLowerCase() !== 'q') continue;
			const value = rest.join('=');
			q = parseQ(value);
		}
		switch (name) {
			case 'br':
				br = keepMax(br, q);
				break;
			case 'gzip':
			case 'x-gzip':
				gzipQ = keepMax(gzipQ, q);
				break;
			case 'identity':
				identity = keepMax(identity, q);
				break;
			case '*':
				wildcard = keepMax(wildcard, q);
				break;
			default:
				break;
		}
	}

	const effective = (explicit: number | undefined): number =>
		explicit !== undefined ? explicit : (wildcard ?? 0);
	const qBr = effective(br);
	const qGzip = effective(gzipQ);
	// `identity` es aceptable por defecto salvo exclusión explícita o `*;q=0`.
	const identityQ = identity !== undefined ? identity : wildcard === 0 ? 0 : 1;

	let encoding: Encoding | null = null;
	if (qBr > 0 || qGzip > 0) {
		encoding = qBr >= qGzip && qBr > 0 ? 'br' : 'gzip';
	}
	return { encoding, acceptable: identityQ > 0 || encoding !== null };
}

function cloneHeadersPreservingCookies(source: Headers): Headers {
	const headers = new Headers(source);
	if (typeof source.getSetCookie === 'function') {
		// `Headers` combina varias Set-Cookie al copiar; se restauran una a una.
		const cookies = source.getSetCookie();
		headers.delete('set-cookie');
		for (const cookie of cookies) headers.append('set-cookie', cookie);
	}
	return headers;
}

function responseHeaders(response: Response, encoding: Encoding, length?: number): Headers {
	const headers = cloneHeadersPreservingCookies(response.headers);
	headers.delete('content-length');
	if (length !== undefined) headers.set('content-length', String(length));
	headers.set('content-encoding', encoding);
	const vary = headers.get('vary');
	if (!vary) headers.set('vary', 'Accept-Encoding');
	else if (!vary.toLowerCase().split(',').some((value) => value.trim() === 'accept-encoding')) {
		headers.set('vary', `${vary}, Accept-Encoding`);
	}
	// Un ETag fuerte ya no representa la misma representación comprimida.
	const etag = headers.get('etag');
	if (etag && !/^W\//i.test(etag)) headers.set('etag', `W/${etag}`);
	return headers;
}

function isCacheable(request: Request, response: Response, cacheControl: string): boolean {
	if (request.method !== 'GET' || response.status !== 200) return false;
	if (response.headers.has('set-cookie')) return false;
	const cc = cacheControl.toLowerCase();
	if (!/\bpublic\b/.test(cc) || !/\bimmutable\b/.test(cc)) return false;
	if (/\b(?:private|no-store|no-cache)\b/.test(cc)) return false;
	const vary = (response.headers.get('vary') ?? '').toLowerCase();
	if (vary.trim() === '*') return false;
	if (
		vary
			.split(',')
			.some((value) => value.trim() === 'cookie' || value.trim() === 'authorization')
	) {
		return false;
	}
	return true;
}

function cacheKey(request: Request, encoding: Encoding): string {
	// URL completa (pathname + query) para no mezclar representaciones distintas.
	return `${encoding}:${new URL(request.url).href}`;
}

function cacheSet(key: string, compressed: Buffer): void {
	if (compressed.byteLength > IMMUTABLE_CACHE_MAX_BYTES) return;
	const existing = immutableCache.get(key);
	if (existing) {
		immutableCache.delete(key);
		immutableCacheBytes -= existing.byteLength;
	}
	while (immutableCacheBytes + compressed.byteLength > IMMUTABLE_CACHE_MAX_BYTES) {
		const oldest = immutableCache.keys().next().value as string | undefined;
		if (oldest === undefined) break;
		const removed = immutableCache.get(oldest);
		immutableCache.delete(oldest);
		if (removed) immutableCacheBytes -= removed.byteLength;
	}
	immutableCache.set(key, compressed);
	immutableCacheBytes += compressed.byteLength;
}

async function compressBuffer(source: Buffer, encoding: Encoding): Promise<Buffer> {
	if (encoding === 'br') {
		return brotliAsync(source, {
			params: { [constants.BROTLI_PARAM_QUALITY]: 4 },
		});
	}
	return gzipAsync(source);
}

function makeCompressor(encoding: Encoding) {
	return encoding === 'br'
		? createBrotliCompress({ params: { [constants.BROTLI_PARAM_QUALITY]: 4 } })
		: createGzip();
}

function compressedStreamResponse(
	response: Response,
	source: Readable,
	encoding: Encoding,
): Response {
	const compressor = makeCompressor(encoding);
	source.on('error', (error) => compressor.destroy(error));
	const compressed = source.pipe(compressor);
	return new Response(Readable.toWeb(compressed) as unknown as ReadableStream, {
		status: response.status,
		statusText: response.statusText,
		headers: responseHeaders(response, encoding),
	});
}

function prefixedStream(prefix: Buffer[], reader: Reader): Readable {
	async function* generate() {
		let finished = false;
		try {
			for (const chunk of prefix) yield chunk;
			while (true) {
				const { done, value } = await reader.read();
				if (done) {
					finished = true;
					break;
				}
				if (value?.byteLength) yield Buffer.from(value);
			}
		} finally {
			if (!finished) await reader.cancel().catch(() => undefined);
		}
	}
	return Readable.from(generate());
}

function bufferedResponse(response: Response, source: Buffer): Response {
	return new Response(new Uint8Array(source), {
		status: response.status,
		statusText: response.statusText,
		headers: cloneHeadersPreservingCookies(response.headers),
	});
}

/**
 * Compresión HTTP en el servidor SSR (paridad con `compress: true` de Next):
 * gzip/Brotli para HTML, JSON, JS, CSS, XML, SVG y wasm cuando el cliente los
 * acepta. Las respuestas pequeñas se comprimen en memoria; las grandes y las
 * de longitud desconocida pasan a streaming al superar 1 MiB.
 */
export async function compressResponse(request: Request, response: Response): Promise<Response> {
	if (!isCompressionEnabled()) return response;
	if (request.method === 'HEAD' || response.body === null) return response;
	if (response.status < 200 || response.status === 204 || response.status === 304) return response;
	if (response.headers.has('content-encoding')) return response;
	const contentType = response.headers.get('content-type') ?? '';
	// SSE/streaming no debe comprimirse ni bufferizarse: compressResponse lee
	// el cuerpo completo para decidir si comprime, lo que rompería el stream.
	if (/^text\/event-stream\b/i.test(contentType)) return response;
	if (!COMPRESSIBLE_TYPE.test(contentType)) return response;
	const cacheControl = response.headers.get('cache-control') ?? '';
	if (/\bno-transform\b/i.test(cacheControl)) return response;

	const negotiation = negotiateEncoding(request.headers.get('accept-encoding'));
	if (!negotiation.acceptable) {
		return new Response('Not Acceptable', {
			status: 406,
			headers: {
				'content-type': 'text/plain; charset=utf-8',
				vary: 'Accept-Encoding',
			},
		});
	}
	const encoding = negotiation.encoding;
	if (!encoding) return response;

	const immutable = isCacheable(request, response, cacheControl);
	if (immutable) {
		const cached = immutableCache.get(cacheKey(request, encoding));
		if (cached) {
			return new Response(new Uint8Array(cached), {
				status: response.status,
				statusText: response.statusText,
				headers: responseHeaders(response, encoding, cached.byteLength),
			});
		}
	}

	const rawLength = response.headers.get('content-length');
	const parsedLength = rawLength === null ? Number.NaN : Number(rawLength);
	const knownLength = Number.isFinite(parsedLength) && parsedLength >= 0 ? parsedLength : null;
	if (knownLength !== null && knownLength < MIN_SIZE) return response;
	if (knownLength !== null && knownLength > MAX_BUFFERED_BYTES) {
		return compressedStreamResponse(
			response,
			Readable.fromWeb(response.body as unknown as import('node:stream/web').ReadableStream),
			encoding,
		);
	}

	const reader = response.body.getReader();
	const chunks: Buffer[] = [];
	let total = 0;
	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			if (!value?.byteLength) continue;
			const chunk = Buffer.from(value);
			chunks.push(chunk);
			total += chunk.byteLength;
			if (total > MAX_BUFFERED_BYTES) {
				return compressedStreamResponse(response, prefixedStream(chunks, reader), encoding);
			}
		}
	} catch (error) {
		await reader.cancel().catch(() => undefined);
		throw error;
	}

	const source = total === 1 ? chunks[0]! : Buffer.concat(chunks, total);
	if (source.byteLength < MIN_SIZE) return bufferedResponse(response, source);
	const compressed = await compressBuffer(source, encoding);
	if (compressed.byteLength >= source.byteLength) return bufferedResponse(response, source);

	if (immutable) cacheSet(cacheKey(request, encoding), compressed);
	return new Response(new Uint8Array(compressed), {
		status: response.status,
		statusText: response.statusText,
		headers: responseHeaders(response, encoding, compressed.byteLength),
	});
}
