import { it } from 'vitest';
/**
 * Integración Local API del field `type: 'upload'` (referencial).
 *
 * Cubre las formas single/polimórfica/`hasMany` contra el pipeline real de
 * create/update (casting, validación, `filterOptions`, `access.read`,
 * populate por depth) con un adapter de base de datos en memoria y storage
 * local temporal. Complementa `upload-field-runtime-test.ts` (casting y
 * validación unitarios) y `upload-field-http-test.ts` (endpoint + Admin).
 */
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { CollectionField, FlexiCmsConfig, UploadFileInput } from '@flexicms/core/flexi';
import type { DatabaseAdapter, ListOptions, Where } from '@flexicms/db';
import { APIError, ValidationError, createFlexicms } from '@flexicms/core/local-api';

const PNG_1X1 = Uint8Array.from(
	Buffer.from(
		'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
		'base64',
	),
);

class MemoryDatabase implements DatabaseAdapter {
	private tables = new Map<string, Map<string, Record<string, unknown>>>();

	async tableExists(name: string): Promise<boolean> { return this.tables.has(name); }
	async createTable(name: string, _fields: CollectionField[]): Promise<void> { if (!this.tables.has(name)) this.tables.set(name, new Map()); }
	async ensureColumns(_name: string, _fields: CollectionField[]): Promise<void> {}
	async ensureIndexes(_name: string, _fields: CollectionField[]): Promise<void> {}
	async listColumns(name: string): Promise<{ column: string; type: string }[]> {
		const table = this.tables.get(name);
		if (!table) return [];
		const first = table.values().next().value as Record<string, unknown> | undefined;
		return first ? Object.keys(first).map((column) => ({ column, type: 'unknown' })) : [];
	}
	async dropColumn(_name: string, _column: string): Promise<void> {}

	async list(name: string, options: ListOptions = {}): Promise<Record<string, unknown>[]> {
		const rows = [...(this.tables.get(name)?.values() ?? [])].filter((row) => matches(row, options.where));
		const sorted = [...rows];
		if (options.sort?.length) {
			sorted.sort((a, b) => {
				for (const key of options.sort ?? []) {
					const order = String(a[key.field] ?? '').localeCompare(String(b[key.field] ?? ''));
					if (order !== 0) return key.direction === 'asc' ? order : -order;
				}
				return 0;
			});
		}
		const start = options.offset ?? 0;
		return sorted
			.slice(start, options.limit && options.limit > 0 ? start + options.limit : undefined)
			// Proyección de columnas como en Postgres: sin ella `filename`/`storageKey`
			// viajarían siempre en la fila y no se probaría `forceSelect` (select R14).
			.map((row) => projectColumns(row, options.select));
	}

	async get(name: string, id: string | number): Promise<Record<string, unknown> | null> {
		const row = this.tables.get(name)?.get(String(id));
		return row ? { ...row } : null;
	}

	async count(name: string, where?: Where): Promise<number> {
		return [...(this.tables.get(name)?.values() ?? [])].filter((row) => matches(row, where)).length;
	}

	async create(name: string, data: Record<string, unknown>): Promise<Record<string, unknown>> {
		const table = this.tables.get(name);
		if (!table) throw new Error(`missing table: ${name}`);
		const now = new Date();
		const row: Record<string, unknown> = { ...data, createdAt: now, updatedAt: now };
		table.set(String(row.id), row);
		return { ...row };
	}

	async update(name: string, id: string | number, data: Record<string, unknown>): Promise<Record<string, unknown> | null> {
		const table = this.tables.get(name);
		const current = table?.get(String(id));
		if (!table || !current) return null;
		const row = { ...current, ...data, updatedAt: new Date() };
		table.set(String(id), row);
		return { ...row };
	}

	async delete(name: string, id: string | number): Promise<Record<string, unknown> | null> {
		const table = this.tables.get(name);
		const row = table?.get(String(id));
		if (!table || !row) return null;
		table.delete(String(id));
		return { ...row };
	}
}

function projectColumns(
	row: Record<string, unknown>,
	select: string[] | undefined,
): Record<string, unknown> {
	if (!select) return { ...row };
	const out: Record<string, unknown> = {};
	for (const column of select) if (column in row) out[column] = row[column];
	return out;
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
		if (Array.isArray(expected)) {
			if (!(expected as unknown[]).includes(value)) return false;
			continue;
		}
		if (expected && typeof expected === 'object') {
			const filter = expected as { equals?: unknown; not_equals?: unknown; exists?: boolean; contains?: string };
			if (filter.equals !== undefined && value !== filter.equals) return false;
			if (filter.not_equals !== undefined && value === filter.not_equals) return false;
			if (filter.exists !== undefined && (value !== undefined && value !== null) !== filter.exists) return false;
			if (filter.contains !== undefined && !String(value ?? '').includes(filter.contains)) return false;
		} else if (value !== expected) {
			return false;
		}
	}
	return true;
}

const textFile = (name: string, contents: string): UploadFileInput => {
	const data = new TextEncoder().encode(contents);
	return { name, size: data.byteLength, mimeType: 'text/plain', data };
};

const pngFile = (name: string): UploadFileInput => ({
	name,
	size: PNG_1X1.byteLength,
	mimeType: 'image/png',
	data: PNG_1X1,
});

const filterCalls: Array<Record<string, unknown>> = [];

async function main(): Promise<void> {
	const root = await mkdtemp(join(tmpdir(), 'flexicms-upload-field-'));
	try {
		const db = new MemoryDatabase();
		const mediaDir = join(root, 'media');
		const documentsDir = join(root, 'documents');

		// Estos destinos pertenecen al config aislado de esta prueba; populate los
		// resuelve contra la instancia local, sin depender de la config de la app.
		const mediaCollection = {
			slug: 'media',
			labels: { singular: 'Media', plural: 'Media' },
			access: { read: () => true },
			upload: { staticDir: mediaDir, adminThumbnail: 'thumbnail', imageSizes: { thumbnail: { width: 8, height: 8, fit: 'cover' } } },
			fields: [
				{ name: 'alt', type: 'text', required: true },
				{ name: 'caption', type: 'text' },
			],
		};
		const documentsCollection = {
			slug: 'uploads-http-private-media',
			labels: { singular: 'Document', plural: 'Documents' },
			// Privada tanto en la config de la app (validación de escritura) como en
			// `flexicms.config.ts` (populate con `overrideAccess: false`).
			access: { read: () => false },
			upload: { staticDir: documentsDir },
			fields: [{ name: 'title', type: 'text', required: true }],
		};
		const postsCollection = {
			slug: 'posts',
			labels: { singular: 'Post', plural: 'Posts' },
			access: { read: () => true },
			fields: [
				{ name: 'title', type: 'text', required: true },
				{ name: 'hero', type: 'upload', relationTo: 'media', maxDepth: 1 },
				{ name: 'shallow', type: 'upload', relationTo: 'media' },
				{ name: 'shallowPoly', type: 'upload', relationTo: ['media', 'uploads-http-private-media'] },
				{ name: 'gallery', type: 'upload', relationTo: 'media', hasMany: true, minRows: 1, maxRows: 3, maxDepth: 1 },
				{ name: 'attachments', type: 'upload', relationTo: ['media', 'uploads-http-private-media'], hasMany: true, maxDepth: 1 },
				{ name: 'cover', type: 'upload', relationTo: ['media', 'uploads-http-private-media'], maxDepth: 1 },
				{ name: 'imageOnly', type: 'upload', relationTo: 'media', filterOptions: { mimeType: { equals: 'image/png' } } },
				{
					name: 'dynamic',
					type: 'upload',
					relationTo: 'media',
					filterOptions: (args: Record<string, unknown>) => {
						filterCalls.push(args);
						return args.operation === 'update' ? { alt: { equals: 'allowed' } } : { mimeType: { equals: 'image/png' } };
					},
				},
				{
					name: 'strict',
					type: 'upload',
					relationTo: 'media',
					filterOptions: () => false,
				},
				{
					name: 'broken',
					type: 'upload',
					relationTo: 'media',
					filterOptions: () => { throw new Error('boom'); },
				},
				{
					name: 'invalidReturn',
					type: 'upload',
					relationTo: 'media',
					filterOptions: () => 'not-a-where' as never,
				},
				{ name: 'privateRef', type: 'upload', relationTo: 'uploads-http-private-media', maxDepth: 1 },
				{
					name: 'meta',
					type: 'group',
					fields: [{ name: 'hero', type: 'upload', relationTo: 'media', maxDepth: 1 }],
				},
				{
					name: 'rows',
					type: 'array',
					fields: [{ name: 'cover', type: 'upload', relationTo: 'media', maxDepth: 1 }],
				},
			],
		};

		const config = {
			name: 'upload-field-local-api-test',
			db,
			collections: [mediaCollection, documentsCollection, postsCollection],
			globals: [
				{
					slug: 'site_settings',
					label: 'Site Settings',
					access: { read: () => true },
					fields: [
						{ name: 'company', type: 'text' },
						{ name: 'logo', type: 'upload', relationTo: 'media', maxDepth: 1 },
					],
				},
			],
		} as unknown as FlexiCmsConfig;
		const flexicms = createFlexicms(config);

		console.log('[local-api] creating upload documents through the normal create pipeline');
		const image = await flexicms.create({
			collection: 'media',
			data: { alt: 'Hero image', caption: 'Caption' },
			file: pngFile('hero.png'),
		});
		const imageId = String(image.id);
		const notes = await flexicms.create({
			collection: 'media',
			data: { alt: 'allowed' },
			file: textFile('notes.txt', 'plain notes'),
		});
		const notesId = String(notes.id);
		const document = await flexicms.create({
			collection: 'uploads-http-private-media',
			data: { title: 'Handbook' },
			file: textFile('handbook.txt', 'handbook bytes'),
		});
		const documentId = String(document.id);
		const privateUpload = await flexicms.create({
			collection: 'uploads-http-private-media',
			data: { title: 'Secret' },
			file: textFile('secret.txt', 'secret bytes'),
		});
		const privateUploadId = String(privateUpload.id);
		const missingId = '00000000-0000-4000-8000-000000000000';

		assert.equal(image.mimeType, 'image/png');
		assert.equal(image.filename, 'hero.png');
		assert.equal(image.url, `/api/media/${imageId}/file/hero.png`);

		console.log('[local-api] create persists single, polymorphic and hasMany shapes');
		const post = await flexicms.create({
			collection: 'posts',
			data: {
				title: 'Uploads reference',
				hero: imageId,
				gallery: [imageId, notesId],
				attachments: [
					{ relationTo: 'media', value: imageId },
					{ relationTo: 'uploads-http-private-media', value: documentId },
				],
				cover: { relationTo: 'uploads-http-private-media', value: documentId },
				shallowPoly: { relationTo: 'media', value: imageId },
				imageOnly: imageId,
				dynamic: imageId,
				privateRef: privateUploadId,
				meta: { hero: imageId },
				rows: [{ cover: imageId }, { cover: notesId }],
			},
		});
		const postId = String(post.id);
		const stored = await db.get('posts', postId);
		assert.ok(stored);
		assert.equal(stored.hero, imageId);
		assert.equal('shallow' in stored, false, 'An absent upload field is not persisted');
		assert.deepEqual(stored.gallery, [imageId, notesId]);
		assert.deepEqual(stored.attachments, [
			{ relationTo: 'media', value: imageId },
			{ relationTo: 'uploads-http-private-media', value: documentId },
		]);
		assert.deepEqual(stored.cover, { relationTo: 'uploads-http-private-media', value: documentId });
		assert.equal((stored.meta as Record<string, unknown>).hero, imageId);
		assert.deepEqual(
			(stored.rows as Array<Record<string, unknown>>).map((row) => row.cover),
			[imageId, notesId],
		);

		console.log('[local-api] depth 0 keeps ids and depth 1 populates the target documents');
		const atDepthZero = await flexicms.findByID({ collection: 'posts', id: postId, depth: 0 });
		assert.equal(atDepthZero?.hero, imageId);
		assert.deepEqual(atDepthZero?.gallery, [imageId, notesId]);
		assert.deepEqual(atDepthZero?.attachments, [
			{ relationTo: 'media', value: imageId },
			{ relationTo: 'uploads-http-private-media', value: documentId },
		]);
		const populated = await flexicms.findByID({ collection: 'posts', id: postId, depth: 1 });
		assert.ok(populated);
		assert.equal((populated.hero as Record<string, unknown>).id, imageId);
		assert.equal((populated.hero as Record<string, unknown>).alt, 'Hero image');
		assert.equal('storageKey' in (populated.hero as Record<string, unknown>), false);
		assert.deepEqual((populated.gallery as Array<Record<string, unknown>>).map((doc) => doc.id), [imageId, notesId]);
		assert.deepEqual(
			(populated.attachments as Array<Record<string, unknown>>).map((ref) => ({
				relationTo: ref.relationTo,
				id: (ref.value as Record<string, unknown>).id,
			})),
			[
				{ relationTo: 'media', id: imageId },
				{ relationTo: 'uploads-http-private-media', id: documentId },
			],
		);
		assert.equal((populated.cover as Record<string, unknown>).relationTo, 'uploads-http-private-media');
		assert.equal(((populated.cover as Record<string, unknown>).value as Record<string, unknown>).id, documentId);
		assert.equal((populated.shallowPoly as Record<string, unknown>).relationTo, 'media');
		assert.equal((populated.shallowPoly as Record<string, unknown>).value, imageId);
		assert.equal((populated.meta as Record<string, unknown>).hero, imageId, 'Upload fields inside data containers are not populated');
		assert.deepEqual(
			(populated.rows as Array<Record<string, unknown>>).map((row) => row.cover),
			[imageId, notesId],
			'Upload fields inside data containers are not populated',
		);
		assert.equal(populated.shallow, undefined, 'A field without maxDepth must stay at depth 0');

		console.log('[local-api] R14: a populated upload always carries filename and url');
		const projected = await flexicms.findByID({
			collection: 'posts',
			id: postId,
			depth: 1,
			populate: { media: { alt: true } },
		});
		const projectedHero = projected?.hero as Record<string, unknown>;
		assert.equal(projectedHero.filename, 'hero.png', 'R14: filename is forced next to url');
		assert.equal(projectedHero.url, `/api/media/${imageId}/file/hero.png`, 'R14: url is materialised in the populated upload');
		assert.equal(projectedHero.alt, 'Hero image', 'R14: the override still selects the requested field');
		assert.equal('caption' in projectedHero, false, 'R14: the override still limits the other fields');
		assert.equal('storageKey' in projectedHero, false, 'R14: storage keys never reach the populated upload');
		assert.equal('storageAdapter' in projectedHero, false, 'R14: storage keys never reach the populated upload');
		const projectedGallery = projected?.gallery as Array<Record<string, unknown>>;
		assert.deepEqual(
			projectedGallery.map((doc) => doc.filename),
			['hero.png', 'notes.txt'],
			'R14: every hasMany item is materialised',
		);
		assert.deepEqual(
			projectedGallery.map((doc) => doc.url),
			[`/api/media/${imageId}/file/hero.png`, `/api/media/${notesId}/file/notes.txt`],
			'R14: every hasMany item gets its url',
		);
		const fullUpload = populated.hero as Record<string, unknown>;
		assert.equal(fullUpload.url, `/api/media/${imageId}/file/hero.png`, 'R14: a full populate also materialises the url');
		assert.equal('sizes' in fullUpload, true, 'R14: a full populate keeps the sizes column');

		console.log('[local-api] invalid shapes, targets and identifiers are rejected');
		const rejectionCases: Array<[string, () => Promise<unknown>, (error: unknown) => boolean]> = [
			['missing target', () => flexicms.create({ collection: 'posts', data: { title: 'x', hero: missingId } }), (error) => error instanceof ValidationError],
			['non uuid id', () => flexicms.create({ collection: 'posts', data: { title: 'x', hero: 'not-a-uuid' } }), (error) => error instanceof ValidationError],
			['foreign target', () => flexicms.create({ collection: 'posts', data: { title: 'x', cover: { relationTo: 'posts', value: postId } } }), (error) => error instanceof APIError && error.status === 400],
			['polymorphic plain id', () => flexicms.create({ collection: 'posts', data: { title: 'x', cover: imageId } }), (error) => error instanceof ValidationError],
			['single as array', () => flexicms.create({ collection: 'posts', data: { title: 'x', hero: [imageId] } }), (error) => error instanceof ValidationError],
			['hasMany as scalar', () => flexicms.create({ collection: 'posts', data: { title: 'x', gallery: imageId } }), (error) => error instanceof ValidationError],
			['below minRows', () => flexicms.create({ collection: 'posts', data: { title: 'x', gallery: [] } }), (error) => error instanceof ValidationError],
			['above maxRows', () => flexicms.create({ collection: 'posts', data: { title: 'x', gallery: [imageId, notesId, imageId, notesId] } }), (error) => error instanceof ValidationError],
			['static filterOptions', () => flexicms.create({ collection: 'posts', data: { title: 'x', imageOnly: notesId } }), (error) => error instanceof ValidationError],
			['function filterOptions false', () => flexicms.create({ collection: 'posts', data: { title: 'x', strict: imageId } }), (error) => error instanceof ValidationError],
			['function filterOptions where', () => flexicms.create({ collection: 'posts', data: { title: 'x', dynamic: notesId } }), (error) => error instanceof ValidationError],
			['function filterOptions throws', () => flexicms.create({ collection: 'posts', data: { title: 'x', broken: imageId } }), (error) => error instanceof ValidationError],
			['function filterOptions invalid return', () => flexicms.create({ collection: 'posts', data: { title: 'x', invalidReturn: imageId } }), (error) => error instanceof ValidationError],
			['nested invalid reference', () => flexicms.create({ collection: 'posts', data: { title: 'x', rows: [{ cover: 'nope' }] } }), (error) => error instanceof ValidationError],
		];
		for (const [label, run, check] of rejectionCases) {
			await assert.rejects(run, check, `Expected rejection: ${label}`);
		}
		assert.equal(await db.count('posts'), 1, 'Rejected creates must not persist documents');

		console.log('[local-api] update revalidates references and honours filterOptions per operation');
		filterCalls.length = 0;
		const updated = await flexicms.update({
			collection: 'posts',
			id: postId,
			data: { hero: notesId, gallery: [notesId], cover: { relationTo: 'media', value: notesId }, dynamic: notesId },
		});
		assert.ok(!('docs' in updated));
		const updatedDoc = updated as Record<string, unknown>;
		assert.equal(updatedDoc.hero, notesId);
		assert.deepEqual(updatedDoc.gallery, [notesId]);
		assert.deepEqual(updatedDoc.cover, { relationTo: 'media', value: notesId });
		assert.equal(updatedDoc.dynamic, notesId);
		assert.ok(
			filterCalls.some((call) => call.operation === 'update' && call.path === 'dynamic'),
			'filterOptions must receive the operation and the field path on update',
		);
		await assert.rejects(
			() => flexicms.update({ collection: 'posts', id: postId, data: { imageOnly: notesId } }),
			(error: unknown) => error instanceof ValidationError,
		);
		await assert.rejects(
			() => flexicms.update({ collection: 'posts', id: postId, data: { dynamic: imageId } }),
			(error: unknown) => error instanceof ValidationError,
		);
		await assert.rejects(
			() => flexicms.update({ collection: 'posts', id: postId, data: { hero: missingId } }),
			(error: unknown) => error instanceof ValidationError,
		);
		assert.equal((await db.get('posts', postId))?.hero, notesId, 'Rejected updates must not change the stored value');

		console.log('[local-api] update by where validates every matched document');
		const bulkRejected = await flexicms.update({
			collection: 'posts',
			where: { id: { equals: postId } },
			data: { hero: missingId },
		});
		assert.ok('docs' in bulkRejected);
		const rejectedResult = bulkRejected as { docs: Array<Record<string, unknown>>; errors: string[] };
		assert.equal(rejectedResult.docs.length, 0);
		assert.match(rejectedResult.errors.join(' '), /hero: .*upload/i);
		assert.equal((await db.get('posts', postId))?.hero, notesId);
		const bulkUpdated = await flexicms.update({
			collection: 'posts',
			where: { id: { equals: postId } },
			data: { cover: { relationTo: 'uploads-http-private-media', value: documentId } },
		});
		assert.ok('docs' in bulkUpdated);
		const bulkResult = bulkUpdated as { docs: Array<Record<string, unknown>>; errors: string[] };
		assert.deepEqual(bulkResult.errors, []);
		assert.equal(bulkResult.docs.length, 1);
		assert.deepEqual(bulkResult.docs[0]?.cover, { relationTo: 'uploads-http-private-media', value: documentId });

		console.log('[local-api] read access of the target is enforced with overrideAccess: false');
		await assert.rejects(
			() => flexicms.create({
				collection: 'posts',
				overrideAccess: false,
				user: { id: 'author-1' },
				data: { title: 'Private reference', privateRef: privateUploadId },
			}),
			(error: unknown) => error instanceof ValidationError,
		);
		assert.equal(await db.count('posts'), 1);
		const overrideCreate = await flexicms.create({
			collection: 'posts',
			data: { title: 'Override reference', privateRef: privateUploadId },
		});
		const overrideId = String(overrideCreate.id);
		const overrideRead = await flexicms.findByID({
			collection: 'posts',
			id: overrideId,
			depth: 1,
			overrideAccess: false,
			user: { id: 'author-1' },
		});
		assert.equal(overrideRead?.privateRef, null, 'A denied target document must not be populated');
		const overrideReadAllowed = await flexicms.findByID({ collection: 'posts', id: overrideId, depth: 1 });
		assert.equal((overrideReadAllowed?.privateRef as Record<string, unknown>).id, privateUploadId);

		console.log('[local-api] globals validate and populate upload references');
		const globalUpdated = await flexicms.updateGlobal({
			slug: 'site_settings',
			data: { company: 'FlexiCMS', logo: imageId },
			depth: 1,
		});
		assert.equal((globalUpdated.logo as Record<string, unknown>).id, imageId);
		assert.equal((globalUpdated.logo as Record<string, unknown>).filename, 'hero.png', 'R14: globals populate uploads with filename');
		assert.equal(
			(globalUpdated.logo as Record<string, unknown>).url,
			`/api/media/${imageId}/file/hero.png`,
			'R14: globals populate uploads with url',
		);
		await assert.rejects(
			() => flexicms.updateGlobal({ slug: 'site_settings', data: { logo: missingId } }),
			(error: unknown) => error instanceof ValidationError,
		);

		console.log('[local-api] removing a reference keeps the upload document and its object');
		const beforeRemoval = (await readdir(mediaDir)).sort();
		await assert.rejects(
			() => flexicms.update({ collection: 'posts', id: postId, data: { gallery: [] } }),
			(error: unknown) => error instanceof ValidationError,
			'minRows must be enforced when the reference is removed',
		);
		const emptied = await flexicms.update({ collection: 'posts', id: postId, data: { hero: null, attachments: [] } });
		assert.ok(!('docs' in emptied));
		assert.equal((emptied as Record<string, unknown>).hero, null);
		assert.deepEqual((emptied as Record<string, unknown>).attachments, []);
		assert.ok(await flexicms.findByID({ collection: 'media', id: imageId, showHiddenFields: true }), 'The upload document must survive');
		assert.deepEqual((await readdir(mediaDir)).sort(), beforeRemoval, 'Removing a reference must not touch storage');

		console.log('Upload field Local API integration checks passed.');
	} finally {
		await rm(root, { recursive: true, force: true });
	}
}

it('upload field: integración con la Local API', async () => {
	await main();
});
