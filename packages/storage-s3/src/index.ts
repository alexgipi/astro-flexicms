import {
	DeleteObjectCommand,
	GetObjectCommand,
	PutObjectCommand,
	S3Client,
	type ObjectCannedACL,
	type S3ClientConfig,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

import type { FlexiCmsPlugin, UploadConfig, UploadStorageAdapter } from '@flexicms/core/flexi/types';

export interface S3StorageAdapterOptions {
	/** Nombre del bucket requerido. */
	bucket: string;
	/** Configuración del cliente AWS SDK v3; admite `endpoint` para servicios S3-compatible. */
	config?: S3ClientConfig;
	/** ACL explícita. Si se omite, no se envía ACL y S3 conserva su default privado. */
	acl?: ObjectCannedACL;
	/** Base URL pública opcional del bucket/CDN. Solo se usa con el opt-in de acceso público del core. */
	publicURL?: string;
}

export interface S3SignedDownloadsOptions {
	/** Validez de la URL firmada en segundos. Default 3600. */
	expiresIn?: number;
	/** Filtra qué archivos se sirven con URL firmada en lugar de streaming. */
	shouldUseSignedURL?: (args: {
		collection: string;
		filename: string;
		key: string;
		req?: Request;
	}) => boolean | Promise<boolean>;
}

export interface S3StorageCollectionOptions {
	/** Prefix de colección para los nuevos uploads. */
	prefix?: string;
	/** Equivalente FlexiCMS a `disablePayloadAccessControl` de Payload (`upload.disableAccessControl`). */
	disablePayloadAccessControl?: boolean;
	/** Genera la URL directa por colección; requiere `disablePayloadAccessControl: true` para usarse. */
	generateFileURL?: (args: {
		collection: string;
		id: string | number;
		key: string;
		filename: string;
		prefix?: string;
	}) => string | Promise<string>;
	/** Descargas firmadas para esta colección; `false` desactiva el default global. */
	signedDownloads?: boolean | S3SignedDownloadsOptions;
}

export interface S3StoragePluginOptions extends S3StorageAdapterOptions {
	/** Default `true`. Deshabilitado devuelve la configuración intacta sin crear cliente S3. */
	enabled?: boolean;
	/** Slugs a los que aplicar el adapter; `true` usa defaults o un objeto con opciones por colección. */
	collections: Partial<Record<string, boolean | S3StorageCollectionOptions>>;
	/** Compone prefix de colección y de documento en los nuevos uploads (default `false`). */
	useCompositePrefixes?: boolean;
	/** Descargas firmadas globales; se pueden sobrescribir por colección. */
	signedDownloads?: boolean | S3SignedDownloadsOptions;
	/** No soportado en FlexiCMS: si se activa se lanza un error explícito. */
	clientUploads?: boolean | Record<string, unknown>;
}

interface ValidatedS3AdapterOptions {
	bucket: string;
	publicURL?: string;
	acl?: ObjectCannedACL;
}

function validateS3AdapterOptions(options: S3StorageAdapterOptions): ValidatedS3AdapterOptions {
	if (typeof options.bucket !== 'string' || !options.bucket.trim()) {
		throw new Error('s3StorageAdapter requiere un bucket no vacío');
	}
	const publicURL = options.publicURL === undefined ? undefined : normalizePublicURL(options.publicURL);
	return {
		bucket: options.bucket,
		publicURL,
		...(options.acl ? { acl: options.acl } : {}),
	};
}

function buildS3Adapter(
	options: S3StorageAdapterOptions,
	client: S3Client,
	validated: ValidatedS3AdapterOptions,
): UploadStorageAdapter {
	const adapter: UploadStorageAdapter = {
		name: 's3',
		async put({ key, file }) {
			await client.send(
				new PutObjectCommand({
					Bucket: validated.bucket,
					Key: key,
					Body: file.data,
					ContentLength: file.size,
					ContentType: file.mimeType,
					...(validated.acl ? { ACL: validated.acl } : {}),
				}),
			);
		},
		async get({ key }) {
			let output;
			try {
				output = await client.send(new GetObjectCommand({ Bucket: validated.bucket, Key: key }));
			} catch (error) {
				if (isMissingObject(error)) return null;
				throw error;
			}

			if (!output.Body) return null;

			return {
				stream: output.Body.transformToWebStream(),
				...(output.ContentType ? { contentType: output.ContentType } : {}),
				...(typeof output.ContentLength === 'number' ? { contentLength: output.ContentLength } : {}),
				...(output.ETag ? { etag: output.ETag } : {}),
				...(output.LastModified ? { lastModified: output.LastModified } : {}),
			};
		},
		async delete({ key }) {
			await client.send(new DeleteObjectCommand({ Bucket: validated.bucket, Key: key }));
		},
	};

	if (validated.publicURL) {
		adapter.generateURL = ({ key }) => `${validated.publicURL}/${encodeKey(key)}`;
	}

	return adapter;
}

function normalizeSignedDownloads(
	value: boolean | S3SignedDownloadsOptions | undefined,
): S3SignedDownloadsOptions | false {
	if (value === false || value === undefined) return false;
	if (value === true) return {};
	return value;
}

function withCollectionFeatures(
	base: UploadStorageAdapter,
	client: S3Client,
	bucket: string,
	options: {
		generateFileURL?: S3StorageCollectionOptions['generateFileURL'];
		signedDownloads?: boolean | S3SignedDownloadsOptions;
	},
): UploadStorageAdapter {
	const signed = normalizeSignedDownloads(options.signedDownloads);
	if (!options.generateFileURL && !signed) return base;

	const adapter: UploadStorageAdapter = { ...base };
	if (options.generateFileURL) {
		const generateFileURL = options.generateFileURL;
		adapter.generateURL = async ({ collection, id, key }) => {
			const segments = key.split('/');
			const filename = segments.pop() ?? key;
			const prefix = segments.length > 0 ? segments.join('/') : undefined;
			return generateFileURL({ collection, id, key, filename, prefix });
		};
	}
	if (signed) {
		adapter.generateSignedURL = async ({ collection, id, key, filename, req }) => {
			if (signed.shouldUseSignedURL) {
				const useSigned = await signed.shouldUseSignedURL({ collection, filename, key, req });
				if (!useSigned) return null;
			}
			const expiresIn = signed.expiresIn ?? 3600;
			// Los paquetes AWS pueden resolver copias distintas de @smithy/types;
			// cliente y comando son compatibles en runtime con getSignedUrl.
			const presign = getSignedUrl as unknown as (
				s3: S3Client,
				command: GetObjectCommand,
				options: { expiresIn: number },
			) => Promise<string>;
			return presign(client, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn });
		};
	}
	return adapter;
}

/**
 * Plugin de configuración compatible con `s3Storage` de Payload: aplica un
 * adapter S3 compartido a las colecciones indicadas.
 */
export function s3Storage(options: S3StoragePluginOptions): FlexiCmsPlugin {
	return (config) => {
		if (options.enabled === false) return config;
		if (options.clientUploads) {
			throw new Error('[flexicms:storage-s3] clientUploads no está soportado todavía');
		}
		if (!options.collections || typeof options.collections !== 'object' || Array.isArray(options.collections)) {
			throw new Error('[flexicms:storage-s3] collections es obligatorio y debe ser un objeto por slug');
		}

		const selected = new Map<string, S3StorageCollectionOptions>();
		for (const [slug, value] of Object.entries(options.collections)) {
			if (value === false || value === undefined || value === null) continue;
			if (value === true) {
				selected.set(slug, {});
				continue;
			}
			if (typeof value !== 'object' || Array.isArray(value)) {
				throw new Error(`[flexicms:storage-s3] Opciones inválidas para la colección '${slug}'`);
			}
			selected.set(slug, value);
		}

		if (selected.size === 0) return config;

		const validated = validateS3AdapterOptions(options);
		const bySlug = new Map(config.collections.map((collection) => [collection.slug, collection]));
		for (const slug of selected.keys()) {
			if (!bySlug.has(slug)) {
				throw new Error(`[flexicms:storage-s3] La colección '${slug}' no existe`);
			}
		}
		for (const slug of selected.keys()) {
			const collection = bySlug.get(slug)!;
			const upload = collection.upload === true ? {} : collection.upload;
			if (upload?.adapter) {
				throw new Error(`[flexicms:storage-s3] La colección '${slug}' ya tiene un adapter de uploads configurado`);
			}
		}

		const client = new S3Client(options.config ?? {});
		const baseAdapter = buildS3Adapter(options, client, validated);
		const collections = config.collections.map((collection) => {
			const collectionOptions = selected.get(collection.slug);
			if (!collectionOptions) return collection;

			const existingUpload: UploadConfig = collection.upload === true ? {} : { ...(collection.upload ?? {}) };
			const adapter = withCollectionFeatures(baseAdapter, client, validated.bucket, {
				generateFileURL: collectionOptions.generateFileURL,
				signedDownloads:
					collectionOptions.signedDownloads !== undefined
						? collectionOptions.signedDownloads
						: options.signedDownloads,
			});
			const upload: UploadConfig = {
				...existingUpload,
				adapter,
				...(options.useCompositePrefixes !== undefined ? { useCompositePrefixes: options.useCompositePrefixes } : {}),
				...(collectionOptions.prefix !== undefined ? { prefix: collectionOptions.prefix } : {}),
				...(collectionOptions.disablePayloadAccessControl !== undefined
					? { disableAccessControl: collectionOptions.disablePayloadAccessControl }
					: {}),
			};
			return { ...collection, upload };
		});

		return { ...config, collections };
	};
}

/** Crea un adapter de uploads para AWS S3 o cualquier endpoint compatible con su API. */
export function s3StorageAdapter(options: S3StorageAdapterOptions): UploadStorageAdapter {
	const validated = validateS3AdapterOptions(options);
	const client = new S3Client(options.config ?? {});
	return buildS3Adapter(options, client, validated);
}

function normalizePublicURL(value: string): string {
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		throw new Error('publicURL debe ser una URL absoluta HTTP(S)');
	}
	if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password || url.search || url.hash) {
		throw new Error('publicURL debe ser una URL HTTP(S) sin credenciales, query ni fragmento');
	}
	return url.toString().replace(/\/+$/, '');
}

function encodeKey(key: string): string {
	return key.split('/').map((segment) => encodeURIComponent(segment)).join('/');
}

function isMissingObject(error: unknown): boolean {
	if (!error || typeof error !== 'object') return false;
	const candidate = error as { name?: unknown };
	return candidate.name === 'NoSuchKey' || candidate.name === 'NotFound';
}
