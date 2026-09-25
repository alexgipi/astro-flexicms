import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { open, lstat, mkdir, realpath, rename, rm } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { basename, dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/** A file supplied to the Local API without relying on a Node Buffer type. */
export interface UploadFileInput {
	name: string;
	size: number;
	mimeType: string;
	data: Uint8Array;
}

/** Options shared by the core upload storage implementation. */
export interface UploadStorageOptions {
	staticDir?: string;
	mimeTypes?: string[];
	prefix?: string;
	useCompositePrefixes?: boolean;
}

export interface UploadFileValidationOptions {
	maxBytes?: number;
	mimeTypes?: string[];
}

/** Fully checked upload ready to be persisted. */
export interface NormalizedUploadFile extends UploadFileInput {}

export interface LocalUploadStorageOptions extends UploadStorageOptions {
	collectionSlug: string;
	key?: string;
	/** Optional per-document prefix, combined with `prefix` per core semantics. */
	documentPrefix?: string;
}

export interface StoredLocalUpload {
	key: string;
	name: string;
	mimeType: string;
	size: number;
	lastModified: Date;
}

export interface ReadLocalUploadResult {
	stream: ReadableStream<Uint8Array>;
	stats: {
		size: number;
		lastModified: Date;
		createdAt: Date;
	};
	metadata: {
		key: string;
		name?: string;
		mimeType?: string;
	};
}

export class UploadValidationError extends Error {
	readonly code = 'UPLOAD_VALIDATION_ERROR';

	constructor(message: string) {
		super(message);
		this.name = 'UploadValidationError';
	}
}

const moduleDirectory = dirname(fileURLToPath(import.meta.url));
// This module lives at <project-root>/src/lib/uploads/storage.ts.
const projectRoot = resolve(moduleDirectory, '../../..');
const defaultSafeMimeTypes = new Set([
	'application/json',
	'application/pdf',
	'application/rtf',
	'application/zip',
	'audio/aac',
	'audio/flac',
	'audio/midi',
	'audio/mpeg',
	'audio/ogg',
	'audio/wav',
	'audio/webm',
	'image/avif',
	'image/bmp',
	'image/gif',
	'image/jpeg',
	'image/png',
	'image/tiff',
	'image/webp',
	'font/otf',
	'font/ttf',
	'font/woff',
	'font/woff2',
	'text/csv',
	'text/plain',
	'text/markdown',
	'text/xml',
	'video/mp4',
	'video/mpeg',
	'video/ogg',
	'video/quicktime',
	'video/webm',
]);
const unsafeMimeTypes = new Set([
	'application/ecmascript',
	'application/javascript',
	'application/x-dosexec',
	'application/x-executable',
	'application/x-mach-binary',
	'application/x-msdownload',
	'application/x-sh',
	'application/wasm',
	'image/svg+xml',
	'image/svg',
	'multipart/x-msdownload',
	'text/html',
	'text/javascript',
	'text/x-shellscript',
]);
const unsafeExtensions = new Set([
	'.ade', '.adp', '.app', '.asp', '.aspx', '.bas', '.bat', '.cer', '.chm', '.cmd', '.com',
	'.cgi', '.command', '.cpl', '.crt', '.dll', '.exe', '.fish', '.hta', '.htm', '.html', '.inf',
	'.ins', '.isp', '.jar', '.js', '.jse', '.jsx', '.lnk', '.msi', '.mjs', '.cjs', '.msp', '.mst', '.phar', '.php',
	'.phtml', '.pif', '.pl', '.ps1', '.ps1xml', '.ps2', '.psd1', '.psm1', '.psc1', '.psc2', '.py',
	'.rb', '.reg', '.scr', '.sct', '.sh', '.svg', '.sys', '.url', '.vbe', '.vbs', '.ws', '.wsc',
	'.wsf', '.wsh', '.zsh',
]);
const pathMimeTypes: Record<string, string> = {
	'.avif': 'image/avif',
	'.bmp': 'image/bmp',
	'.csv': 'text/csv',
	'.gif': 'image/gif',
	'.jpeg': 'image/jpeg',
	'.jpg': 'image/jpeg',
	'.json': 'application/json',
	'.md': 'text/markdown',
	'.mp3': 'audio/mpeg',
	'.mp4': 'video/mp4',
	'.pdf': 'application/pdf',
	'.png': 'image/png',
	'.rtf': 'application/rtf',
	'.tif': 'image/tiff',
	'.tiff': 'image/tiff',
	'.txt': 'text/plain',
	'.wav': 'audio/wav',
	'.webm': 'video/webm',
	'.webp': 'image/webp',
	'.xml': 'text/xml',
	'.zip': 'application/zip',
};

function isNodeRuntime(): boolean {
	return typeof process !== 'undefined' && Boolean(process.versions?.node);
}

function normalizeMimeType(value: string): string {
	const mimeType = value.split(';', 1)[0]?.trim().toLowerCase() ?? '';
	if (!/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/.test(mimeType)) {
		throw new UploadValidationError('The file MIME type is missing or invalid.');
	}
	return mimeType;
}

function matchesMimeAllowlist(mimeType: string, allowlist: string[]): boolean {
	return allowlist.some((entry) => {
		const pattern = entry.trim().toLowerCase();
		if (pattern === '*/*') return true;
		if (pattern.endsWith('/*')) return mimeType.startsWith(pattern.slice(0, -1));
		return mimeType === normalizeMimeType(pattern);
	});
}

function hasUnsafeSignature(data: Uint8Array): boolean {
	if (data.length >= 2 && data[0] === 0x4d && data[1] === 0x5a) return true; // DOS/Windows executable
	if (data.length >= 4 && data[0] === 0x7f && data[1] === 0x45 && data[2] === 0x4c && data[3] === 0x46) return true; // ELF
	if (data.length >= 4) {
		const signature = `${data[0]?.toString(16).padStart(2, '0')}${data[1]?.toString(16).padStart(2, '0')}${data[2]?.toString(16).padStart(2, '0')}${data[3]?.toString(16).padStart(2, '0')}`;
		if (['feedface', 'cefaedfe', 'feedfacf', 'cffaedfe', 'cafebabe'].includes(signature)) return true; // Mach-O
	}
	if (data.length >= 4 && data[0] === 0 && data[1] === 0x61 && data[2] === 0x73 && data[3] === 0x6d) return true; // WebAssembly
	if (data.length >= 2 && data[0] === 0x23 && data[1] === 0x21) return true; // shebang script

	const prefix = new TextDecoder().decode(data.subarray(0, Math.min(data.length, 1024))).trimStart().toLowerCase();
	return prefix.startsWith('<!doctype html') || prefix.startsWith('<html') || prefix.startsWith('<svg') || prefix.startsWith('<?xml') && prefix.includes('<svg');
}

export function normalizeUploadFilename(name: unknown): string {
	if (typeof name !== 'string') {
		throw new UploadValidationError('The upload filename must be a non-empty string.');
	}
	return normalizeFilename(name);
}

function normalizeFilename(name: string): string {
	if (typeof name !== 'string' || name.length === 0) {
		throw new UploadValidationError('The upload filename must be a non-empty string.');
	}
	if (name.includes('\0')) throw new UploadValidationError('The upload filename contains a null byte.');
	if (name.split(/[\\/]/).some((part) => part === '..')) {
		throw new UploadValidationError('Path traversal segments are not allowed in an upload filename.');
	}

	const leaf = basename(name.replace(/\\/g, '/')).normalize('NFKC');
	const cleaned = leaf
		.replace(/[\u0000-\u001f\u007f]/g, '')
		.replace(/[^\p{L}\p{N}._ -]/gu, '_')
		.replace(/[ .]+$/g, '')
		.replace(/^\.+/, '')
		.trim()
		.replace(/\s+/g, '_')
		.slice(0, 180);
	if (!cleaned || cleaned === '.' || cleaned === '..') return 'upload';
	return cleaned;
}

function detectMimeType(data: Uint8Array, filename: string): string | undefined {
	const text = (start: number, end: number): string => String.fromCharCode(...data.subarray(start, end));
	const starts = (...bytes: number[]): boolean => bytes.every((byte, index) => data[index] === byte);
	if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
	if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg';
	if (['GIF87a', 'GIF89a'].includes(text(0, 6))) return 'image/gif';
	if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return 'image/webp';
	if (text(0, 2) === 'BM') return 'image/bmp';
	if (starts(0x49, 0x49, 0x2a, 0x00) || starts(0x4d, 0x4d, 0x00, 0x2a)) return 'image/tiff';
	if (text(0, 4) === '%PDF') return 'application/pdf';
	if (text(0, 4) === 'fLaC') return 'audio/flac';
	if (text(0, 4) === 'OggS') {
		const oggHeader = text(0, Math.min(data.length, 1024)).toLowerCase();
		return oggHeader.includes('theora') ? 'video/ogg' : 'audio/ogg';
	}
	if (text(0, 4) === 'RIFF' && text(8, 12) === 'WAVE') return 'audio/wav';
	if (text(0, 4) === 'MThd') return 'audio/midi';
	if (data.length >= 2 && data[0] === 0xff && (data[1]! & 0xf6) === 0xf0) return 'audio/aac';
	if (starts(0x00, 0x00, 0x01, 0xba) || starts(0x00, 0x00, 0x01, 0xb3)) return 'video/mpeg';
	if (starts(0x50, 0x4b, 0x03, 0x04) || starts(0x50, 0x4b, 0x05, 0x06)) return 'application/zip';
	if (text(0, 4) === 'wOFF') return 'font/woff';
	if (text(0, 4) === 'wOF2') return 'font/woff2';
	if (text(0, 4) === 'OTTO') return 'font/otf';
	if (starts(0, 1, 0, 0)) return 'font/ttf';
	if (text(4, 8) === 'ftyp') {
		const brand = text(8, Math.min(data.length, 16));
		if (brand.includes('avif') || brand.includes('avis')) return 'image/avif';
		if (brand.startsWith('qt')) return 'video/quicktime';
		return 'video/mp4';
	}
	if (starts(0x1a, 0x45, 0xdf, 0xa3)) return extname(filename).toLowerCase() === '.weba' ? 'audio/webm' : 'video/webm';
	if (text(0, 3) === 'ID3' || (data.length >= 2 && data[0] === 0xff && (data[1]! & 0xe0) === 0xe0)) return 'audio/mpeg';

	let decoded: string;
	try {
		decoded = new TextDecoder('utf-8', { fatal: true }).decode(data);
	} catch {
		return undefined;
	}
	if ([...decoded].some((character) => {
		const code = character.codePointAt(0) ?? 0;
		return (code >= 0 && code <= 8) || code === 11 || code === 12 || (code >= 14 && code <= 31);
	})) return undefined;
	const normalized = decoded.trimStart().toLowerCase();
	if (normalized.startsWith('{\\rtf')) return 'application/rtf';
	if (normalized.startsWith('<!doctype html') || normalized.startsWith('<html') || normalized.startsWith('<svg') || normalized.startsWith('<?xml') && normalized.includes('<svg') || normalized.includes('<script')) {
		return 'text/html';
	}
	if (decoded.length > 0) {
		try {
			JSON.parse(decoded);
			return 'application/json';
		} catch {
			// Other valid UTF-8 text is served as inert text/plain.
		}
	}
	if (extname(filename).toLowerCase() === '.csv' && (decoded.includes(',') || decoded.includes('\n'))) return 'text/csv';
	if (extname(filename).toLowerCase() === '.md') return 'text/markdown';
	if (extname(filename).toLowerCase() === '.xml') return 'text/xml';
	return 'text/plain';
}

function assertSafeMimeAndContent(file: NormalizedUploadFile): void {
	const extension = extname(file.name).toLowerCase();
	if (unsafeExtensions.has(extension) || unsafeMimeTypes.has(file.mimeType)) {
		throw new UploadValidationError(`Files of type "${file.mimeType}" are unsafe and cannot be uploaded.`);
	}
	if (hasUnsafeSignature(file.data)) {
		throw new UploadValidationError('The file content appears to be executable or active content.');
	}
}

function assertAllowedMime(mimeType: string, allowlist?: string[]): void {
	if (unsafeMimeTypes.has(mimeType)) {
		throw new UploadValidationError(`Files of type "${mimeType}" are unsafe and cannot be uploaded.`);
	}
	if (allowlist && !matchesMimeAllowlist(mimeType, allowlist)) {
		throw new UploadValidationError(`Files of type "${mimeType}" are not allowed.`);
	}
	if (!allowlist && !defaultSafeMimeTypes.has(mimeType)) {
		throw new UploadValidationError(`Files of type "${mimeType}" are not in the default safe MIME set. Configure mimeTypes to allow this type.`);
	}
}

function validateMaxBytes(maxBytes: number | undefined): void {
	if (maxBytes !== undefined && (!Number.isSafeInteger(maxBytes) || maxBytes < 0)) {
		throw new UploadValidationError('maxBytes must be a finite, non-negative safe integer.');
	}
}

function validateFile(file: UploadFileInput, options: UploadFileValidationOptions): NormalizedUploadFile {
	if (!file || typeof file !== 'object') throw new UploadValidationError('A file input is required.');
	if (!(file.data instanceof Uint8Array)) throw new UploadValidationError('Upload data must be a Uint8Array.');
	if (!Number.isSafeInteger(file.size) || file.size < 0) {
		throw new UploadValidationError('The declared file size must be a finite, non-negative safe integer.');
	}
	if (file.data.byteLength !== file.size) {
		throw new UploadValidationError(`The declared file size (${file.size}) does not match the data size (${file.data.byteLength}).`);
	}
	validateMaxBytes(options.maxBytes);
	if (options.maxBytes !== undefined && file.size > options.maxBytes) {
		throw new UploadValidationError(`The file is ${file.size} bytes; the maximum allowed size is ${options.maxBytes} bytes.`);
	}

	const name = normalizeFilename(file.name);
	const declaredMimeType = normalizeMimeType(file.mimeType);
	const detectedMimeType = detectMimeType(file.data, name);
	if (!detectedMimeType) throw new UploadValidationError('The file content type could not be safely determined.');
	const mimeType = declaredMimeType === 'application/octet-stream' ? detectedMimeType : declaredMimeType;
	if (mimeType !== detectedMimeType) {
		throw new UploadValidationError(`The declared MIME type "${declaredMimeType}" does not match the detected content type "${detectedMimeType}".`);
	}
	const normalized: NormalizedUploadFile = { name, size: file.size, mimeType, data: file.data };
	assertAllowedMime(normalized.mimeType, options.mimeTypes);
	assertSafeMimeAndContent(normalized);
	return normalized;
}

function hasParentSegment(filePath: string): boolean {
	return filePath.split(/[\\/]/).includes('..');
}

async function readFilePath(filePath: string, options: UploadFileValidationOptions): Promise<NormalizedUploadFile> {
	if (!isNodeRuntime()) throw new UploadValidationError('filePath uploads are available only in a Node.js runtime.');
	if (typeof filePath !== 'string' || !filePath.trim()) throw new UploadValidationError('filePath must be a non-empty local filesystem path.');
	if (filePath.includes('\0')) throw new UploadValidationError('filePath contains a null byte.');
	if (/^[a-z][a-z\d+.-]*:\/\//i.test(filePath)) throw new UploadValidationError('Remote URLs are not accepted as filePath uploads.');
	if (hasParentSegment(filePath)) throw new UploadValidationError('Parent-directory traversal is not allowed in filePath.');
	validateMaxBytes(options.maxBytes);

	const absolutePath = isAbsolute(filePath) ? filePath : resolve(filePath);
	let handle;
	try {
		handle = await open(absolutePath, 'r');
		const stats = await handle.stat();
		if (!stats.isFile()) throw new UploadValidationError('filePath must point to a regular file.');
		if (options.maxBytes !== undefined && stats.size > options.maxBytes) {
			throw new UploadValidationError(`The file is ${stats.size} bytes; the maximum allowed size is ${options.maxBytes} bytes.`);
		}
		const data = await handle.readFile();
		if (data.byteLength !== stats.size) {
			throw new UploadValidationError('The file changed while it was being read; its size no longer matches its metadata.');
		}
		const extension = extname(absolutePath).toLowerCase();
		const mimeType = pathMimeTypes[extension] ?? 'application/octet-stream';
		return validateFile({ name: basename(absolutePath), size: stats.size, mimeType, data }, options);
	} catch (error) {
		if (error instanceof UploadValidationError) throw error;
		const message = error instanceof Error ? error.message : String(error);
		throw new UploadValidationError(`Unable to read filePath "${filePath}": ${message}`);
	} finally {
		await handle?.close().catch(() => undefined);
	}
}

/**
 * Validates an in-memory file or reads and validates a local `filePath` in Node.
 * The returned file has a normalized filename/MIME and its actual byte count.
 */
export async function normalizeUploadFile(
	source: UploadFileInput | string | { filePath: string },
	options: UploadFileValidationOptions = {},
): Promise<NormalizedUploadFile> {
	if (typeof source === 'string') return readFilePath(source, options);
	if (source && typeof source === 'object' && 'filePath' in source) return readFilePath(source.filePath, options);
	return validateFile(source as UploadFileInput, options);
}

/** Normalize a logical prefix and reject absolute paths and traversal segments. */
export function normalizeUploadPrefix(prefix?: string): string {
	if (prefix === undefined || prefix === '') return '';
	if (typeof prefix !== 'string' || prefix.includes('\0') || prefix.includes('\\') || prefix.startsWith('/')) {
		throw new UploadValidationError('Upload prefixes must be relative paths using forward slashes.');
	}
	const parts = prefix.split('/').filter(Boolean);
	if (parts.some((part) => part === '.' || part === '..')) {
		throw new UploadValidationError('Path traversal segments are not allowed in upload prefixes.');
	}
	const normalized = parts.map((part) => part.normalize('NFKC').replace(/[^\p{L}\p{N}._-]/gu, '_'));
	if (normalized.some((part) => !part || part === '.' || part === '..')) {
		throw new UploadValidationError('The upload prefix contains an invalid path segment.');
	}
	return normalized.join('/');
}

/** Apply the core collection/document-prefix composition rules. */
export function resolveUploadPrefix(collectionPrefix?: string, documentPrefix?: string, useCompositePrefixes = false): string {
	const collection = normalizeUploadPrefix(collectionPrefix);
	const document = normalizeUploadPrefix(documentPrefix);
	if (!document) return collection;
	if (!collection || useCompositePrefixes) return [collection, document].filter(Boolean).join('/');
	if (document === collection || document.startsWith(`${collection}/`)) return document;
	return `${collection}/${document}`;
}

/** Generates a collision-resistant object key; the original name is not used as identity. */
export function createUploadKey(name: string, prefix?: string): string {
	const safeName = normalizeFilename(name);
	const candidateExtension = extname(safeName).toLowerCase();
	const extension = /^\.[a-z0-9]{1,16}$/.test(candidateExtension) ? candidateExtension : '';
	const safePrefix = normalizeUploadPrefix(prefix);
	return [safePrefix, `${randomUUID()}${extension}`].filter(Boolean).join('/');
}

function assertCollectionSlug(collectionSlug: string): string {
	if (!/^[a-z0-9][a-z0-9_-]*$/i.test(collectionSlug)) {
		throw new UploadValidationError('collectionSlug must be a single safe path segment.');
	}
	return collectionSlug;
}

function getStorageRoot(options: LocalUploadStorageOptions): string {
	const collectionSlug = assertCollectionSlug(options.collectionSlug);
	if (options.staticDir === undefined) return resolve(projectRoot, 'uploads', collectionSlug);
	if (!options.staticDir || options.staticDir.includes('\0')) {
		throw new UploadValidationError('staticDir must be a non-empty filesystem path.');
	}
	return isAbsolute(options.staticDir) ? resolve(options.staticDir) : resolve(projectRoot, options.staticDir);
}

function normalizeObjectKey(key: string): string {
	if (typeof key !== 'string' || !key || key.includes('\0') || key.includes('\\') || key.startsWith('/')) {
		throw new UploadValidationError('Storage keys must be non-empty relative paths using forward slashes.');
	}
	const segments = key.split('/');
	if (segments.some((segment) => !segment || segment === '.' || segment === '..' || !/^[\p{L}\p{N}._-]+$/u.test(segment))) {
		throw new UploadValidationError('The storage key contains an unsafe path segment.');
	}
	return segments.join('/');
}

function isPathInside(root: string, target: string): boolean {
	const pathFromRoot = relative(root, target);
	return pathFromRoot === '' || (pathFromRoot !== '..' && !pathFromRoot.startsWith(`..${sep}`) && !isAbsolute(pathFromRoot));
}

async function getObjectPath(
	key: string,
	options: LocalUploadStorageOptions,
	createParent: boolean,
): Promise<{ root: string; target: string }> {
	if (!isNodeRuntime()) throw new Error('Local upload storage is available only in a Node.js runtime.');
	const normalizedKey = normalizeObjectKey(key);
	const configuredRoot = getStorageRoot(options);
	if (createParent) await mkdir(configuredRoot, { recursive: true });
	const root = await realpath(configuredRoot);
	const target = resolve(root, ...normalizedKey.split('/'));
	if (!isPathInside(root, target)) throw new UploadValidationError('The storage key resolves outside staticDir.');
	const parent = dirname(target);
	if (createParent) await mkdir(parent, { recursive: true });
	const realParent = await realpath(parent);
	if (!isPathInside(root, realParent)) throw new UploadValidationError('A storage directory resolves outside staticDir.');
	return { root, target };
}

/** Atomically persists an upload and returns its generated key and metadata. */
export async function writeLocalUpload(
	file: NormalizedUploadFile,
	options: LocalUploadStorageOptions,
): Promise<StoredLocalUpload> {
	const prefix = resolveUploadPrefix(options.prefix, options.documentPrefix, options.useCompositePrefixes);
	const key = options.key ? normalizeObjectKey(options.key) : createUploadKey(file.name, prefix);
	const { target } = await getObjectPath(key, options, true);
	const temporaryPath = `${target}.${randomUUID()}.tmp`;
	let handle;
	try {
		handle = await open(temporaryPath, 'wx', 0o600);
		await handle.writeFile(file.data);
		await handle.sync();
		await handle.close();
		handle = undefined;
		await rename(temporaryPath, target);
		const stats = await lstat(target);
		return {
			key,
			name: file.name,
			mimeType: file.mimeType,
			size: stats.size,
			lastModified: stats.mtime,
		};
	} catch (error) {
		await handle?.close().catch(() => undefined);
		await rm(temporaryPath, { force: true }).catch(() => undefined);
		throw new Error(`Unable to store upload "${file.name}": ${error instanceof Error ? error.message : String(error)}`, { cause: error });
	}
}

/** Reads a stored object as a Web stream and includes filesystem stats/metadata. */
export async function readLocalUpload(
	key: string,
	options: LocalUploadStorageOptions,
	metadata: { name?: string; mimeType?: string } = {},
): Promise<ReadLocalUploadResult | null> {
	let target: string;
	let stats;
	try {
		({ target } = await getObjectPath(key, options, false));
		stats = await lstat(target);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
		if (error instanceof UploadValidationError) throw error;
		throw new Error(`Unable to inspect stored upload "${key}": ${error instanceof Error ? error.message : String(error)}`, { cause: error });
	}
	if (!stats.isFile() || stats.isSymbolicLink()) throw new UploadValidationError('The storage key does not refer to a regular stored file.');
	const nodeStream = createReadStream(target);
	return {
		stream: Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>,
		stats: { size: stats.size, lastModified: stats.mtime, createdAt: stats.birthtime },
		metadata: { key: normalizeObjectKey(key), ...metadata },
	};
}

/** Deletes a stored object; deleting an already-missing object succeeds. */
export async function deleteLocalUpload(key: string, options: LocalUploadStorageOptions): Promise<void> {
	let target: string;
	try {
		({ target } = await getObjectPath(key, options, false));
		const stats = await lstat(target);
		if (stats.isSymbolicLink() || !stats.isFile()) {
			throw new UploadValidationError('The storage key does not refer to a regular stored file.');
		}
		await rm(target, { force: true });
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
		if (error instanceof UploadValidationError) throw error;
		throw new Error(`Unable to delete stored upload "${key}": ${error instanceof Error ? error.message : String(error)}`, { cause: error });
	}
}
