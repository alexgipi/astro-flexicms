import type { FlexiCmsConfig, UploadFileInput } from '../flexi/types';
import { APIError } from '../api/errors';
import { uploadLimits } from './runtime';

export interface ParsedUploadMultipart {
	data: Record<string, unknown>;
	file?: UploadFileInput;
}

async function readBoundedBody(request: Request, maximum: number): Promise<Uint8Array> {
	const length = request.headers.get('content-length');
	if (length !== null) {
		const parsedLength = Number(length);
		if (!Number.isSafeInteger(parsedLength) || parsedLength < 0) throw new APIError('Invalid Content-Length header.', 400);
		if (parsedLength > maximum) throw new APIError(`Request body exceeds the ${maximum}-byte upload limit.`, 413);
	}
	if (!request.body) return new Uint8Array();
	const reader = request.body.getReader();
	const chunks: Uint8Array[] = [];
	let total = 0;
	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			total += value.byteLength;
			if (total > maximum) {
				await reader.cancel('Request upload limit exceeded.').catch(() => undefined);
				throw new APIError(`Request body exceeds the ${maximum}-byte upload limit.`, 413);
			}
			chunks.push(value);
		}
	} finally {
		reader.releaseLock();
	}
	const body = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		body.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return body;
}

export async function parseUploadMultipart(request: Request, config: FlexiCmsConfig): Promise<ParsedUploadMultipart> {
	const contentType = request.headers.get('content-type') ?? '';
	if (!/^multipart\/form-data\s*;/i.test(contentType)) throw new APIError('Expected multipart/form-data.', 400);
	const limits = uploadLimits(config);
	const body = await readBoundedBody(request, limits.requestSizeLimit);
	const headers = new Headers(request.headers);
	headers.delete('content-length');
	let form: FormData;
	const boundedBuffer = new ArrayBuffer(body.byteLength);
	new Uint8Array(boundedBuffer).set(body);
	try {
		form = await new Request(request.url, { method: request.method, headers, body: new Blob([boundedBuffer]) }).formData();
	} catch {
		throw new APIError('Malformed multipart/form-data body.', 400);
	}

	let file: UploadFileInput | undefined;
	let payload: Record<string, unknown> = {};
	let payloadSeen = false;
	let fields = 0;
	for (const [name, value] of form.entries()) {
		if (name === 'file') {
			if (file) throw new APIError('Only one file field named "file" is supported per upload operation.', 400);
			if (typeof value === 'string') throw new APIError('The multipart "file" field must contain a file.', 400);
			if (value.size > limits.fileSize) throw new APIError(`File exceeds the ${limits.fileSize}-byte upload limit.`, 413);
			file = {
				name: value.name,
				size: value.size,
				mimeType: value.type || 'application/octet-stream',
				data: new Uint8Array(await value.arrayBuffer()),
			};
			continue;
		}
		if (name !== '_payload') throw new APIError(`Unexpected multipart field "${name}". Use "_payload" for document data.`, 400);
		if (payloadSeen) throw new APIError('Only one multipart "_payload" field is supported.', 400);
		payloadSeen = true;
		if (++fields > limits.fields) throw new APIError(`Multipart fields exceed the limit of ${limits.fields}.`, 413);
		if (typeof value !== 'string') throw new APIError('The multipart "_payload" field must be JSON text.', 400);
		if (new TextEncoder().encode(value).byteLength > limits.fieldSize) throw new APIError(`Multipart field "_payload" exceeds the ${limits.fieldSize}-byte limit.`, 413);
		let parsed: unknown;
		try {
			parsed = JSON.parse(value);
		} catch {
			throw new APIError('The multipart "_payload" field must contain valid JSON.', 400);
		}
		if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
			throw new APIError('The multipart "_payload" field must contain a JSON object.', 400);
		}
		payload = parsed as Record<string, unknown>;
	}
	if (!payloadSeen) throw new APIError('The multipart "_payload" field is required.', 400);
	if (Object.hasOwn(payload, 'filePath')) {
		throw new APIError('The multipart "_payload" cannot include "filePath"; upload files through the "file" field.', 400);
	}
	return { data: payload, file };
}
