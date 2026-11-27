import { it } from 'vitest';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { CollectionField, FlexiCmsConfig, UploadFileInput, UploadStorageAdapter } from '@flexicms/core/flexi';
import type { DatabaseAdapter, ListOptions, Where } from '@flexicms/db';
import { createFlexicms } from '@flexicms/core/local-api';
import { normalizeUploadFile, readLocalUpload } from '@flexicms/core/uploads/storage';
import { parseUploadMultipart } from '@flexicms/core/uploads/multipart';
import { serveUploadFile } from '@flexicms/core/uploads/endpoint';
import { adminThumbnailURL, removeUpload } from '@flexicms/core/uploads/runtime';

class MemoryDatabase implements DatabaseAdapter {
	private tables = new Map<string, Map<string, Record<string, unknown>>>();
	failCreateFor: string | null = null;
	failUpdateFor: string | null = null;
	failDeleteFor: string | null = null;

	async tableExists(name: string): Promise<boolean> { return this.tables.has(name); }
	async createTable(name: string, _fields: CollectionField[]): Promise<void> { this.tables.set(name, new Map()); }
	async ensureColumns(_name: string, _fields: CollectionField[]): Promise<void> {}
	async ensureIndexes(_name: string, _fields: CollectionField[]): Promise<void> {}
	async listColumns(name: string): Promise<{ column: string; type: string }[]> { return [...(this.tables.get(name)?.values().next().value ? Object.keys(this.tables.get(name)!.values().next().value!) : [])].map((column) => ({ column, type: 'unknown' })); }
	async dropColumn(_name: string, _column: string): Promise<void> {}

	async list(name: string, options: ListOptions = {}): Promise<Record<string, unknown>[]> {
		const rows = [...(this.tables.get(name)?.values() ?? [])].filter((row) => matches(row, options.where));
		if (options.sort?.length) {
			rows.sort((a, b) => {
				for (const key of options.sort ?? []) {
					const order = String(a[key.field] ?? '').localeCompare(String(b[key.field] ?? ''));
					if (order !== 0) return key.direction === 'asc' ? order : -order;
				}
				return 0;
			});
		}
		const sliced = rows.slice(options.offset ?? 0, options.limit && options.limit > 0 ? (options.offset ?? 0) + options.limit : undefined);
		return sliced.map((row) => ({ ...row }));
	}

	async get(name: string, id: string | number): Promise<Record<string, unknown> | null> {
		const row = this.tables.get(name)?.get(String(id));
		return row ? { ...row } : null;
	}

	async count(name: string, where?: Where): Promise<number> {
		return [...(this.tables.get(name)?.values() ?? [])].filter((row) => matches(row, where)).length;
	}

	async create(name: string, data: Record<string, unknown>): Promise<Record<string, unknown>> {
		if (this.failCreateFor === name) {
			this.failCreateFor = null;
			throw new Error(`simulated database create failure: ${name}`);
		}
		const table = this.tables.get(name);
		if (!table) throw new Error(`missing table: ${name}`);
		const now = new Date();
		const row: Record<string, unknown> = { ...data, createdAt: now, updatedAt: now };
		table.set(String(row.id), row);
		return { ...row };
	}

	async update(name: string, id: string | number, data: Record<string, unknown>): Promise<Record<string, unknown> | null> {
		if (this.failUpdateFor === name) {
			this.failUpdateFor = null;
			throw new Error(`simulated database update failure: ${name}`);
		}
		const table = this.tables.get(name);
		const current = table?.get(String(id));
		if (!table || !current) return null;
		const row = { ...current, ...data, updatedAt: new Date() };
		table.set(String(id), row);
		return { ...row };
	}

	async delete(name: string, id: string | number): Promise<Record<string, unknown> | null> {
		if (this.failDeleteFor === name) {
			this.failDeleteFor = null;
			throw new Error(`simulated database delete failure: ${name}`);
		}
		const table = this.tables.get(name);
		const row = table?.get(String(id));
		if (!table || !row) return null;
		table.delete(String(id));
		return { ...row };
	}
}

function matches(row: Record<string, unknown>, where?: Where): boolean {
	if (!where) return true;
	for (const [key, expected] of Object.entries(where)) {
		if (key === 'and' && Array.isArray(expected)) {
			if (!(expected as Where[]).every((part) => matches(row, part))) return false;
			continue;
		}
		if (key === 'or' && Array.isArray(expected)) {
			if (!(expected as Where[]).some((part) => matches(row, part))) return false;
			continue;
		}
		const value = row[key];
		if (expected && typeof expected === 'object' && !Array.isArray(expected)) {
			const filter = expected as { equals?: unknown; exists?: boolean };
			if (filter.equals !== undefined && value !== filter.equals) return false;
			if (filter.exists !== undefined && (value !== undefined) !== filter.exists) return false;
		} else if (value !== expected) return false;
	}
	return true;
}

const file = (name: string, value: string): UploadFileInput => {
	const data = new TextEncoder().encode(value);
	return { name, size: data.byteLength, mimeType: 'text/plain', data };
};

async function main(): Promise<void> {
	const root = await mkdtemp(join(tmpdir(), 'flexicms-uploads-'));
	try {
		const db = new MemoryDatabase();
		const adapterCalls = { put: 0, get: 0, delete: 0 };
		const adapterObjects = new Map<string, { data: Uint8Array; mimeType: string }>();
		let failPutFilename: string | null = null;
		let failDeleteKey: string | null = null;
		const trackingAdapter: UploadStorageAdapter = {
			name: 'test-memory',
			async put({ key, file }) {
				adapterCalls.put += 1;
				if (failPutFilename === file.name) {
					failPutFilename = null;
					throw new Error(`simulated storage put failure: ${file.name}`);
				}
				adapterObjects.set(key, { data: file.data.slice(), mimeType: file.mimeType });
			},
			async get({ key }) {
				adapterCalls.get += 1;
				const stored = adapterObjects.get(key);
				if (!stored) return null;
				return {
					stream: new ReadableStream<Uint8Array>({
						start(controller) {
							controller.enqueue(stored.data.slice());
							controller.close();
						},
					}),
					contentType: stored.mimeType,
					contentLength: stored.data.byteLength,
				};
			},
			async delete({ key }) {
				adapterCalls.delete += 1;
				if (failDeleteKey === key) {
					failDeleteKey = null;
					throw new Error(`simulated storage delete failure: ${key}`);
				}
				adapterObjects.delete(key);
			},
		};
		const config: FlexiCmsConfig = {
			name: 'upload-test',
			db,
			collections: [
				{ slug: 'media', labels: { singular: 'Media', plural: 'Media' }, access: { read: () => true }, upload: { staticDir: join(root, 'storage') }, fields: [] },
				{ slug: 'tracked-media', labels: { singular: 'Tracked Media', plural: 'Tracked Media' }, access: { read: () => true }, upload: { adapter: trackingAdapter }, fields: [] },
				{ slug: 'image-media', labels: { singular: 'Image Media', plural: 'Image Media' }, access: { read: () => true }, upload: { staticDir: join(root, 'image-storage'), imageSizes: { thumbnail: { width: 10, height: 10 }, card: { width: 20, height: 20 }, cover: { width: 10, height: 10, fit: 'cover' } }, adminThumbnail: 'thumbnail' }, fields: [] },
				{ slug: 'failing-image-media', labels: { singular: 'Failing Image Media', plural: 'Failing Image Media' }, access: { read: () => true }, upload: { adapter: trackingAdapter, imageSizes: { thumbnail: { width: 10, height: 10 }, card: { width: 20, height: 20 } } }, fields: [] },
				{ slug: 'private-media', labels: { singular: 'Private Media', plural: 'Private Media' }, upload: { staticDir: join(root, 'private') }, access: { read: () => false }, fields: [] },
				{ slug: 'optional-media', labels: { singular: 'Optional Media', plural: 'Optional Media' }, access: { read: () => true }, upload: { staticDir: join(root, 'optional-storage'), filesRequiredOnCreate: false, hideRemoveFile: true }, fields: [{ name: 'title', type: 'text' }] },
				{ slug: 'plain', labels: { singular: 'Plain', plural: 'Plain' }, fields: [{ name: 'filename', type: 'text' }] },
			],
		};
		const flexicms = createFlexicms(config);

		const created = await flexicms.create({ collection: 'media', data: { alt: 'Upload test' }, file: file('hello.txt', 'hello upload') });
		assert.equal(created.filename, 'hello.txt');
		assert.equal(created.mimeType, 'text/plain');
		assert.equal(created.filesize, 12);
		assert.equal(created.url, `/api/media/${created.id}/file/hello.txt`);
		assert.equal('storageKey' in created, false);
		const raw = await db.get('media', String(created.id));
		assert.equal(typeof raw?.storageKey, 'string');
		const originalKey = String(raw?.storageKey);
		const stored = await readLocalUpload(originalKey, { collectionSlug: 'media', staticDir: join(root, 'storage') });
		assert.ok(stored);
		const chunks: Uint8Array[] = [];
		for await (const chunk of stored!.stream) chunks.push(chunk);
		assert.equal(new TextDecoder().decode(Buffer.concat(chunks)), 'hello upload');

		const mediaCollection = config.collections.find((collection) => collection.slug === 'media')!;
		const fileRequest = (path: string) => new Request(`http://localhost${path}`);
		const legacyResponse = await serveUploadFile({
			collection: mediaCollection, config, flexicms, id: String(created.id), request: fileRequest(String(created.url)), user: null,
		});
		assert.equal(legacyResponse.status, 200);
		assert.equal(await legacyResponse.text(), 'hello upload');
		const canonicalResponse = await serveUploadFile({
			collection: mediaCollection, config, flexicms, id: String(created.id), filename: 'hello.txt', request: fileRequest(String(created.url)), user: null,
		});
		assert.equal(canonicalResponse.status, 200);
		assert.equal(await canonicalResponse.text(), 'hello upload');
		const wrongFilenameResponse = await serveUploadFile({
			collection: mediaCollection, config, flexicms, id: String(created.id), filename: 'wrong.txt', request: fileRequest('/api/media/test/file/wrong.txt'), user: null,
		});
		assert.equal(wrongFilenameResponse.status, 308);
		assert.equal(wrongFilenameResponse.headers.get('location'), created.url);
		const missingResponse = await serveUploadFile({
			collection: mediaCollection, config, flexicms, id: 'missing-id', filename: 'anything.png', request: fileRequest('/api/media/missing-id/file/anything.png'), user: null,
		});
		assert.equal(missingResponse.status, 404);
		const privateDoc = await flexicms.create({ collection: 'private-media', data: {}, file: file('private.txt', 'private') });
		const privateResponse = await serveUploadFile({
			collection: config.collections.find((collection) => collection.slug === 'private-media')!,
			config,
			flexicms,
			id: String(privateDoc.id),
			filename: 'wrong.txt',
			request: fileRequest(`/api/private-media/${privateDoc.id}/file/wrong.txt`),
			user: null,
		});
		assert.equal(privateResponse.status, 403);

		const renamed = await flexicms.update({ collection: 'media', id: String(created.id), data: { filename: 'renamed.txt' } });
		assert.ok(!('docs' in renamed));
		const renamedDoc = renamed as Record<string, unknown>;
		assert.equal(renamedDoc.filename, 'renamed.txt');
		assert.equal(renamedDoc.url, `/api/media/${created.id}/file/renamed.txt`);
		const renamedRaw = await db.get('media', String(created.id));
		assert.equal(renamedRaw?.storageKey, originalKey);
		const renamedOldUrlResponse = await serveUploadFile({
			collection: mediaCollection,
			config,
			flexicms,
			id: String(created.id),
			filename: 'hello.txt',
			request: fileRequest(String(created.url)),
			user: null,
		});
		assert.equal(renamedOldUrlResponse.status, 308);
		assert.equal(renamedOldUrlResponse.headers.get('location'), renamedDoc.url);
		const renamedCanonicalResponse = await serveUploadFile({
			collection: mediaCollection,
			config,
			flexicms,
			id: String(created.id),
			filename: 'renamed.txt',
			request: fileRequest(String(renamedDoc.url)),
			user: null,
		});
		assert.equal(renamedCanonicalResponse.status, 200);
		assert.equal(await renamedCanonicalResponse.text(), 'hello upload');

		const trackedDoc = await flexicms.create({ collection: 'tracked-media', data: {}, file: file('tracked.txt', 'tracked bytes') });
		const trackedRaw = await db.get('tracked-media', String(trackedDoc.id));
		const trackedKey = String(trackedRaw?.storageKey);
		assert.equal(adapterCalls.put, 1);
		adapterCalls.put = 0;
		adapterCalls.get = 0;
		adapterCalls.delete = 0;
		const trackedRenamed = await flexicms.update({ collection: 'tracked-media', id: String(trackedDoc.id), data: { filename: 'tracked-renamed.txt' } });
		assert.ok(!('docs' in trackedRenamed));
		const trackedRenamedDoc = trackedRenamed as Record<string, unknown>;
		assert.equal(trackedRenamedDoc.filename, 'tracked-renamed.txt');
		assert.equal(trackedRenamedDoc.url, `/api/tracked-media/${trackedDoc.id}/file/tracked-renamed.txt`);
		assert.deepEqual(adapterCalls, { put: 0, get: 0, delete: 0 });
		assert.equal((await db.get('tracked-media', String(trackedDoc.id)))?.storageKey, trackedKey);

		const removableDoc = await flexicms.create({ collection: 'tracked-media', data: {}, file: file('remove-me.txt', 'remove only the binary') });
		const removableRaw = await db.get('tracked-media', String(removableDoc.id));
		const removableKey = String(removableRaw?.storageKey);
		adapterCalls.delete = 0;
		db.failUpdateFor = 'tracked-media';
		await assert.rejects(
			() => flexicms.removeUploadFile({ collection: 'tracked-media', id: String(removableDoc.id) }),
			/simulated database update failure/,
		);
		assert.equal((await db.get('tracked-media', String(removableDoc.id)))?.storageKey, removableKey);
		assert.equal(adapterObjects.has(removableKey), true);
		assert.equal(adapterCalls.delete, 0, 'Storage must remain intact when removing file metadata fails to persist.');

		const removedFileDoc = await flexicms.removeUploadFile({ collection: 'tracked-media', id: String(removableDoc.id) });
		assert.equal(removedFileDoc.id, removableDoc.id);
		assert.equal(removedFileDoc.filename, null);
		assert.equal(removedFileDoc.storageKey, undefined);
		assert.equal(removedFileDoc.url, undefined);
		assert.ok(await db.get('tracked-media', String(removableDoc.id)), 'Removing a file must preserve its document.');
		assert.equal((await db.get('tracked-media', String(removableDoc.id)))?.storageKey, null);
		assert.equal(adapterObjects.has(removableKey), false);
		assert.equal(adapterCalls.delete, 1);

		const collisionOne = await flexicms.create({ collection: 'tracked-media', data: {}, file: file('same-name.txt', 'first object') });
		const collisionTwo = await flexicms.create({ collection: 'tracked-media', data: {}, file: file('same-name.txt', 'second object') });
		const collisionOneKey = String((await db.get('tracked-media', String(collisionOne.id)))?.storageKey);
		const collisionTwoKey = String((await db.get('tracked-media', String(collisionTwo.id)))?.storageKey);
		assert.notEqual(collisionOneKey, collisionTwoKey);
		assert.equal(new TextDecoder().decode(adapterObjects.get(collisionOneKey)?.data), 'first object');
		assert.equal(new TextDecoder().decode(adapterObjects.get(collisionTwoKey)?.data), 'second object');
		await flexicms.delete({ collection: 'tracked-media', id: String(collisionOne.id) });
		await flexicms.delete({ collection: 'tracked-media', id: String(collisionTwo.id) });

		await assert.rejects(
			() => flexicms.update({ collection: 'media', id: String(created.id), data: { filename: '../unsafe.txt' } }),
			/traversal/,
		);
		await assert.rejects(
			() => flexicms.update({ collection: 'media', id: String(created.id), data: { filename: 'other.txt' }, file: file('replacement.txt', 'replacement') }),
			/cannot be set explicitly/,
		);

		const replacementPath = join(root, 'replacement.txt');
		await writeFile(replacementPath, 'replacement bytes');
		const updated = await flexicms.update({ collection: 'media', id: String(created.id), data: {}, filePath: replacementPath });
		assert.ok(!('docs' in updated));
		const updatedDoc = updated as Record<string, unknown>;
		assert.equal(updatedDoc.filename, 'replacement.txt');
		assert.equal(updatedDoc.filesize, 17);
		assert.equal(await readLocalUpload(originalKey, { collectionSlug: 'media', staticDir: join(root, 'storage') }), null);
		const replaced = await db.get('media', String(created.id));
		const replacementKey = String(replaced?.storageKey);
		assert.notEqual(replacementKey, originalKey);

		await flexicms.delete({ collection: 'media', id: String(created.id) });
		assert.equal(await readLocalUpload(replacementKey, { collectionSlug: 'media', staticDir: join(root, 'storage') }), null);

		const imageBytes = new Uint8Array(await sharp({ create: { width: 40, height: 20, channels: 4, background: '#ff0000' } }).png().toBuffer());
		const adapterKeysBeforeFailedCreate = new Set(adapterObjects.keys());
		adapterCalls.put = 0;
		adapterCalls.delete = 0;
		db.failCreateFor = 'failing-image-media';
		await assert.rejects(
			() => flexicms.create({
				collection: 'failing-image-media',
				data: {},
				file: { name: 'failed.png', size: imageBytes.byteLength, mimeType: 'image/png', data: imageBytes },
			}),
			/simulated database create failure/,
		);
		assert.equal(adapterCalls.put, 3);
		assert.equal(adapterCalls.delete, 3);
		assert.deepEqual(new Set(adapterObjects.keys()), adapterKeysBeforeFailedCreate);

		const failureLifecycleDoc = await flexicms.create({
			collection: 'failing-image-media',
			data: {},
			file: { name: 'preserved.png', size: imageBytes.byteLength, mimeType: 'image/png', data: imageBytes },
		});
		const failureLifecycleRawBefore = await db.get('failing-image-media', String(failureLifecycleDoc.id));
		assert.ok(failureLifecycleRawBefore);
		const preservedKeys = [
			String(failureLifecycleRawBefore.storageKey),
			...Object.values(failureLifecycleRawBefore.sizes as Record<string, Record<string, unknown>>).map((size) => String(size.storageKey)),
		];
		const adapterObjectsBeforeReplace = new Map(
			[...adapterObjects.entries()].map(([key, object]) => [key, { ...object, data: object.data.slice() }]),
		);
		adapterCalls.put = 0;
		adapterCalls.delete = 0;
		failPutFilename = 'storage-failure-card.png';
		await assert.rejects(
			() => flexicms.update({
				collection: 'failing-image-media',
				id: String(failureLifecycleDoc.id),
				data: {},
				file: { name: 'storage-failure.png', size: imageBytes.byteLength, mimeType: 'image/png', data: imageBytes },
			}),
			/simulated storage put failure/,
		);
		assert.equal(adapterCalls.put, 3);
		assert.equal(adapterCalls.delete, 3);
		assert.deepEqual(adapterObjects, adapterObjectsBeforeReplace);
		const afterStorageFailure = await db.get('failing-image-media', String(failureLifecycleDoc.id));
		assert.equal(afterStorageFailure?.filename, failureLifecycleRawBefore.filename);
		assert.equal(afterStorageFailure?.storageKey, failureLifecycleRawBefore.storageKey);
		assert.deepEqual(afterStorageFailure?.sizes, failureLifecycleRawBefore.sizes);
		for (const key of preservedKeys) assert.equal(adapterObjects.has(key), true);

		adapterCalls.put = 0;
		adapterCalls.delete = 0;
		db.failUpdateFor = 'failing-image-media';
		await assert.rejects(
			() => flexicms.update({
				collection: 'failing-image-media',
				id: String(failureLifecycleDoc.id),
				data: {},
				file: { name: 'database-failure.png', size: imageBytes.byteLength, mimeType: 'image/png', data: imageBytes },
			}),
			/simulated database update failure/,
		);
		assert.equal(adapterCalls.put, 3);
		assert.equal(adapterCalls.delete, 3);
		assert.deepEqual(adapterObjects, adapterObjectsBeforeReplace);
		const afterDatabaseFailure = await db.get('failing-image-media', String(failureLifecycleDoc.id));
		assert.equal(afterDatabaseFailure?.filename, failureLifecycleRawBefore.filename);
		assert.equal(afterDatabaseFailure?.storageKey, failureLifecycleRawBefore.storageKey);
		assert.deepEqual(afterDatabaseFailure?.sizes, failureLifecycleRawBefore.sizes);
		for (const key of preservedKeys) assert.equal(adapterObjects.has(key), true);

		const failingDeleteKey = preservedKeys[1]!;
		failDeleteKey = failingDeleteKey;
		adapterCalls.delete = 0;
		const loggedErrors: unknown[][] = [];
		const originalConsoleError = console.error;
		console.error = (...args: unknown[]) => loggedErrors.push(args);
		try {
			await flexicms.delete({ collection: 'failing-image-media', id: String(failureLifecycleDoc.id) });
		} finally {
			console.error = originalConsoleError;
		}
		assert.equal(await db.get('failing-image-media', String(failureLifecycleDoc.id)), null);
		assert.equal(adapterCalls.delete, 3);
		for (const key of preservedKeys) assert.equal(adapterObjects.has(key), key === failingDeleteKey);
		assert.ok(loggedErrors.some(([message, details]) =>
			message === 'Failed to remove stored upload after document deletion.'
			&& typeof details === 'object'
			&& details !== null
			&& 'error' in details
			&& details.error instanceof AggregateError
			&& details.error.message.includes(failingDeleteKey),
		), 'Expected failed object cleanup to be logged with its storage key.');

		const failingImageCollection = config.collections.find((collection) => collection.slug === 'failing-image-media')!;
		await removeUpload({
			collection: failingImageCollection,
			storageKey: String(failureLifecycleRawBefore.storageKey),
			storageAdapter: String(failureLifecycleRawBefore.storageAdapter),
			sizes: failureLifecycleRawBefore.sizes,
		});
		assert.equal(adapterCalls.delete, 6);
		for (const key of preservedKeys) assert.equal(adapterObjects.has(key), false);

		const cleanupFailureDoc = await flexicms.create({
			collection: 'failing-image-media',
			data: {},
			file: { name: 'cleanup-before.png', size: imageBytes.byteLength, mimeType: 'image/png', data: imageBytes },
		});
		const cleanupFailureRawBefore = await db.get('failing-image-media', String(cleanupFailureDoc.id));
		assert.ok(cleanupFailureRawBefore);
		const cleanupPreviousKeys = [
			String(cleanupFailureRawBefore.storageKey),
			...Object.values(cleanupFailureRawBefore.sizes as Record<string, Record<string, unknown>>).map((size) => String(size.storageKey)),
		];

		db.failDeleteFor = 'failing-image-media';
		adapterCalls.delete = 0;
		await assert.rejects(
			() => flexicms.delete({ collection: 'failing-image-media', id: String(cleanupFailureDoc.id) }),
			/simulated database delete failure/,
		);
		assert.ok(await db.get('failing-image-media', String(cleanupFailureDoc.id)));
		assert.equal(adapterCalls.delete, 0, 'Storage must not be touched when the database delete fails.');
		for (const key of cleanupPreviousKeys) assert.equal(adapterObjects.has(key), true);

		const failedCleanupKey = cleanupPreviousKeys[1]!;
		failDeleteKey = failedCleanupKey;
		adapterCalls.put = 0;
		adapterCalls.delete = 0;
		const replacementCleanupLogs: unknown[][] = [];
		const consoleErrorBeforeReplacement = console.error;
		console.error = (...args: unknown[]) => replacementCleanupLogs.push(args);
		let cleanupReplacement: Record<string, unknown>;
		try {
			const updated = await flexicms.update({
				collection: 'failing-image-media',
				id: String(cleanupFailureDoc.id),
				data: {},
				file: { name: 'cleanup-after.png', size: imageBytes.byteLength, mimeType: 'image/png', data: imageBytes },
			});
			assert.ok(!('docs' in updated));
			cleanupReplacement = updated as Record<string, unknown>;
		} finally {
			console.error = consoleErrorBeforeReplacement;
		}
		assert.equal(cleanupReplacement.filename, 'cleanup-after.png');
		const cleanupFailureRawAfter = await db.get('failing-image-media', String(cleanupFailureDoc.id));
		assert.ok(cleanupFailureRawAfter);
		const cleanupReplacementKeys = [
			String(cleanupFailureRawAfter.storageKey),
			...Object.values(cleanupFailureRawAfter.sizes as Record<string, Record<string, unknown>>).map((size) => String(size.storageKey)),
		];
		assert.notDeepEqual(cleanupReplacementKeys, cleanupPreviousKeys);
		for (const key of cleanupPreviousKeys) assert.equal(adapterObjects.has(key), key === failedCleanupKey);
		for (const key of cleanupReplacementKeys) assert.equal(adapterObjects.has(key), true);
		assert.ok(replacementCleanupLogs.some(([message, details]) =>
			message === 'Failed to remove previous upload after replacement.'
			&& typeof details === 'object'
			&& details !== null
			&& 'error' in details
			&& details.error instanceof AggregateError
			&& details.error.message.includes(failedCleanupKey),
		), 'Expected failed replace cleanup to be logged with the orphan storage key.');

		await removeUpload({
			collection: failingImageCollection,
			storageKey: String(cleanupFailureRawBefore.storageKey),
			storageAdapter: String(cleanupFailureRawBefore.storageAdapter),
			sizes: cleanupFailureRawBefore.sizes,
		});
		for (const key of cleanupPreviousKeys) assert.equal(adapterObjects.has(key), false);
		for (const key of cleanupReplacementKeys) assert.equal(adapterObjects.has(key), true);

		adapterObjects.delete(cleanupReplacementKeys[0]!);
		await flexicms.delete({ collection: 'failing-image-media', id: String(cleanupFailureDoc.id) });
		assert.equal(await db.get('failing-image-media', String(cleanupFailureDoc.id)), null);
		for (const key of cleanupReplacementKeys) assert.equal(adapterObjects.has(key), false);

		const imageDoc = await flexicms.create({
			collection: 'image-media',
			data: {},
			file: { name: 'banner.png', size: imageBytes.byteLength, mimeType: 'image/png', data: imageBytes },
		});
		assert.equal(imageDoc.width, 40);
		assert.equal(imageDoc.height, 20);
		assert.equal('storageKey' in imageDoc, false);
		const publicSizes = imageDoc.sizes as Record<string, Record<string, unknown>>;
		assert.deepEqual(Object.keys(publicSizes).sort(), ['card', 'cover', 'thumbnail']);
		assert.equal(publicSizes.thumbnail.width, 10);
		assert.equal(publicSizes.thumbnail.height, 5);
		assert.equal(publicSizes.card.width, 20);
		assert.equal(publicSizes.card.height, 10);
		assert.equal(publicSizes.cover.width, 10);
		assert.equal(publicSizes.cover.height, 10);
		assert.equal(publicSizes.cover.filename, 'banner-cover.png');
		assert.equal(publicSizes.thumbnail.filename, 'banner-thumbnail.png');
		assert.equal(publicSizes.thumbnail.url, `/api/image-media/${imageDoc.id}/file/banner-thumbnail.png?size=thumbnail`);
		assert.equal(await adminThumbnailURL(config.collections.find((collection) => collection.slug === 'image-media')!, imageDoc, config), publicSizes.thumbnail.url);
		assert.equal('storageKey' in publicSizes.thumbnail, false);
		assert.equal('storageAdapter' in publicSizes.thumbnail, false);
		const callbackCollection = {
			...config.collections.find((collection) => collection.slug === 'image-media')!,
			upload: {
				...config.collections.find((collection) => collection.slug === 'image-media')!.upload as Exclude<FlexiCmsConfig['collections'][number]['upload'], true | undefined>,
				adminThumbnail: ({ doc }: { doc: Record<string, unknown> }) => String((doc.sizes as Record<string, Record<string, unknown>>).card?.url),
			},
		};
		assert.equal(await adminThumbnailURL(callbackCollection, imageDoc, config), publicSizes.card.url);

		const rawImageDoc = await db.get('image-media', String(imageDoc.id));
		const rawSizes = rawImageDoc?.sizes as Record<string, Record<string, unknown>>;
		const originalImageKey = String(rawImageDoc?.storageKey);
		const originalThumbnailKey = String(rawSizes.thumbnail?.storageKey);
		const originalCardKey = String(rawSizes.card?.storageKey);
		const originalCoverKey = String(rawSizes.cover?.storageKey);
		assert.equal(typeof rawSizes.thumbnail?.storageKey, 'string');
		assert.equal(typeof rawSizes.card?.storageKey, 'string');
		assert.equal(typeof rawSizes.cover?.storageKey, 'string');
		assert.ok(originalImageKey && originalThumbnailKey && originalCardKey && originalCoverKey);
		const originalStoredImage = await readLocalUpload(originalImageKey, {
			collectionSlug: 'image-media',
			staticDir: join(root, 'image-storage'),
		});
		assert.ok(originalStoredImage);
		const originalChunks: Uint8Array[] = [];
		for await (const chunk of originalStoredImage!.stream) originalChunks.push(chunk);
		assert.deepEqual(Buffer.concat(originalChunks), Buffer.from(imageBytes));

		const imageCollection = config.collections.find((collection) => collection.slug === 'image-media')!;
		const publicImageRead = await flexicms.findByID({ collection: 'image-media', id: String(imageDoc.id) });
		const publicReadSizes = publicImageRead?.sizes as Record<string, Record<string, unknown>>;
		assert.equal(publicReadSizes.thumbnail.url, publicSizes.thumbnail.url);
		assert.equal('storageKey' in publicReadSizes.thumbnail, false);
		const imageForServing = await flexicms.findByID({ collection: 'image-media', id: String(imageDoc.id), showHiddenFields: true });
		assert.ok(imageForServing?.sizes && Object.hasOwn(imageForServing.sizes as object, 'thumbnail'), JSON.stringify({ rawSizes, imageForServing }));
		assert.equal((imageForServing.sizes as Record<string, Record<string, unknown>>).thumbnail.storageKey, originalThumbnailKey);
		const thumbnailResponse = await serveUploadFile({
			collection: imageCollection,
			config,
			flexicms,
			id: String(imageDoc.id),
			filename: String(publicSizes.thumbnail.filename),
			request: fileRequest(String(publicSizes.thumbnail.url)),
			user: null,
		});
		assert.equal(thumbnailResponse.status, 200, await thumbnailResponse.clone().text());
		const thumbnailBytes = new Uint8Array(await thumbnailResponse.arrayBuffer());
		assert.equal((await sharp(thumbnailBytes).metadata()).width, 10);
		assert.equal((await sharp(thumbnailBytes).metadata()).height, 5);
		const coverResponse = await serveUploadFile({
			collection: imageCollection,
			config,
			flexicms,
			id: String(imageDoc.id),
			filename: String(publicSizes.cover.filename),
			request: fileRequest(String(publicSizes.cover.url)),
			user: null,
		});
		assert.equal(coverResponse.status, 200);
		const coverBytes = new Uint8Array(await coverResponse.arrayBuffer());
		assert.equal((await sharp(coverBytes).metadata()).width, 10);
		assert.equal((await sharp(coverBytes).metadata()).height, 10);

		const renamedImage = await flexicms.update({ collection: 'image-media', id: String(imageDoc.id), data: { filename: 'cover.png' } });
		assert.ok(!('docs' in renamedImage));
		const renamedImageDoc = renamedImage as Record<string, unknown>;
		const renamedSizes = renamedImageDoc.sizes as Record<string, Record<string, unknown>>;
		assert.equal(renamedSizes.thumbnail.filename, 'cover-thumbnail.png');
		assert.equal(renamedSizes.thumbnail.url, `/api/image-media/${imageDoc.id}/file/cover-thumbnail.png?size=thumbnail`);
		assert.equal((await db.get('image-media', String(imageDoc.id)))?.storageKey, originalImageKey);
		assert.equal((await db.get('image-media', String(imageDoc.id)))?.sizes && ((await db.get('image-media', String(imageDoc.id)))?.sizes as Record<string, Record<string, unknown>>).thumbnail?.storageKey, originalThumbnailKey);

		const obsoleteThumbnailResponse = await serveUploadFile({
			collection: imageCollection,
			config,
			flexicms,
			id: String(imageDoc.id),
			filename: 'banner-thumbnail.png',
			request: fileRequest(`/api/image-media/${imageDoc.id}/file/banner-thumbnail.png?size=thumbnail`),
			user: null,
		});
		assert.equal(obsoleteThumbnailResponse.status, 308);
		assert.equal(obsoleteThumbnailResponse.headers.get('location'), renamedSizes.thumbnail.url);

		const replacementBytes = new Uint8Array(await sharp({ create: { width: 12, height: 8, channels: 4, background: '#00ff00' } }).png().toBuffer());
		const imageReplacement = await flexicms.update({
			collection: 'image-media',
			id: String(imageDoc.id),
			data: {},
			file: { name: 'replacement.png', size: replacementBytes.byteLength, mimeType: 'image/png', data: replacementBytes },
		});
		assert.ok(!('docs' in imageReplacement));
		assert.equal((imageReplacement as Record<string, unknown>).width, 12);
		assert.equal((imageReplacement as Record<string, unknown>).height, 8);
		for (const key of [originalImageKey, originalThumbnailKey, originalCardKey, originalCoverKey]) {
			assert.equal(await readLocalUpload(key, { collectionSlug: 'image-media', staticDir: join(root, 'image-storage') }), null);
		}
		const replacedImageRaw = await db.get('image-media', String(imageDoc.id));
		const replacedImageSizes = replacedImageRaw?.sizes as Record<string, Record<string, unknown>>;
		const replacementKeys = [String(replacedImageRaw?.storageKey), String(replacedImageSizes.thumbnail?.storageKey), String(replacedImageSizes.card?.storageKey), String(replacedImageSizes.cover?.storageKey)];
		await flexicms.delete({ collection: 'image-media', id: String(imageDoc.id) });
		for (const key of replacementKeys) {
			assert.equal(await readLocalUpload(key, { collectionSlug: 'image-media', staticDir: join(root, 'image-storage') }), null);
		}

		await assert.rejects(() => normalizeUploadFile(file('not-image.png', 'plain text'), { mimeTypes: ['image/*'] }), /not allowed|does not match/);
		await assert.rejects(() => normalizeUploadFile({ ...file('too-large.txt', '12345'), size: 5 }, { maxBytes: 4 }), /maximum allowed size/);
		await assert.rejects(() => normalizeUploadFile(file('../escape.txt', 'safe'), {}), /traversal/);

		const form = new FormData();
		form.set('_payload', JSON.stringify({ alt: 'from multipart' }));
		form.set('file', new File([new TextEncoder().encode('multipart')], 'multipart.txt', { type: 'text/plain' }));
		const parsed = await parseUploadMultipart(new Request('http://localhost/api/media', { method: 'POST', body: form }), config);
		assert.deepEqual(parsed.data, { alt: 'from multipart' });
		assert.equal(parsed.file?.name, 'multipart.txt');
		assert.equal(new TextDecoder().decode(parsed.file!.data), 'multipart');

		const duplicatePayload = new FormData();
		duplicatePayload.append('_payload', JSON.stringify({ alt: 'first' }));
		duplicatePayload.append('_payload', JSON.stringify({ alt: 'second' }));
		await assert.rejects(
			() => parseUploadMultipart(new Request('http://localhost/api/media', { method: 'POST', body: duplicatePayload }), config),
			/Only one multipart "_payload" field/,
		);
		const missingPayload = new FormData();
		missingPayload.set('file', new File([new TextEncoder().encode('missing payload')], 'missing.txt', { type: 'text/plain' }));
		await assert.rejects(
			() => parseUploadMultipart(new Request('http://localhost/api/media', { method: 'POST', body: missingPayload }), config),
			/"_payload" field is required/,
		);

		await assert.rejects(
			() => flexicms.create({ collection: 'media', data: {} }),
			/A file is required/,
		);
		await assert.rejects(
			() => flexicms.create({ collection: 'media', data: { filename: 'provided.txt' }, file: file('actual.txt', 'content') }),
			/cannot be set during create/,
		);
		await assert.rejects(
			() => flexicms.create({ collection: 'media', data: {}, file: file('one.txt', 'one'), filePath: 'ignored.txt' }),
			/Provide either file or filePath, not both/,
		);
		await assert.rejects(
			() => flexicms.create({ collection: 'plain', data: {}, file: file('one.txt', 'one') }),
			/does not have uploads enabled/,
		);
		const plain = await flexicms.create({ collection: 'plain', data: { filename: 'business-data.txt' } });
		const plainUpdated = await flexicms.update({ collection: 'plain', id: String(plain.id), data: { filename: 'still-business-data.txt' } });
		assert.equal((plainUpdated as Record<string, unknown>).filename, 'still-business-data.txt');
		await assert.rejects(
			() => flexicms.update({ collection: 'media', where: { id: { equals: String(created.id) } }, data: {}, file: file('multi.txt', 'multi') }),
			/not supported for update operations by where/,
		);
		await assert.rejects(
			() => flexicms.create({ collection: 'media', data: {}, file: file('bad.exe', 'hello') }),
			/unsafe|MIME type/,
		);

		const optionalMedia = await flexicms.create({ collection: 'optional-media', data: { title: 'metadata without a file' } });
		assert.equal(optionalMedia.title, 'metadata without a file');
		assert.equal('filename' in optionalMedia, false);
		assert.equal('storageKey' in optionalMedia, false);
		const optionalRead = await flexicms.findByID({ collection: 'optional-media', id: String(optionalMedia.id), showHiddenFields: true });
		assert.equal(optionalRead?.title, 'metadata without a file');
		assert.equal('filename' in (optionalRead ?? {}), false);
		assert.equal('storageKey' in (optionalRead ?? {}), false);
		const optionalUpdated = await flexicms.update({
			collection: 'optional-media',
			id: String(optionalMedia.id),
			data: { title: 'updated metadata without a file' },
		});
		assert.equal((optionalUpdated as Record<string, unknown>).title, 'updated metadata without a file');
		assert.equal('filename' in (optionalUpdated as Record<string, unknown>), false);
		assert.equal('storageKey' in (optionalUpdated as Record<string, unknown>), false);
		const optionalUpdatedRead = await flexicms.findByID({ collection: 'optional-media', id: String(optionalMedia.id), showHiddenFields: true });
		assert.equal(optionalUpdatedRead?.title, 'updated metadata without a file');
		assert.equal('filename' in (optionalUpdatedRead ?? {}), false);
		assert.equal('storageKey' in (optionalUpdatedRead ?? {}), false);

		const hiddenRemoveFileDoc = await flexicms.create({
			collection: 'optional-media',
			data: { title: 'API deletion remains available' },
			file: file('api-delete.txt', 'server-side delete remains enabled'),
		});
		await flexicms.delete({ collection: 'optional-media', id: String(hiddenRemoveFileDoc.id) });
		assert.equal(await db.get('optional-media', String(hiddenRemoveFileDoc.id)), null);

		console.log('Uploads core checks passed.');
	} finally {
		await rm(root, { recursive: true, force: true });
	}
}

it('uploads: ciclo de vida de archivos y variantes', async () => {
	await main();
});
