import { describe, expect, it } from 'vitest';

import { defineConfig, type DatabaseAdapter, type FlexiCmsConfig, type FlexiCmsPlugin, type UploadStorageAdapter } from '@flexicms/core/flexi';
import { validateConfig } from '@flexicms/core/flexi/config-helpers';
import { s3Storage, s3StorageAdapter, type S3StorageCollectionOptions } from '@flexicms/storage-s3';

const conformingDb: DatabaseAdapter = {
	async tableExists() {
		return false;
	},
	async createTable() {},
	async ensureColumns() {},
	async ensureIndexes() {},
	async list() {
		return [];
	},
	async get() {
		return null;
	},
	async count() {
		return 0;
	},
	async create() {
		return {};
	},
	async update() {
		return null;
	},
	async delete() {
		return null;
	},
};

const s3Config = {
	region: 'eu-west-1',
	credentials: { accessKeyId: 'test-key', secretAccessKey: 'super-secret-value' },
};

function makeConfig(): FlexiCmsConfig {
	return {
		name: 'storage-s3-plugin-test',
		db: conformingDb,
		collections: [
			{ slug: 'media', labels: { singular: 'Media', plural: 'Media' }, access: { read: () => true }, upload: true, fields: [] },
			{
				slug: 'documents',
				labels: { singular: 'Document', plural: 'Documents' },
				access: { read: () => true },
				upload: {
					prefix: 'existing',
					disableAccessControl: false,
					mimeTypes: ['application/pdf'],
					imageSizes: { thumb: { width: 120, height: 120 } },
				},
				fields: [],
			},
			{ slug: 'plain', labels: { singular: 'Plain', plural: 'Plain' }, access: { read: () => true }, fields: [] },
			{ slug: 'untouched', labels: { singular: 'Untouched', plural: 'Untouched' }, fields: [] },
		],
	};
}

function collectionOf(config: FlexiCmsConfig, slug: string) {
	const collection = config.collections.find((entry) => entry.slug === slug);
	if (!collection) throw new Error(`missing collection ${slug}`);
	return collection;
}

function uploadOf(config: FlexiCmsConfig, slug: string) {
	const upload = collectionOf(config, slug).upload;
	return upload && typeof upload === 'object' ? upload : undefined;
}

describe('@flexicms/storage-s3 s3Storage plugin', () => {
	it('aplica el adapter solo a las colecciones seleccionadas y preserva el resto', () => {
		const input = makeConfig();
		const untouched = input.collections.find((entry) => entry.slug === 'untouched');
		const effective = defineConfig({
			...input,
			plugins: [
				s3Storage({
					bucket: 'media-bucket',
					config: s3Config,
					collections: {
						media: true,
						documents: { prefix: 'docs' },
						plain: true,
						untouched: false,
					},
				}),
			],
		});

		expect(collectionOf(effective, 'untouched')).toBe(untouched);
		expect(collectionOf(effective, 'untouched').upload).toBeUndefined();
		expect(collectionOf(effective, 'plain').upload).toBeDefined();
		expect(uploadOf(effective, 'plain')?.adapter?.name).toBe('s3');
		expect(uploadOf(effective, 'media')?.adapter?.name).toBe('s3');
		expect(validateConfig(effective)).toEqual([]);

		const documents = uploadOf(effective, 'documents');
		expect(documents).toMatchObject({
			prefix: 'docs',
			disableAccessControl: false,
			mimeTypes: ['application/pdf'],
			imageSizes: { thumb: { width: 120, height: 120 } },
		});
		expect(documents?.adapter?.name).toBe('s3');
	});

	it('aplica opciones de colección compatibles con Payload', async () => {
		let received: Record<string, unknown> | undefined;
		const effective = defineConfig({
			...makeConfig(),
			plugins: [
				s3Storage({
					bucket: 'media-bucket',
					config: s3Config,
					useCompositePrefixes: true,
					collections: {
						documents: {
							prefix: 'docs',
							disablePayloadAccessControl: true,
							generateFileURL: (args) => {
								received = args;
								return `https://cdn.example.test/${args.prefix ? `${args.prefix}/` : ''}${args.filename}`;
							},
							signedDownloads: false,
						},
					},
				}),
			],
		});

		const upload = uploadOf(effective, 'documents');
		expect(upload?.prefix).toBe('docs');
		expect(upload?.useCompositePrefixes).toBe(true);
		expect(upload?.disableAccessControl).toBe(true);
		expect(upload?.adapter?.generateSignedURL).toBeUndefined();
		const url = await upload?.adapter?.generateURL?.({ collection: 'documents', id: '42', key: 'docs/2026/a.pdf' });
		expect(url).toBe('https://cdn.example.test/docs/2026/a.pdf');
		expect(received).toEqual({
			collection: 'documents',
			id: '42',
			key: 'docs/2026/a.pdf',
			filename: 'a.pdf',
			prefix: 'docs/2026',
		});
	});

	it('comparte adapter entre colecciones simples y separa clientes entre factories', () => {
		const input = makeConfig();
		const effective = defineConfig({
			...input,
			plugins: [
				s3Storage({ bucket: 'bucket-a', config: s3Config, collections: { media: true, plain: true } }),
				s3Storage({ bucket: 'bucket-b', config: s3Config, collections: { documents: true } }),
			],
		});

		const mediaAdapter = uploadOf(effective, 'media')?.adapter;
		const plainAdapter = uploadOf(effective, 'plain')?.adapter;
		const documentsAdapter = uploadOf(effective, 'documents')?.adapter;
		expect(mediaAdapter).toBe(plainAdapter);
		expect(documentsAdapter).not.toBe(mediaAdapter);
	});

	it('enabled: false devuelve la configuración intacta sin validar opciones ni crear cliente', () => {
		const input = makeConfig();
		const effective = defineConfig({
			...input,
			plugins: [
				s3Storage({
					enabled: false,
					bucket: '',
					config: s3Config,
					collections: { missing: true },
					publicURL: 'not-a-url',
				}),
			],
		});

		expect(effective.collections).toBe(input.collections);
		expect(effective.collections).toEqual(input.collections);
		expect(collectionOf(effective, 'media').upload).toBe(true);
		expect(uploadOf(effective, 'documents')?.adapter).toBeUndefined();
		expect(uploadOf(effective, 'documents')?.prefix).toBe('existing');
	});

	it('selección vacía o todo false es no-op sin validar bucket', () => {
		const input = makeConfig();
		const effective = defineConfig({
			...input,
			plugins: [s3Storage({ bucket: '', collections: { media: false } })],
		});
		expect(effective.collections).toBe(input.collections);
		expect(collectionOf(effective, 'media').upload).toBe(true);
		expect(uploadOf(effective, 'documents')?.adapter).toBeUndefined();
	});

	it('no muta la configuración ni las colecciones de entrada', () => {
		const input = makeConfig();
		const originalCollections = input.collections;
		const originalMedia = collectionOf(input, 'media');
		const originalDocuments = collectionOf(input, 'documents');
		const effective = defineConfig({
			...input,
			plugins: [s3Storage({ bucket: 'bucket', config: s3Config, collections: { media: true, documents: { prefix: 'next' } } })],
		});

		expect(input.collections).toBe(originalCollections);
		expect(collectionOf(input, 'media')).toBe(originalMedia);
		expect(originalMedia.upload).toBe(true);
		expect(collectionOf(input, 'documents')).toBe(originalDocuments);
		expect(uploadOf(input, 'documents')?.prefix).toBe('existing');
		expect(effective.collections).not.toBe(originalCollections);
		expect(collectionOf(effective, 'media')).not.toBe(originalMedia);
		expect(collectionOf(effective, 'documents')).not.toBe(originalDocuments);
	});

	it('falla ante slugs inexistentes, adapters preexistentes, collections inválido y clientUploads', () => {
		const base = makeConfig();
		expect(() =>
			defineConfig({
				...base,
				plugins: [s3Storage({ bucket: 'bucket', collections: { missing: true } })],
			}),
		).toThrow(/missing/);

		const withAdapter = makeConfig();
		const first = s3Storage({ bucket: 'bucket', collections: { media: true } });
		const second = s3Storage({ bucket: 'bucket', collections: { media: true } });
		expect(() => defineConfig({ ...withAdapter, plugins: [first, second] })).toThrow(/media/);

		expect(() =>
			defineConfig({
				...base,
				plugins: [s3Storage({ bucket: 'bucket', collections: [] as never })],
			}),
		).toThrow(/collections/);
		expect(() =>
			defineConfig({
				...base,
				plugins: [s3Storage({ bucket: 'bucket', collections: { media: 'yes' as never } })],
			}),
		).toThrow(/media/);
		expect(() =>
			defineConfig({
				...base,
				plugins: [s3Storage({ bucket: 'bucket', collections: { media: true }, clientUploads: true })],
			}),
		).toThrow(/clientUploads/);
	});

	it('valida bucket/publicURL y no filtra credenciales en errores', () => {
		const base = makeConfig();
		expect(() =>
			defineConfig({ ...base, plugins: [s3Storage({ bucket: ' ', collections: { media: true } })] }),
		).toThrow(/bucket/i);
		expect(() =>
			defineConfig({
				...base,
				plugins: [s3Storage({ bucket: 'bucket', publicURL: 'not-a-url', collections: { media: true } })],
			}),
		).toThrow(/publicURL/i);

		let message = '';
		try {
			defineConfig({
				...base,
				plugins: [s3Storage({ bucket: 'bucket', config: s3Config, collections: { missing: true } })],
			});
		} catch (error) {
			message = error instanceof Error ? error.message : String(error);
		}
		expect(message).toContain('missing');
		expect(message).not.toContain('super-secret-value');
		expect(message).not.toContain('test-key');
	});

	it('compone con otros plugins preservando sus cambios', () => {
		const base = makeConfig();
		const addField: FlexiCmsPlugin = (config) => ({
			...config,
			collections: config.collections.map((collection) =>
				collection.slug === 'media'
					? { ...collection, fields: [{ name: 'caption', type: 'text' }] }
					: collection,
			),
		});
		const effective = defineConfig({
			...base,
			plugins: [
				addField,
				s3Storage({ bucket: 'bucket', config: s3Config, collections: { media: true } }),
			],
		});
		expect(collectionOf(effective, 'media').fields).toEqual([{ name: 'caption', type: 'text' }]);
		expect(uploadOf(effective, 'media')?.adapter?.name).toBe('s3');
	});

	it('genera URLs firmadas con signedDownloads global y por colección', async () => {
		const input = makeConfig();
		const filterCalls: string[] = [];
		const effective = defineConfig({
			...input,
			plugins: [
				s3Storage({
					bucket: 'media-bucket',
					config: s3Config,
					signedDownloads: {
						expiresIn: 120,
						shouldUseSignedURL: ({ collection, filename }) => {
							filterCalls.push(`${collection}:${filename}`);
							return filename.endsWith('.mp4');
						},
					},
					collections: {
						media: true,
						documents: { signedDownloads: { shouldUseSignedURL: () => true } },
						plain: { signedDownloads: false },
					},
				}),
			],
		});

		const media = uploadOf(effective, 'media')?.adapter;
		expect(media?.generateSignedURL).toBeTypeOf('function');
		const mp4 = await media!.generateSignedURL!({
			collection: 'media',
			id: '1',
			key: 'uploads/video.mp4',
			filename: 'video.mp4',
		});
		expect(mp4).toContain('https://media-bucket.s3.eu-west-1.amazonaws.com/uploads/video.mp4');
		expect(mp4).toContain('X-Amz-Signature=');
		expect(mp4).toContain('X-Amz-Expires=120');
		expect(filterCalls).toEqual(['media:video.mp4']);

		const txt = await media!.generateSignedURL!({
			collection: 'media',
			id: '1',
			key: 'uploads/notes.txt',
			filename: 'notes.txt',
		});
		expect(txt).toBeNull();

		const documents = uploadOf(effective, 'documents')?.adapter;
		const docUrl = await documents!.generateSignedURL!({
			collection: 'documents',
			id: '2',
			key: 'docs/a.pdf',
			filename: 'a.pdf',
		});
		expect(docUrl).toContain('X-Amz-Signature=');

		const plain = uploadOf(effective, 'plain')?.adapter;
		expect(plain?.generateSignedURL).toBeUndefined();
	});

	it('mantiene el API directo s3StorageAdapter', () => {
		const adapter: UploadStorageAdapter = s3StorageAdapter({ bucket: 'bucket', config: s3Config });
		expect(adapter.name).toBe('s3');
	});

	it('las opciones de colección aceptan boolean o objeto en el tipo público', () => {
		const options: S3StorageCollectionOptions = { prefix: 'media' };
		expect(options.prefix).toBe('media');
	});
});
