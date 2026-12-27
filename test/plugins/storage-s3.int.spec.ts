import { it } from 'vitest';
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { s3Storage, s3StorageAdapter } from '@flexicms/storage-s3';
import { defineConfig, type FlexiCmsConfig } from '@flexicms/core/flexi';
import { createFlexicms } from '@flexicms/core/local-api';
import { serveUploadFile } from '@flexicms/core/uploads/endpoint';
import { MemoryDatabase } from '../__helpers/memory-db';
import { runUploadConformance } from '../__helpers/upload-conformance';

interface MockObject {
	body: Buffer;
	contentType: string;
}

interface MockRequest {
	method: string;
	path: string;
	contentType?: string;
	acl?: string;
	body: Buffer;
}

function headerValue(value: string | string[] | undefined): string | undefined {
	return Array.isArray(value) ? value[0] : value;
}

async function readBody(request: IncomingMessage): Promise<Buffer> {
	const chunks: Buffer[] = [];
	for await (const chunk of request) chunks.push(Buffer.from(chunk));
	return Buffer.concat(chunks);
}

function write(response: ServerResponse, status: number, body = '', headers: Record<string, string> = {}): void {
	response.writeHead(status, headers);
	response.end(body);
}

async function main(): Promise<void> {
	const objects = new Map<string, MockObject>();
	const requests: MockRequest[] = [];
	const server = createServer(async (request, response) => {
		try {
			const body = await readBody(request);
			const url = new URL(request.url ?? '/', 'http://localhost');
			const pathSegments = url.pathname.split('/').filter(Boolean);
			const bucket = decodeURIComponent(pathSegments.shift() ?? '');
			const key = pathSegments.map(decodeURIComponent).join('/');
			requests.push({
				method: request.method ?? '',
				path: url.pathname,
				contentType: headerValue(request.headers['content-type']),
				acl: headerValue(request.headers['x-amz-acl']),
				body,
			});

			if (bucket !== 'flexicms-test-bucket') {
				write(response, 404, '<Error><Code>NoSuchBucket</Code></Error>');
				return;
			}
			if (key === 'broken.txt') {
				write(response, 503, '<Error><Code>SlowDown</Code></Error>');
				return;
			}

			switch (request.method) {
				case 'PUT':
					objects.set(key, { body, contentType: request.headers['content-type'] ?? 'application/octet-stream' });
					write(response, 200, '', { ETag: '"mock-etag"' });
					return;
				case 'GET': {
					const found = objects.get(key);
					if (!found) {
						write(response, 404, '<Error><Code>NoSuchKey</Code><Message>Not found</Message></Error>', {
							'Content-Type': 'application/xml',
					});
						return;
					}
					response.writeHead(200, {
						'Content-Type': found.contentType,
						'Content-Length': String(found.body.byteLength),
						ETag: '"mock-etag"',
						'Last-Modified': new Date('2026-01-01T00:00:00.000Z').toUTCString(),
					});
					response.end(found.body);
					return;
				}
				case 'DELETE':
					objects.delete(key);
					write(response, 204);
					return;
				default:
					write(response, 405);
			}
		} catch (error) {
			console.error('Mock S3 request failed:', error);
			write(response, 500);
		}
	});

	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	const address = server.address();
	assert.ok(address && typeof address !== 'string');
	const endpoint = `http://127.0.0.1:${address.port}`;
	const config = {
		region: 'auto',
		endpoint,
		forcePathStyle: true,
		credentials: { accessKeyId: 'test-access-key', secretAccessKey: 'test-secret-key' },
		maxAttempts: 1,
	};

	try {
		assert.throws(() => s3StorageAdapter({ bucket: ' ' }), /bucket/i);
		assert.throws(() => s3StorageAdapter({ bucket: 'bucket', publicURL: 'not-a-url' }), /publicURL/i);

		const adapter = s3StorageAdapter({
			bucket: 'flexicms-test-bucket',
			config,
			publicURL: 'https://cdn.example.test/media/',
		});
		const bytes = new TextEncoder().encode('S3 adapter payload');
		await adapter.put({
			collection: 'media',
			key: 'uploads/conformance file.txt',
			file: { name: 'conformance file.txt', size: bytes.byteLength, mimeType: 'text/plain', data: bytes },
		});
		assert.equal(objects.get('uploads/conformance file.txt')?.body.toString(), 'S3 adapter payload');
		assert.equal(requests.at(-1)?.contentType, 'text/plain');
		assert.equal(requests.at(-1)?.acl, undefined, 'no debe solicitar ACL pública por defecto');
		assert.match(requests.at(-1)?.path ?? '', /^\/flexicms-test-bucket\/uploads\/conformance%20file\.txt$/);
		assert.equal(
			adapter.generateURL?.({ collection: 'media', id: '1', key: 'uploads/conformance file.txt' }),
			'https://cdn.example.test/media/uploads/conformance%20file.txt',
		);

		const read = await adapter.get({ collection: 'media', key: 'uploads/conformance file.txt' });
		assert.ok(read);
		assert.equal(read.contentType, 'text/plain');
		assert.equal(read.contentLength, bytes.byteLength);
		assert.equal(read.etag, '"mock-etag"');
		assert.equal(read.lastModified?.toISOString(), '2026-01-01T00:00:00.000Z');
		assert.equal(await new Response(read.stream).text(), 'S3 adapter payload');
		assert.equal(await adapter.get({ collection: 'media', key: 'missing.txt' }), null);
		await assert.rejects(adapter.get({ collection: 'media', key: 'broken.txt' }), /SlowDown/);
		const binary = new Uint8Array([0, 0x80, 0xff]);
		await adapter.put({
			collection: 'media',
			key: 'binary.bin',
			file: { name: 'binary.bin', size: binary.byteLength, mimeType: 'application/octet-stream', data: binary },
		});
		const binaryRead = await adapter.get({ collection: 'media', key: 'binary.bin' });
		assert.ok(binaryRead);
		assert.deepEqual(Buffer.from(await new Response(binaryRead.stream).arrayBuffer()), Buffer.from(binary));

		const aclAdapter = s3StorageAdapter({ bucket: 'flexicms-test-bucket', config, acl: 'public-read' });
		await aclAdapter.put({
			collection: 'media',
			key: 'explicit-acl.txt',
			file: { name: 'explicit-acl.txt', size: 1, mimeType: 'text/plain', data: new Uint8Array([65]) },
		});
		assert.equal(requests.at(-1)?.acl, 'public-read', 'debe respetar un ACL explícito del consumidor');

		const root = await mkdtemp(join(tmpdir(), 'flexicms-s3-adapter-'));
		try {
			const db = new MemoryDatabase();
			const runtimeConfig: FlexiCmsConfig = {
				name: 'storage-s3-test',
				db,
				collections: [
					{ slug: 's3-media', labels: { singular: 'S3 Media', plural: 'S3 Media' }, access: { read: () => true }, upload: { adapter }, fields: [] },
					{ slug: 's3-private-media', labels: { singular: 'S3 Private Media', plural: 'S3 Private Media' }, access: { create: () => true, read: () => false }, upload: { adapter }, fields: [] },
				],
			};
			const flexicms = createFlexicms(runtimeConfig);
			const collection = runtimeConfig.collections.find((entry) => entry.slug === 's3-media')!;
			const conformance = await runUploadConformance({
				label: 'adapter S3-compatible (endpoint mockeado)',
				config: runtimeConfig,
				flexicms,
				collection,
				readRaw: (id) => db.get(collection.slug, id),
			});
			assert.equal(conformance.failed, 0, conformance.failures.map((failure) => failure.detail).join('\n'));

			const privateCollection = runtimeConfig.collections.find((entry) => entry.slug === 's3-private-media')!;
			const privateDoc = await flexicms.create({
				collection: privateCollection.slug,
				data: {},
				file: { name: 'private.txt', size: 7, mimeType: 'text/plain', data: new TextEncoder().encode('private') },
			});
			const privateRaw = await db.get(privateCollection.slug, String(privateDoc.id));
			const getCountBeforeDeniedRead = requests.filter((request) => request.method === 'GET').length;
			const denied = await serveUploadFile({
				collection: privateCollection,
				config: runtimeConfig,
				flexicms,
				id: String(privateDoc.id),
				filename: 'private.txt',
				request: new Request(`http://localhost/api/${privateCollection.slug}/${privateDoc.id}/file/private.txt`),
				user: null,
			});
			assert.equal(denied.status, 403);
			assert.equal(requests.filter((request) => request.method === 'GET').length, getCountBeforeDeniedRead,
				'debe denegar el acceso antes de invocar get en S3');
			assert.ok(privateRaw);

			const pluginDb = new MemoryDatabase();
			const pluginConfig = defineConfig({
				name: 'storage-s3-plugin-runtime',
				db: pluginDb,
				collections: [
					{
						slug: 's3-signed',
						labels: { singular: 'S3 Signed', plural: 'S3 Signed' },
						access: { create: () => true, read: () => true },
						fields: [],
					},
					{
						slug: 's3-signed-private',
						labels: { singular: 'S3 Signed Private', plural: 'S3 Signed Private' },
						access: { create: () => true, read: () => false },
						fields: [],
					},
				],
				plugins: [
					s3Storage({
						bucket: 'flexicms-test-bucket',
						config,
						collections: {
							's3-signed': {
								signedDownloads: {
									expiresIn: 120,
									shouldUseSignedURL: ({ filename }) => filename.endsWith('.mp4'),
								},
							},
							's3-signed-private': { signedDownloads: true },
						},
					}),
				],
			});
			const pluginFlexicms = createFlexicms(pluginConfig);
			const signedCollection = pluginConfig.collections.find((entry) => entry.slug === 's3-signed')!;
			const privateSignedCollection = pluginConfig.collections.find((entry) => entry.slug === 's3-signed-private')!;

			const mp4Doc = await pluginFlexicms.create({
				collection: signedCollection.slug,
				data: {},
				file: {
					name: 'clip.mp4',
					size: 12,
					mimeType: 'video/mp4',
					data: new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]),
				},
			});
			const signedResponse = await serveUploadFile({
				collection: signedCollection,
				config: pluginConfig,
				flexicms: pluginFlexicms,
				id: String(mp4Doc.id),
				filename: 'clip.mp4',
				request: new Request(`http://localhost/api/${signedCollection.slug}/${mp4Doc.id}/file/clip.mp4`),
				user: null,
			});
			assert.equal(signedResponse.status, 302);
			const signedLocation = signedResponse.headers.get('Location') ?? '';
			assert.match(signedLocation, /flexicms-test-bucket/);
			assert.match(signedLocation, /\.mp4\?/);
			assert.match(signedLocation, /X-Amz-Signature=/);
			assert.match(signedLocation, /X-Amz-Expires=120/);
			assert.equal(signedResponse.headers.get('Cache-Control'), 'no-store');

			const wrongFilename = await serveUploadFile({
				collection: signedCollection,
				config: pluginConfig,
				flexicms: pluginFlexicms,
				id: String(mp4Doc.id),
				filename: 'old-name.mp4',
				request: new Request(`http://localhost/api/${signedCollection.slug}/${mp4Doc.id}/file/old-name.mp4`),
				user: null,
			});
			assert.equal(wrongFilename.status, 308);
			assert.match(wrongFilename.headers.get('Location') ?? '', new RegExp(`/api/${signedCollection.slug}/${mp4Doc.id}/file/clip\\.mp4$`));

			const txtDoc = await pluginFlexicms.create({
				collection: signedCollection.slug,
				data: {},
				file: { name: 'notes.txt', size: 5, mimeType: 'text/plain', data: new TextEncoder().encode('notes') },
			});
			const streamedResponse = await serveUploadFile({
				collection: signedCollection,
				config: pluginConfig,
				flexicms: pluginFlexicms,
				id: String(txtDoc.id),
				filename: 'notes.txt',
				request: new Request(`http://localhost/api/${signedCollection.slug}/${txtDoc.id}/file/notes.txt`),
				user: null,
			});
			assert.equal(streamedResponse.status, 200);
			assert.equal(await streamedResponse.text(), 'notes');

			const privateSignedDoc = await pluginFlexicms.create({
				collection: privateSignedCollection.slug,
				data: {},
				file: {
					name: 'secret.mp4',
					size: 12,
					mimeType: 'video/mp4',
					data: new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]),
				},
			});
			const deniedSigned = await serveUploadFile({
				collection: privateSignedCollection,
				config: pluginConfig,
				flexicms: pluginFlexicms,
				id: String(privateSignedDoc.id),
				filename: 'secret.mp4',
				request: new Request(`http://localhost/api/${privateSignedCollection.slug}/${privateSignedDoc.id}/file/secret.mp4`),
				user: null,
			});
			assert.equal(deniedSigned.status, 403);
			assert.equal(deniedSigned.headers.get('Location'), null);
		} finally {
			await rm(root, { recursive: true, force: true });
		}

		await adapter.delete({ collection: 'media', key: 'uploads/conformance file.txt' });
		await adapter.delete({ collection: 'media', key: 'uploads/conformance file.txt' });
		await adapter.delete({ collection: 'media', key: 'binary.bin' });
		assert.equal(objects.has('uploads/conformance file.txt'), false, 'delete repetido debe ser idempotente');
		console.log('S3 storage adapter: pruebas completadas (S3 API simulado, sin credenciales externas).');
	} finally {
		const closed = once(server, 'close');
		server.close();
		await closed;
	}
}

it('storage-s3-test checks', async () => {
	await main();
});
