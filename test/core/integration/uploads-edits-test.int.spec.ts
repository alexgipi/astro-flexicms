import { it } from 'vitest';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import type { FlexiCmsConfig, UploadFileInput } from '@flexicms/core/flexi';
import { createFlexicms } from '@flexicms/core/local-api';
import { fetchUploadFromURL } from '@flexicms/core/uploads/paste-url';
import { isFullUploadCrop, normalizeUploadCrop } from '@flexicms/core/uploads/edits';
import { MemoryDatabase } from '../../__helpers/memory-db';

async function pngFile(width: number, height: number, name = 'sample.png'): Promise<UploadFileInput> {
	const data = await sharp({
		create: { width, height, channels: 3, background: { r: 30, g: 120, b: 220 } },
	}).png().toBuffer();
	const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice();
	return { name, size: bytes.byteLength, mimeType: 'image/png', data: bytes };
}

it('uploads: crop en create/update y Paste URL con validaciones SSRF', async () => {
	const root = await mkdtemp(join(tmpdir(), 'flexicms-upload-edits-'));
	try {
		const config: FlexiCmsConfig = {
			name: 'upload-edits-test',
			db: new MemoryDatabase(),
			collections: [
				{
					slug: 'media',
					labels: { singular: 'Media', plural: 'Media' },
					access: { read: () => true },
					upload: {
						staticDir: join(root, 'media'),
						imageSizes: { thumb: { width: 10, height: 20 } },
					},
					fields: [],
				},
				{
					slug: 'no-crop-media',
					labels: { singular: 'No Crop', plural: 'No Crop' },
					access: { read: () => true },
					upload: { staticDir: join(root, 'no-crop'), crop: false },
					fields: [],
				},
			],
		};
		const db = config.db as MemoryDatabase;
		const flexicms = createFlexicms(config);

		// Create: el crop se aplica antes de generar variantes y actualiza dimensiones/metadata.
		const source = await pngFile(100, 60);
		const created = await flexicms.create({
			collection: 'media',
			data: {},
			file: source,
			uploadEdits: { crop: { x: 50, y: 0, width: 50, height: 100 } },
		});
		assert.equal(created.width, 50);
		assert.equal(created.height, 60);
		const createdId = String(created.id);
		const rawCreated = await db.get('media', createdId);
		const createdKey = String(rawCreated?.storageKey);
		const storedCreated = await readFile(join(root, 'media', createdKey));
		const createdMeta = await sharp(storedCreated).metadata();
		assert.equal(createdMeta.width, 50);
		assert.equal(createdMeta.height, 60);
		const createdSizes = rawCreated?.sizes as Record<string, Record<string, unknown>>;
		assert.equal(createdSizes.thumb.width, 10);
		assert.equal(createdSizes.thumb.height, 12);

		// Update sin archivo nuevo: recorta el binario existente, regenera variantes y limpia el objeto previo.
		const updated = await flexicms.update({
			collection: 'media',
			id: createdId,
			data: {},
			uploadEdits: { crop: { x: 0, y: 0, width: 50, height: 100 } },
		}) as Record<string, unknown>;
		assert.equal(updated.width, 25);
		assert.equal(updated.height, 60);
		const rawUpdated = await db.get('media', createdId);
		const updatedKey = String(rawUpdated?.storageKey);
		assert.notEqual(updatedKey, createdKey);
		const storedUpdated = await readFile(join(root, 'media', updatedKey));
		const updatedMeta = await sharp(storedUpdated).metadata();
		assert.equal(updatedMeta.width, 25);
		assert.equal(updatedMeta.height, 60);
		const updatedSizes = rawUpdated?.sizes as Record<string, Record<string, unknown>>;
		assert.equal(updatedSizes.thumb.width, 8);
		assert.equal(updatedSizes.thumb.height, 20);
		await assert.rejects(readFile(join(root, 'media', createdKey)));

		// Validaciones de crop.
		await assert.rejects(
			() => flexicms.update({ collection: 'media', id: createdId, data: {}, uploadEdits: { crop: { x: 80, y: 0, width: 50, height: 50 } } }),
			/Invalid crop data/,
		);
		const smallImage = await pngFile(20, 20);
		await assert.rejects(
			() => flexicms.create({ collection: 'no-crop-media', data: {}, file: smallImage, uploadEdits: { crop: { x: 0, y: 0, width: 50, height: 50 } } }),
			/cropping is disabled/,
		);
		await assert.rejects(
			() => flexicms.create({ collection: 'media', data: {}, file: { name: 'note.txt', size: 4, mimeType: 'text/plain', data: new TextEncoder().encode('note') }, uploadEdits: { crop: { x: 0, y: 0, width: 50, height: 50 } } }),
			/only supported for image files/,
		);

		// Helpers puros.
		assert.equal(isFullUploadCrop({ x: 0, y: 0, width: 100, height: 100 }), true);
		assert.equal(isFullUploadCrop({ x: 0, y: 0, width: 99, height: 100 }), false);
		assert.throws(() => normalizeUploadCrop({ x: -1, y: 0, width: 50, height: 50 }), /x and y/);

		// Paste URL: descarga server-side mockeada, normaliza y valida.
		const mediaCollection = config.collections.find((collection) => collection.slug === 'media')!;
		const remoteSource = await pngFile(40, 30, 'cat.png');
		const publicLookup = async () => [{ address: '93.184.216.34', family: 4 }];
		const fetched = await fetchUploadFromURL({
			src: 'https://example.com/images/cat.png',
			collection: mediaCollection,
			config,
			lookupImpl: publicLookup,
			fetchImpl: async () => new Response(remoteSource.data as unknown as BodyInit, {
				status: 200,
				headers: { 'content-type': 'image/png' },
			}),
		});
		assert.equal(fetched.name, 'cat.png');
		assert.equal(fetched.mimeType, 'image/png');
		assert.equal(fetched.size, remoteSource.size);

		await assert.rejects(
			() => fetchUploadFromURL({
				src: 'https://internal.example.test/image.png',
				collection: mediaCollection,
				config,
				lookupImpl: async () => [{ address: '127.0.0.1', family: 4 }],
				fetchImpl: async () => { throw new Error('must not fetch private hosts'); },
			}),
			/private address/,
		);

		let redirectCalls = 0;
		await assert.rejects(
			() => fetchUploadFromURL({
				src: 'https://example.com/redirect.png',
				collection: mediaCollection,
				config,
				lookupImpl: publicLookup,
				fetchImpl: async () => {
					redirectCalls += 1;
					return new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/secret.png' } });
				},
			}),
			/private address/,
		);
		assert.equal(redirectCalls, 1);

		await assert.rejects(
			() => fetchUploadFromURL({
				src: 'https://evil.test/cat.png',
				collection: {
					...mediaCollection,
					upload: { ...(mediaCollection.upload as object), pasteURL: { allowList: [{ hostname: 'trusted.test', pathname: '/images/*', protocol: 'https' }] } },
				},
				config,
				lookupImpl: publicLookup,
				fetchImpl: async () => new Response(remoteSource.data as unknown as BodyInit, { status: 200, headers: { 'content-type': 'image/png' } }),
			}),
			/not allowed/,
		);
		await assert.rejects(
			() => fetchUploadFromURL({
				src: 'https://example.com/cat.png',
				collection: mediaCollection,
				config: { ...config, upload: { limits: { fileSize: 10 } } },
				lookupImpl: publicLookup,
				fetchImpl: async () => new Response(remoteSource.data as unknown as BodyInit, { status: 200, headers: { 'content-type': 'image/png', 'content-length': String(remoteSource.size) } }),
			}),
			/exceeds/,
		);
		await assert.rejects(
			() => fetchUploadFromURL({
				src: 'https://example.com/cat.png',
				collection: { ...mediaCollection, upload: { ...(mediaCollection.upload as object), pasteURL: false } },
				config,
				lookupImpl: publicLookup,
				fetchImpl: async () => new Response(remoteSource.data as unknown as BodyInit, { status: 200 }),
			}),
			/disabled/,
		);
		await assert.rejects(
			() => fetchUploadFromURL({
				src: 'file:///etc/passwd',
				collection: mediaCollection,
				config,
				lookupImpl: publicLookup,
				fetchImpl: async () => new Response('nope'),
			}),
			/http and https/,
		);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});
