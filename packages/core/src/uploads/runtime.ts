import type { Collection, FlexiCmsConfig, UploadFileInput, UploadStorageAdapter } from '../flexi/types';
import {
	createUploadKey,
	deleteLocalUpload,
	normalizeUploadFile,
	normalizeUploadPrefix,
	readLocalUpload,
	resolveUploadPrefix,
	writeLocalUpload,
	type NormalizedUploadFile,
	type UploadStorageOptions,
} from './storage';
import { flattenContainerFields } from '../layout';
import { processUploadImage, publicVariantFilename } from './image-processing';

export const UPLOAD_MANAGED_FIELDS = [
	'filename',
	'mimeType',
	'filesize',
	'width',
	'height',
	'sizes',
	'storageKey',
	'storageAdapter',
] as const;

export type UploadManagedField = (typeof UPLOAD_MANAGED_FIELDS)[number];

const INTERNAL_UPLOAD_FIELDS = new Set<UploadManagedField>(['storageKey', 'storageAdapter']);

export function isUploadCollection(collection: Collection): boolean {
	return Boolean(collection.upload);
}

export function injectUploadFields(collection: Collection): Collection {
	if (!isUploadCollection(collection)) return collection;
	const existing = new Set(flattenContainerFields(collection.fields).map((field) => field.name));
	const generated = [
		{ name: 'filename', label: 'Filename', type: 'text' as const },
		{ name: 'mimeType', label: 'MIME Type', type: 'text' as const, writeProtected: true },
		{ name: 'filesize', label: 'File Size', type: 'number' as const, writeProtected: true },
		{ name: 'width', label: 'Width', type: 'number' as const, writeProtected: true },
		{ name: 'height', label: 'Height', type: 'number' as const, writeProtected: true },
		...(typeof collection.upload === 'object' && collection.upload.imageSizes && Object.keys(collection.upload.imageSizes).length > 0
			? [{ name: 'sizes', label: 'Image Sizes', type: 'json' as const, writeProtected: true }]
			: []),
		{ name: 'storageKey', type: 'text' as const, hidden: true, writeProtected: true },
		{ name: 'storageAdapter', type: 'text' as const, hidden: true, writeProtected: true },
		...(typeof collection.upload === 'object' && (collection.upload.prefix !== undefined || collection.upload.useCompositePrefixes)
			? [{ name: 'prefix', label: 'Prefix', type: 'text' as const }]
			: []),

	];
	return {
		...collection,
		fields: [...collection.fields, ...generated.filter((field) => !existing.has(field.name))],
		forceSelect: [...new Set([...(collection.forceSelect ?? []), 'storageKey', 'storageAdapter'])],
	};
}

export function stripManagedUploadInput(
	data: Record<string, unknown>,
	options: { allowFilename?: boolean } = {},
): Record<string, unknown> {
	const out = { ...data };
	for (const name of UPLOAD_MANAGED_FIELDS) {
		if (name === 'filename' && options.allowFilename) continue;
		delete out[name];
	}
	return out;
}

export function uploadLimits(config: FlexiCmsConfig): { requestSizeLimit: number; fileSize: number; files: number; fields: number; fieldSize: number } {
	return {
		requestSizeLimit: config.upload?.requestSizeLimit ?? 50 * 1024 * 1024,
		fileSize: config.upload?.limits?.fileSize ?? 20 * 1024 * 1024,
		files: config.upload?.limits?.files ?? 1,
		fields: config.upload?.limits?.fields ?? 20,
		fieldSize: config.upload?.limits?.fieldSize ?? 1024 * 1024,
	};
}

export async function normalizeOperationUpload(args: {
	collection: Collection;
	config: FlexiCmsConfig;
	file?: UploadFileInput;
	filePath?: string;
}): Promise<NormalizedUploadFile | undefined> {
	const { collection, config, file, filePath } = args;
	if (file !== undefined && filePath !== undefined) {
		throw new Error('Provide either file or filePath, not both.');
	}
	const hasSource = file !== undefined || filePath !== undefined;
	if (!isUploadCollection(collection)) {
		if (hasSource) throw new Error(`Collection "${collection.slug}" does not have uploads enabled.`);
		return undefined;
	}
	if (!hasSource) return undefined;
	const upload = collection.upload === true ? {} : collection.upload;
	const limits = uploadLimits(config);
	return normalizeUploadFile(file ?? { filePath: filePath! }, {
		maxBytes: limits.fileSize,
		mimeTypes: upload?.mimeTypes,
	});
}

function storageOptions(collection: Collection, documentPrefix?: string): UploadStorageOptions & {
	collectionSlug: string;
	documentPrefix?: string;
} {
	const upload = collection.upload === true ? {} : collection.upload;
	return {
		collectionSlug: collection.slug,
		staticDir: upload?.staticDir,
		prefix: upload?.prefix,
		documentPrefix,
		useCompositePrefixes: upload?.useCompositePrefixes,
	};
}

function resolveKeyPrefix(collection: Collection, documentPrefix?: string): string {
	const upload = collection.upload === true ? {} : collection.upload;
	return resolveUploadPrefix(upload?.prefix, documentPrefix, upload?.useCompositePrefixes);
}

export interface StoredUploadVariant {
	filename: string;
	mimeType: string;
	filesize: number;
	width: number;
	height: number;
	storageKey: string;
	storageAdapter: string;
}

export interface StoredUpload {
	storageKey: string;
	storageAdapter: string;
	width: number | null;
	height: number | null;
	sizes?: Record<string, StoredUploadVariant>;
}

export async function storeUpload(args: {
	collection: Collection;
	id: string | number;
	file: NormalizedUploadFile;
	data: Record<string, unknown>;
}): Promise<StoredUpload> {
	const { collection, file, data } = args;
	const upload = collection.upload === true ? {} : collection.upload;
	const documentPrefix = typeof data.prefix === 'string' ? normalizeUploadPrefix(data.prefix) : undefined;
	const processed = await processUploadImage(file, upload?.imageSizes);
	const storedObjects: { storageKey: string; storageAdapter: string }[] = [];

	const storeObject = async (object: UploadFileInput): Promise<{ storageKey: string; storageAdapter: string }> => {
		const key = createUploadKey(object.name, resolveKeyPrefix(collection, documentPrefix));
		const stored = { storageKey: key, storageAdapter: upload?.adapter?.name ?? 'local' };
		storedObjects.push(stored);
		if (upload?.adapter) {
			await upload.adapter.put({ collection: collection.slug, key, file: object });
		} else {
			await writeLocalUpload(object as NormalizedUploadFile, { ...storageOptions(collection, documentPrefix), key });
		}
		return stored;
	};

	try {
		const original = await storeObject(file);
		const sizes = Object.create(null) as Record<string, StoredUploadVariant>;
		for (const [name, variant] of Object.entries(processed.variants)) {
			const stored = await storeObject(variant);
			sizes[name] = {
				filename: variant.name,
				mimeType: variant.mimeType,
				filesize: variant.size,
				width: variant.width,
				height: variant.height,
				...stored,
			};
		}
		return {
			...original,
			width: processed.width ?? null,
			height: processed.height ?? null,
			...(upload?.imageSizes && Object.keys(upload.imageSizes).length > 0 ? { sizes } : {}),
		};
	} catch (error) {
		for (const object of storedObjects.reverse()) {
			try {
				await removeUpload({ collection, ...object });
			} catch (cleanupError) {
				console.error('Failed to clean up upload object after image processing/storage failed.', {
					collection: collection.slug,
					id: args.id,
					key: object.storageKey,
					error: cleanupError,
				});
			}
		}
		throw error;
	}
}

export async function readUpload(args: {
	collection: Collection;
	storageKey: string;
	storageAdapter?: string;
	filename?: string;
	mimeType?: string;
}): Promise<{ stream: ReadableStream<Uint8Array>; contentType?: string; contentLength?: number; lastModified?: Date } | null> {
	const { collection, storageKey, storageAdapter, filename, mimeType } = args;
	const upload = collection.upload === true ? {} : collection.upload;
	if (upload?.adapter) {
		if (storageAdapter && storageAdapter !== upload.adapter.name) {
			throw new Error(`Upload uses adapter "${storageAdapter}" but collection "${collection.slug}" is configured with "${upload.adapter.name}". Migrate stored files before switching adapters.`);
		}
		return upload.adapter.get({ collection: collection.slug, key: storageKey });
	}
	if (storageAdapter && storageAdapter !== 'local') {
		throw new Error(`Upload uses adapter "${storageAdapter}" but no matching adapter is configured for collection "${collection.slug}".`);
	}
	const stored = await readLocalUpload(storageKey, storageOptions(collection), { name: filename, mimeType });
	if (!stored) return null;
	return {
		stream: stored.stream,
		contentType: mimeType ?? stored.metadata.mimeType,
		contentLength: stored.stats.size,
		lastModified: stored.stats.lastModified,
	};
}

export async function removeUpload(args: {
	collection: Collection;
	storageKey: string;
	storageAdapter?: string;
	sizes?: unknown;
}): Promise<void> {
	const { collection, storageKey, storageAdapter } = args;
	const targets: { storageKey: string; storageAdapter?: string }[] = [{ storageKey, storageAdapter }];
	if (args.sizes && typeof args.sizes === 'object' && !Array.isArray(args.sizes)) {
		for (const variant of Object.values(args.sizes as Record<string, unknown>)) {
			if (!variant || typeof variant !== 'object') continue;
			const record = variant as Record<string, unknown>;
			if (typeof record.storageKey === 'string' && record.storageKey) {
				targets.push({
					storageKey: record.storageKey,
					storageAdapter: typeof record.storageAdapter === 'string' ? record.storageAdapter : storageAdapter,
				});
			}
		}
	}

	const upload = collection.upload === true ? {} : collection.upload;
	const seen = new Set<string>();
	const errors: unknown[] = [];
	const failedKeys: string[] = [];
	for (const target of targets) {
		if (seen.has(target.storageKey)) continue;
		seen.add(target.storageKey);
		try {
			if (upload?.adapter) {
				if (target.storageAdapter && target.storageAdapter !== upload.adapter.name) {
					throw new Error(`Upload uses adapter "${target.storageAdapter}" but collection "${collection.slug}" is configured with "${upload.adapter.name}".`);
				}
				await upload.adapter.delete({ collection: collection.slug, key: target.storageKey });
			} else {
				if (target.storageAdapter && target.storageAdapter !== 'local') {
					throw new Error(`Upload uses adapter "${target.storageAdapter}" but no matching adapter is configured for collection "${collection.slug}".`);
				}
				await deleteLocalUpload(target.storageKey, storageOptions(collection));
			}
		} catch (error) {
			errors.push(error);
			failedKeys.push(target.storageKey);
		}
	}
	if (errors.length > 0) {
		throw new AggregateError(errors, `Failed to remove upload storage object(s): ${failedKeys.join(', ')}`);
	}
}

/**
 * Adapter capaz de producir una URL pública directa. Solo cuando la colección declara
 * `disableAccessControl: true` de forma explícita (U6.3): instalar un adapter cloud nunca
 * debe convertir por sí solo el binario en público.
 */
export function externalURLAdapter(collection: Collection): UploadStorageAdapter | undefined {
	const upload = collection.upload === true ? undefined : collection.upload;
	if (upload?.disableAccessControl !== true) return undefined;
	const adapter = upload?.adapter;
	return adapter && typeof adapter.generateURL === 'function' ? adapter : undefined;
}

/**
 * URL firmada temporal para descarga directa. El endpoint solo la solicita
 * después de validar el access `read` del documento (signedDownloads).
 */
export async function signedUploadURL(
	collection: Collection,
	doc: Record<string, unknown>,
	storageKey: string,
	filename: string,
	request?: Request,
): Promise<string | undefined> {
	const upload = collection.upload === true ? undefined : collection.upload;
	const adapter = upload?.adapter;
	if (!adapter?.generateSignedURL || doc.id === undefined) return undefined;
	const url = await adapter.generateSignedURL({
		collection: collection.slug,
		id: doc.id as string | number,
		key: storageKey,
		filename,
		req: request,
	});
	return typeof url === 'string' && url ? url : undefined;
}

/** URL externa del objeto (original o variante) generada por el adapter, si aplica. */
export async function externalUploadURL(
	collection: Collection,
	doc: Record<string, unknown>,
	storageKey: string,
	cache?: Map<string, string>,
): Promise<string | undefined> {
	const adapter = externalURLAdapter(collection);
	if (!adapter?.generateURL || doc.id === undefined) return undefined;
	const cached = cache?.get(storageKey);
	if (cached) return cached;
	const url = await adapter.generateURL({ collection: collection.slug, id: doc.id as string | number, key: storageKey });
	if (typeof url !== 'string' || !url) return undefined;
	cache?.set(storageKey, url);
	return url;
}

export async function uploadURL(
	collection: Collection,
	doc: Record<string, unknown>,
	config: FlexiCmsConfig,
	sizeName?: string,
	cache?: Map<string, string>,
): Promise<string | undefined> {
	if (!isUploadCollection(collection) || doc.id === undefined) return undefined;
	const target = sizeName ? getStoredVariant(doc, sizeName) : doc;
	if (!target || typeof target.storageKey !== 'string' || !target.storageKey) return undefined;
	const external = await externalUploadURL(collection, doc, target.storageKey, cache);
	if (external) return external;
	const base = config.serverURL?.replace(/\/$/, '') ?? '';
	const originalFilename = typeof doc.filename === 'string' && doc.filename ? doc.filename : 'download';
	const filename = sizeName
		? publicVariantFilename(originalFilename, String(target.filename ?? originalFilename), sizeName)
		: originalFilename;
	const path = `${base}/api/${encodeURIComponent(collection.slug)}/${encodeURIComponent(String(doc.id))}/file/${encodeURIComponent(filename)}`;
	return sizeName ? `${path}?size=${encodeURIComponent(sizeName)}` : path;
}

export function getStoredVariant(doc: Record<string, unknown>, sizeName: string): Record<string, unknown> | undefined {
	if (!doc.sizes || typeof doc.sizes !== 'object' || Array.isArray(doc.sizes)) return undefined;
	if (!Object.hasOwn(doc.sizes, sizeName)) return undefined;
	const variant = (doc.sizes as Record<string, unknown>)[sizeName];
	return variant && typeof variant === 'object' && !Array.isArray(variant) ? variant as Record<string, unknown> : undefined;
}

export async function addUploadURL<T extends Record<string, unknown>>(
	collection: Collection,
	doc: T,
	config: FlexiCmsConfig,
	options: { includeStorageKeys?: boolean; urlCache?: Map<string, string> } = {},
): Promise<T> {
	const urlCache = options.urlCache ?? new Map<string, string>();
	const url = await uploadURL(collection, doc, config, undefined, urlCache);
	if (!url) return doc;
	const output: Record<string, unknown> = { ...doc, url };
	if (doc.sizes && typeof doc.sizes === 'object' && !Array.isArray(doc.sizes)) {
		const publicSizes = Object.create(null) as Record<string, unknown>;
		for (const [name, raw] of Object.entries(doc.sizes as Record<string, unknown>)) {
			if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
			const variant = raw as Record<string, unknown>;
			const variantUrl = await uploadURL(collection, doc, config, name, urlCache);
			if (!variantUrl && typeof variant.url === 'string') {
				if (options.includeStorageKeys) {
					publicSizes[name] = variant;
				} else {
					const { storageKey: _storageKey, storageAdapter: _storageAdapter, ...metadata } = variant;
					publicSizes[name] = metadata;
				}
				continue;
			}
			if (!variantUrl) continue;
			const { storageKey: _storageKey, storageAdapter: _storageAdapter, ...publicMetadata } = variant;
			const metadata = options.includeStorageKeys
				? { ...publicMetadata, ...(typeof variant.storageKey === 'string' ? { storageKey: variant.storageKey } : {}), ...(typeof variant.storageAdapter === 'string' ? { storageAdapter: variant.storageAdapter } : {}) }
				: publicMetadata;
			publicSizes[name] = {
				...metadata,
				filename: publicVariantFilename(String(doc.filename ?? 'download'), String(variant.filename ?? doc.filename ?? 'download'), name),
				url: variantUrl,
			};
		}
		output.sizes = publicSizes;
	}
	return output as T;
}

export async function adminThumbnailURL(
	collection: Collection,
	doc: Record<string, unknown>,
	config: FlexiCmsConfig,
): Promise<string | undefined> {
	const upload = collection.upload === true ? {} : collection.upload;
	const publicDoc = await addUploadURL(collection, doc, config);
	const sizes = publicDoc.sizes && typeof publicDoc.sizes === 'object'
		? publicDoc.sizes as Record<string, unknown>
		: {};
	if (typeof upload?.adminThumbnail === 'function') {
		const result = await upload.adminThumbnail({ doc: publicDoc, collection });
		return typeof result === 'string' && result ? result : undefined;
	}
	if (typeof upload?.adminThumbnail === 'string') {
		const variant = sizes[upload.adminThumbnail];
		if (variant && typeof variant === 'object' && typeof (variant as Record<string, unknown>).url === 'string') {
			return (variant as Record<string, unknown>).url as string;
		}
	}
	return typeof doc.mimeType === 'string' && doc.mimeType.startsWith('image/')
		? typeof publicDoc.url === 'string' ? publicDoc.url : undefined
		: undefined;
}

export function shouldDeleteUpload(doc: Record<string, unknown>): doc is Record<string, unknown> & { storageKey: string } {
	return typeof doc.storageKey === 'string' && doc.storageKey.length > 0;
}

export function uploadMetadata(file: NormalizedUploadFile): Record<string, unknown> {
	return { filename: file.name, mimeType: file.mimeType, filesize: file.size };
}

export function isExternalAdapter(adapter: UploadStorageAdapter | undefined): boolean {
	return Boolean(adapter && adapter.name !== 'local');
}
