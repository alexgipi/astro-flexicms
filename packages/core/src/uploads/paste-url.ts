import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { APIError } from '../api/errors';
import type { Collection, FlexiCmsConfig, PasteURLAllowItem, UploadFileInput } from '../flexi/types';
import { normalizeUploadFile, UploadValidationError, type NormalizedUploadFile } from './storage';
import { uploadLimits } from './runtime';

export interface HostAddress {
	address: string;
	family?: number;
}

export interface FetchUploadFromURLOptions {
	src: string;
	collection: Collection;
	config: FlexiCmsConfig;
	fetchImpl?: typeof fetch;
	lookupImpl?: (hostname: string) => Promise<HostAddress[]>;
	maxRedirects?: number;
	timeoutMs?: number;
}

function isPrivateIPv4(address: string): boolean {
	const parts = address.split('.').map((part) => Number(part));
	if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return true;
	const [a, b] = parts;
	if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
	if (a === 100 && b >= 64 && b <= 127) return true;
	if (a === 169 && b === 254) return true;
	if (a === 172 && b >= 16 && b <= 31) return true;
	if (a === 192 && b === 168) return true;
	if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2)) return true;
	if (a === 198 && (b === 18 || b === 19)) return true;
	if (a === 198 && b === 51 && parts[2] === 100) return true;
	if (a === 203 && b === 0 && parts[2] === 113) return true;
	return false;
}

function embeddedIPv4FromIPv6(address: string): string | undefined {
	const normalized = address.toLowerCase();
	const dotted = normalized.match(/(\d+\.\d+\.\d+\.\d+)$/);
	if (dotted) return dotted[1];
	const mappedHex = normalized.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
	if (mappedHex) {
		const high = parseInt(mappedHex[1], 16);
		const low = parseInt(mappedHex[2], 16);
		return `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`;
	}
	return undefined;
}

export function isPrivateHostAddress(address: string): boolean {
	const version = isIP(address);
	if (version === 4) return isPrivateIPv4(address);
	if (version !== 6) return true;
	const normalized = address.toLowerCase();
	if (normalized === '::' || normalized === '::1') return true;
	const embedded = embeddedIPv4FromIPv6(normalized);
	if (embedded) return isPrivateIPv4(embedded);
	const firstGroup = normalized.split(':')[0];
	if (firstGroup.startsWith('fe8') || firstGroup.startsWith('fe9') || firstGroup.startsWith('fea') || firstGroup.startsWith('feb')) return true;
	if (normalized.startsWith('fc') || normalized.startsWith('fd') || normalized.startsWith('ff')) return true;
	return false;
}

function escapeRegExp(value: string): string {
	return value.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
}

function patternMatches(value: string, pattern: string): boolean {
	const regex = new RegExp(`^${pattern.split('*').map(escapeRegExp).join('.*')}$`);
	return regex.test(value);
}

export function isURLAllowedByAllowList(candidate: URL, allowList: PasteURLAllowItem[]): boolean {
	return allowList.some((item) => {
		const protocol = item.protocol ?? 'https';
		if (candidate.protocol !== `${protocol}:`) return false;
		if (candidate.hostname.toLowerCase() !== item.hostname.toLowerCase()) return false;
		const defaultPort = protocol === 'https' ? '443' : '80';
		const expectedPort = item.port || defaultPort;
		const actualPort = candidate.port || defaultPort;
		if (actualPort !== expectedPort) return false;
		if (item.pathname !== undefined && !patternMatches(candidate.pathname, item.pathname)) return false;
		if (item.search !== undefined && candidate.search !== item.search) return false;
		return true;
	});
}

function remoteFilename(url: URL, contentDisposition: string | null): string {
	const fromHeader = contentDisposition?.match(/filename\*?=(?:UTF-8''|")?([^";]+)/i)?.[1];
	const candidate = fromHeader?.trim() || url.pathname.split('/').filter(Boolean).pop() || 'download';
	try {
		return decodeURIComponent(candidate.replace(/^"|"$/g, ''));
	} catch {
		return candidate.replace(/^"|"$/g, '') || 'download';
	}
}

async function resolveHostAddresses(url: URL, lookupImpl: (hostname: string) => Promise<HostAddress[]>): Promise<void> {
	const hostname = url.hostname;
	if (!hostname) throw new APIError('The URL has no hostname.', 400);
	if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local')) {
		throw new APIError('The provided URL points to a local host and is not allowed.', 400);
	}
	const literalVersion = isIP(hostname);
	if (literalVersion) {
		if (isPrivateHostAddress(hostname)) throw new APIError('The provided URL points to a private address and is not allowed.', 400);
		return;
	}
	let addresses: HostAddress[];
	try {
		addresses = await lookupImpl(hostname);
	} catch {
		throw new APIError(`Unable to resolve the host "${hostname}".`, 400);
	}
	if (addresses.length === 0) throw new APIError(`Unable to resolve the host "${hostname}".`, 400);
	for (const entry of addresses) {
		if (isPrivateHostAddress(entry.address)) {
			throw new APIError('The provided URL resolves to a private address and is not allowed.', 400);
		}
	}
}

async function readBoundedBytes(response: Response, maxBytes: number): Promise<Uint8Array> {
	const headerLength = response.headers.get('content-length');
	if (headerLength !== null) {
		const declared = Number(headerLength);
		if (Number.isFinite(declared) && declared > maxBytes) {
			await response.body?.cancel().catch(() => undefined);
			throw new APIError(`Remote file exceeds the ${maxBytes}-byte upload limit.`, 413);
		}
	}
	if (!response.body) return new Uint8Array();
	const reader = response.body.getReader();
	const chunks: Uint8Array[] = [];
	let total = 0;
	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			total += value.byteLength;
			if (total > maxBytes) {
				await reader.cancel('Remote file exceeds the upload limit.').catch(() => undefined);
				throw new APIError(`Remote file exceeds the ${maxBytes}-byte upload limit.`, 413);
			}
			chunks.push(value);
		}
	} finally {
		reader.releaseLock();
	}
	const output = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		output.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return output;
}

/**
 * Descarga un archivo remoto para el flujo "Paste URL" del Admin. Valida el
 * esquema, opcionalmente la allowlist de la colección, bloquea direcciones
 * privadas/loopback (SSRF), limita redirecciones/tamaño y normaliza el archivo
 * con las mismas reglas que una subida multipart.
 */
export async function fetchUploadFromURL(options: FetchUploadFromURLOptions): Promise<NormalizedUploadFile> {
	const { collection, config } = options;
	if (!collection.upload) throw new APIError(`Collection "${collection.slug}" does not have uploads enabled.`, 400);
	const upload = collection.upload === true ? {} : collection.upload;
	if (upload.pasteURL === false) throw new APIError('Paste URL is disabled for this collection.', 400);
	const allowList = typeof upload.pasteURL === 'object' && Array.isArray(upload.pasteURL.allowList) ? upload.pasteURL.allowList : undefined;
	if (allowList && allowList.length > 0) {
		let parsedForAllowList: URL;
		try {
			parsedForAllowList = new URL(options.src);
		} catch {
			throw new APIError('A valid URL string is required.', 400);
		}
		if (!isURLAllowedByAllowList(parsedForAllowList, allowList)) {
			throw new APIError(`The provided URL (${parsedForAllowList.href}) is not allowed.`, 400);
		}
	}

	let currentUrl: URL;
	try {
		currentUrl = new URL(options.src);
	} catch {
		throw new APIError('A valid URL string is required.', 400);
	}
	if (currentUrl.protocol !== 'http:' && currentUrl.protocol !== 'https:') {
		throw new APIError('Only http and https URLs are supported.', 400);
	}
	if (currentUrl.username || currentUrl.password) {
		throw new APIError('URLs with embedded credentials are not allowed.', 400);
	}

	const fetchImpl = options.fetchImpl ?? fetch;
	const lookupImpl = options.lookupImpl ?? (async (hostname: string) => {
		const results = await dnsLookup(hostname, { all: true, verbatim: true });
		return results.map((entry) => ({ address: entry.address, family: entry.family }));
	});
	const limits = uploadLimits(config);
	const maxRedirects = options.maxRedirects ?? 3;
	const timeoutMs = options.timeoutMs ?? 15_000;

	let response: Response | undefined;
	for (let attempt = 0; attempt <= maxRedirects; attempt++) {
		await resolveHostAddresses(currentUrl, lookupImpl);
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), timeoutMs);
		try {
			response = await fetchImpl(currentUrl.href, {
				method: 'GET',
				redirect: 'manual',
				headers: { 'Accept-Encoding': 'identity', Accept: '*/*' },
				signal: controller.signal,
			});
		} catch (error) {
			if ((error as { name?: string })?.name === 'AbortError') {
				throw new APIError('Fetching the remote file timed out.', 400);
			}
			throw new APIError(`Failed to fetch file from URL: ${error instanceof Error ? error.message : String(error)}`, 400);
		} finally {
			clearTimeout(timer);
		}
		if ([301, 302, 303, 307, 308].includes(response.status)) {
			const location = response.headers.get('location');
			await response.body?.cancel().catch(() => undefined);
			if (!location) throw new APIError('The remote server returned a redirect without a Location header.', 400);
			try {
				currentUrl = new URL(location, currentUrl);
			} catch {
				throw new APIError('The remote server returned an invalid redirect URL.', 400);
			}
			if (currentUrl.protocol !== 'http:' && currentUrl.protocol !== 'https:') {
				throw new APIError('Redirects to non-http(s) URLs are not allowed.', 400);
			}
			if (currentUrl.username || currentUrl.password) {
				throw new APIError('Redirects with embedded credentials are not allowed.', 400);
			}
			if (allowList && allowList.length > 0 && !isURLAllowedByAllowList(currentUrl, allowList)) {
				throw new APIError(`The redirected URL (${currentUrl.href}) is not allowed.`, 400);
			}
			response = undefined;
			continue;
		}
		break;
	}
	if (!response) throw new APIError('Too many redirects while fetching the URL.', 400);
	if (!response.ok) {
		await response.body?.cancel().catch(() => undefined);
		throw new APIError(`Failed to fetch file from URL (HTTP ${response.status}).`, response.status >= 400 && response.status <= 599 ? response.status : 400);
	}

	const data = await readBoundedBytes(response, limits.fileSize);
	const mimeType = (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase() || 'application/octet-stream';
	const name = remoteFilename(currentUrl, response.headers.get('content-disposition'));
	const input: UploadFileInput = { name, size: data.byteLength, mimeType, data };
	try {
		return normalizeUploadFile(input, { maxBytes: limits.fileSize, mimeTypes: upload.mimeTypes });
	} catch (error) {
		if (error instanceof UploadValidationError) {
			throw new APIError(error.message, error.message.includes('maximum allowed size') ? 413 : 400);
		}
		throw error;
	}
}
