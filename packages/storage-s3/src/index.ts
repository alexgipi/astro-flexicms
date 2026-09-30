import {
	DeleteObjectCommand,
	GetObjectCommand,
	PutObjectCommand,
	S3Client,
	type ObjectCannedACL,
	type S3ClientConfig,
} from '@aws-sdk/client-s3';

import type { UploadStorageAdapter } from '../../../src/lib/flexi/types';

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

/** Crea un adapter de uploads para AWS S3 o cualquier endpoint compatible con su API. */
export function s3StorageAdapter(options: S3StorageAdapterOptions): UploadStorageAdapter {
	if (!options.bucket.trim()) throw new Error('s3StorageAdapter requiere un bucket no vacío');

	const publicURL = options.publicURL === undefined ? undefined : normalizePublicURL(options.publicURL);
	const client = new S3Client(options.config ?? {});

	const adapter: UploadStorageAdapter = {
		name: 's3',
		async put({ key, file }) {
			await client.send(
				new PutObjectCommand({
					Bucket: options.bucket,
					Key: key,
					Body: file.data,
					ContentLength: file.size,
					ContentType: file.mimeType,
					...(options.acl ? { ACL: options.acl } : {}),
				}),
			);
		},
		async get({ key }) {
			let output;
			try {
				output = await client.send(new GetObjectCommand({ Bucket: options.bucket, Key: key }));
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
			await client.send(new DeleteObjectCommand({ Bucket: options.bucket, Key: key }));
		},
	};

	if (publicURL) {
		adapter.generateURL = ({ key }) => `${publicURL}/${encodeKey(key)}`;
	}

	return adapter;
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
