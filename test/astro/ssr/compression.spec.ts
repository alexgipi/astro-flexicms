import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
	brotliDecompressSync,
	gunzipSync,
} from 'node:zlib';
import { afterEach, it } from 'vitest';
import {
	compressResponse,
	isCompressionEnabled,
	negotiateEncoding,
} from '../../../packages/astro/src/lib/http-compression';

const html = `<!doctype html><html><body>${'<p>FlexiCMS Admin</p>'.repeat(200)}</body></html>`;
const PREFIX = `/api/assets/cmp-${Date.now()}-${Math.random().toString(36).slice(2)}`;

function request(
	acceptEncoding?: string,
	options: { method?: string; url?: string; headers?: Record<string, string> } = {},
): Request {
	const headers: Record<string, string> = { ...(options.headers ?? {}) };
	if (acceptEncoding !== undefined) headers['accept-encoding'] = acceptEncoding;
	return new Request(options.url ?? 'http://localhost/admin/c/pages', {
		method: options.method ?? 'GET',
		headers,
	});
}

function htmlResponse(body = html, headers: Record<string, string> = {}): Response {
	return new Response(body, {
		headers: { 'content-type': 'text/html; charset=utf-8', ...headers },
	});
}

async function decoded(response: Response): Promise<string> {
	const encoding = response.headers.get('content-encoding');
	const buffer = Buffer.from(await response.arrayBuffer());
	if (encoding === 'gzip') return gunzipSync(buffer).toString('utf8');
	if (encoding === 'br') return brotliDecompressSync(buffer).toString('utf8');
	return buffer.toString('utf8');
}

let previousCompress: string | undefined;

afterEach(() => {
	if (previousCompress === undefined) delete process.env.FLEXICMS_COMPRESS;
	else process.env.FLEXICMS_COMPRESS = previousCompress;
	previousCompress = undefined;
});

it('negocia Accept-Encoding conforme a HTTP', () => {
	assert.deepEqual(negotiateEncoding(undefined), { encoding: null, acceptable: true });
	assert.deepEqual(negotiateEncoding('   '), { encoding: null, acceptable: true });
	assert.deepEqual(negotiateEncoding('gzip'), { encoding: 'gzip', acceptable: true });
	assert.deepEqual(negotiateEncoding('br, gzip'), { encoding: 'br', acceptable: true });
	assert.deepEqual(negotiateEncoding('gzip, br'), { encoding: 'br', acceptable: true });
	assert.deepEqual(negotiateEncoding('BR'), { encoding: 'br', acceptable: true });
	assert.deepEqual(negotiateEncoding('x-gzip'), { encoding: 'gzip', acceptable: true });
	assert.deepEqual(negotiateEncoding('gzip;q=0.9, br;q=0.5'), { encoding: 'gzip', acceptable: true });
	assert.deepEqual(negotiateEncoding('gzip;q=0.8, br;q=0.8'), { encoding: 'br', acceptable: true });
	assert.deepEqual(negotiateEncoding('*'), { encoding: 'br', acceptable: true });
	assert.deepEqual(negotiateEncoding('br;q=0, *'), { encoding: 'gzip', acceptable: true });
	assert.deepEqual(negotiateEncoding('br;q=0, *;q=0'), { encoding: null, acceptable: false });
	assert.deepEqual(negotiateEncoding('identity;q=0'), { encoding: null, acceptable: false });
	assert.deepEqual(negotiateEncoding('identity;q=0.5'), { encoding: null, acceptable: true });
	assert.deepEqual(negotiateEncoding('deflate'), { encoding: null, acceptable: true });
	assert.deepEqual(negotiateEncoding('br;q=0, gzip;q=0'), { encoding: null, acceptable: true });
	assert.deepEqual(negotiateEncoding('br;q=0, gzip;q=0, identity;q=0'), {
		encoding: null,
		acceptable: false,
	});
	assert.deepEqual(negotiateEncoding('br;q=0.2, br;q=0.9, gzip;q=0.9'), {
		encoding: 'br',
		acceptable: true,
	});
	assert.deepEqual(negotiateEncoding('gzip;q=0.2, gzip;q=0.9, br;q=0.5'), {
		encoding: 'gzip',
		acceptable: true,
	});
	assert.deepEqual(negotiateEncoding('gzip;q=bogus'), { encoding: null, acceptable: true });
	assert.deepEqual(negotiateEncoding('identity;q=0, *;q=0.5'), { encoding: 'br', acceptable: true });
});

it('comprime HTML con gzip o brotli según Accept-Encoding', async () => {
	const gzip = await compressResponse(request('gzip'), htmlResponse());
	assert.equal(gzip.headers.get('content-encoding'), 'gzip');
	assert.ok(gzip.headers.get('vary')?.includes('Accept-Encoding'));
	assert.equal(await decoded(gzip), html);
	assert.ok(Number(gzip.headers.get('content-length')) < html.length);
	// Varias cabeceras Vary no se duplican.
	const br = await compressResponse(request('gzip, deflate, br'), htmlResponse());
	assert.equal(br.headers.get('content-encoding'), 'br');
	assert.equal(await decoded(br), html);
	const varied = await compressResponse(
		request('br'),
		htmlResponse(html, { vary: 'Origin' }),
	);
	assert.equal(varied.headers.get('vary'), 'Origin, Accept-Encoding');
});

it('responde 406 si el cliente rechaza identity y no hay codificación aceptada', async () => {
	const response = await compressResponse(request('identity;q=0'), htmlResponse());
	assert.equal(response.status, 406);
	assert.equal(response.headers.get('content-type'), 'text/plain; charset=utf-8');
	assert.equal(await response.text(), 'Not Acceptable');

	const wildcard = await compressResponse(request('*;q=0'), htmlResponse());
	assert.equal(wildcard.status, 406);

	// Si identity sigue siendo aceptable, se entrega sin comprimir.
	const identity = await compressResponse(request('br;q=0, gzip;q=0'), htmlResponse());
	assert.equal(identity.status, 200);
	assert.equal(identity.headers.get('content-encoding'), null);
	assert.equal(await identity.text(), html);
});

it('no comprime si no hay cabecera, es pequeño, binario, HEAD, sin cuerpo o ya va comprimido', async () => {
	const untouched = htmlResponse();
	assert.equal((await compressResponse(request(), untouched)).headers.get('content-encoding'), null);

	const small = new Response('<p>ok</p>', { headers: { 'content-type': 'text/html' } });
	assert.equal((await compressResponse(request('gzip'), small)).headers.get('content-encoding'), null);

	const image = new Response(html, { headers: { 'content-type': 'image/png' } });
	assert.equal((await compressResponse(request('gzip'), image)).headers.get('content-encoding'), null);

	const noTransform = htmlResponse(html, { 'cache-control': 'public, no-transform' });
	assert.equal(
		(await compressResponse(request('gzip'), noTransform)).headers.get('content-encoding'),
		null,
	);

	const already = htmlResponse(html, { 'content-encoding': 'gzip' });
	assert.equal((await compressResponse(request('br'), already)).headers.get('content-encoding'), 'gzip');

	const head = await compressResponse(request('gzip', { method: 'HEAD' }), htmlResponse());
	assert.equal(head.headers.get('content-encoding'), null);

	const noBody = new Response(null, { status: 204 });
	assert.equal((await compressResponse(request('br'), noBody)).status, 204);

	const sse = new Response('data: {"type":"start"}\n\n', {
		headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store' },
	});
	const sseResult = await compressResponse(request('br, gzip'), sse);
	assert.equal(sseResult.headers.get('content-encoding'), null);
	assert.equal(sseResult, sse, 'SSE se devuelve sin envolver para no bufferizar el stream');
	assert.equal(sseResult.body, sse.body);
});

it('amplía los tipos comprimibles', async () => {
	for (const contentType of [
		'application/ld+json',
		'application/vnd.api+json',
		'application/xhtml+xml',
		'application/wasm',
		'image/svg+xml',
	]) {
		const response = await compressResponse(
			request('gzip'),
			new Response(html, { headers: { 'content-type': contentType } }),
		);
		assert.equal(
			response.headers.get('content-encoding'),
			'gzip',
			`debe comprimir ${contentType}`,
		);
	}
	const binary = await compressResponse(
		request('gzip'),
		new Response(html, { headers: { 'content-type': 'application/octet-stream' } }),
	);
	assert.equal(binary.headers.get('content-encoding'), null);
});

it('conserva Set-Cookie, debilita ETag fuerte y respeta ETag ya débil', async () => {
	const response = await compressResponse(
		request('gzip'),
		htmlResponse(html, {
			'set-cookie': 'a=1; Path=/; HttpOnly',
			etag: '"abc"',
		}),
	);
	assert.equal(response.headers.get('content-encoding'), 'gzip');
	assert.equal(response.headers.get('set-cookie'), 'a=1; Path=/; HttpOnly');
	assert.equal(response.headers.get('etag'), 'W/"abc"');

	const weak = await compressResponse(
		request('gzip'),
		htmlResponse(html, { etag: 'W/"abc"' }),
	);
	assert.equal(weak.headers.get('etag'), 'W/"abc"');
});

it('la caché de inmutables usa la URL completa, no el pathname', async () => {
	const a = 'A'.repeat(2000);
	const b = 'B'.repeat(2000);
	const urlA = `http://localhost${PREFIX}/file.js?v=1`;
	const urlB = `http://localhost${PREFIX}/file.js?v=2`;
	const immutableHeaders = { 'cache-control': 'public, max-age=31536000, immutable' };

	const first = await compressResponse(
		request('gzip', { url: urlA }),
		new Response(a, { headers: { 'content-type': 'text/javascript', ...immutableHeaders } }),
	);
	const second = await compressResponse(
		request('gzip', { url: urlB }),
		new Response(b, { headers: { 'content-type': 'text/javascript', ...immutableHeaders } }),
	);
	assert.equal(await decoded(first), a);
	assert.equal(await decoded(second), b);
});

it('solo cachea respuestas públicas, GET, sin Set-Cookie ni Vary sensible', async () => {
	const a = 'X'.repeat(2000);
	const b = 'Y'.repeat(2000);
	const base = 'http://localhost';
	const immutable = 'public, max-age=31536000, immutable';

	// La misma URL pública inmutable sí reutiliza la representación comprimida.
	const cachedUrl = `${base}${PREFIX}/cached.js`;
	const h1 = await compressResponse(
		request('gzip', { url: cachedUrl }),
		new Response(a, { headers: { 'content-type': 'text/javascript', 'cache-control': immutable } }),
	);
	assert.equal(await decoded(h1), a);

	const privateUrl = `${base}${PREFIX}/private.js`;
	await compressResponse(
		request('gzip', { url: privateUrl }),
		new Response(a, {
			headers: {
				'content-type': 'text/javascript',
				'cache-control': 'private, immutable',
			},
		}),
	);
	const privateSecond = await compressResponse(
		request('gzip', { url: privateUrl }),
		new Response(b, {
			headers: {
				'content-type': 'text/javascript',
				'cache-control': 'private, immutable',
			},
		}),
	);
	assert.equal(await decoded(privateSecond), b);

	const cookieUrl = `${base}${PREFIX}/cookie.js`;
	await compressResponse(
		request('gzip', { url: cookieUrl }),
		new Response(a, {
			headers: {
				'content-type': 'text/javascript',
				'cache-control': immutable,
				'set-cookie': 's=1',
			},
		}),
	);
	const cookieSecond = await compressResponse(
		request('gzip', { url: cookieUrl }),
		new Response(b, { headers: { 'content-type': 'text/javascript', 'cache-control': immutable } }),
	);
	assert.equal(await decoded(cookieSecond), b);

	const varyUrl = `${base}${PREFIX}/vary.js`;
	await compressResponse(
		request('gzip', { url: varyUrl }),
		new Response(a, {
			headers: {
				'content-type': 'text/javascript',
				'cache-control': immutable,
				vary: 'Cookie',
			},
		}),
	);
	const varySecond = await compressResponse(
		request('gzip', { url: varyUrl }),
		new Response(b, { headers: { 'content-type': 'text/javascript', 'cache-control': immutable } }),
	);
	assert.equal(await decoded(varySecond), b);

	const postUrl = `${base}${PREFIX}/post.js`;
	await compressResponse(
		request('gzip', { url: postUrl, method: 'POST' }),
		new Response(a, { headers: { 'content-type': 'text/javascript', 'cache-control': immutable } }),
	);
	const postSecond = await compressResponse(
		request('gzip', { url: postUrl, method: 'POST' }),
		new Response(b, { headers: { 'content-type': 'text/javascript', 'cache-control': immutable } }),
	);
	assert.equal(await decoded(postSecond), b);
});

it('comprime en streaming los cuerpos grandes (con length y sin él)', async () => {
	const big = 'console.log("stream");\n'.repeat(60000); // ~1.3 MB
	const streamed = await compressResponse(
		request('gzip'),
		new Response(big, { headers: { 'content-type': 'text/javascript' } }),
	);
	assert.equal(streamed.headers.get('content-encoding'), 'gzip');
	assert.equal(streamed.headers.get('content-length'), null);
	assert.equal(await decoded(streamed), big);

	const known = new Response(big, {
		headers: {
			'content-type': 'text/javascript',
			'content-length': String(Buffer.byteLength(big)),
		},
	});
	const fromLength = await compressResponse(request('br'), known);
	assert.equal(fromLength.headers.get('content-encoding'), 'br');
	assert.equal(fromLength.headers.get('content-length'), null);
	assert.equal(await decoded(fromLength), big);
});

it('el toggle FLEXICMS_COMPRESS desactiva la compresión', async () => {
	previousCompress = process.env.FLEXICMS_COMPRESS;
	for (const value of ['0', 'false', 'off', 'NO']) {
		process.env.FLEXICMS_COMPRESS = value;
		assert.equal(isCompressionEnabled(), false);
		const response = await compressResponse(request('gzip'), htmlResponse());
		assert.equal(response.headers.get('content-encoding'), null);
		assert.equal(await response.text(), html);
	}
	process.env.FLEXICMS_COMPRESS = '1';
	assert.equal(isCompressionEnabled(), true);
	assert.equal(
		(await compressResponse(request('gzip'), htmlResponse())).headers.get('content-encoding'),
		'gzip',
	);
});

it('el middleware de FlexiCMS envuelve las respuestas con compressResponse', () => {
	const middleware = readFileSync('../packages/astro/src/middleware.ts', 'utf8');
	assert.ok(middleware.includes('const response = (await handleRequest(context, next)) as Response'));
	assert.ok(middleware.includes('return compressResponse(context.request, response)'));
});
