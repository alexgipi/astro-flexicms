import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { getFlexicms } from '@flexicms/core/local-api';
import config from '../../flexicms.config';

const BASE = (process.env.TEST_BASE ?? 'http://localhost:4321').replace(/\/$/, '');
const requestSizeLimit = config.upload?.requestSizeLimit ?? 50 * 1024 * 1024;
const fieldSizeLimit = config.upload?.limits?.fieldSize ?? 1024 * 1024;

function authHeaders(token: string, headers: HeadersInit = {}): Headers {
	const result = new Headers(headers);
	result.set('Authorization', `JWT ${token}`);
	return result;
}

async function request(path: string, init: RequestInit = {}): Promise<Response> {
	return fetch(`${BASE}${path}`, init);
}

async function multipart(
	path: string,
	token: string | undefined,
	form: FormData,
	method = 'POST',
): Promise<Response> {
	const headers = new Headers();
	if (token) headers.set('Authorization', `JWT ${token}`);
	return request(path, { method, headers, body: form });
}

async function expectError(response: Response, status: number, message: RegExp): Promise<void> {
	assert.equal(response.status, status, await response.clone().text());
	const body = (await response.json()) as { errors?: Array<{ message?: string }> };
	assert.match(body.errors?.[0]?.message ?? '', message);
}

function uploadInput(name: string, contents: string) {
	const data = new TextEncoder().encode(contents);
	return { name, size: data.byteLength, mimeType: 'text/plain', data };
}

async function requestWithOversizedBody(path: string, maximum: number): Promise<Response> {
	const chunkSize = 1024 * 1024;
	let sent = 0;
	const body = new ReadableStream<Uint8Array>({
		pull(controller) {
			const size = Math.min(chunkSize, maximum + 1 - sent);
			if (size <= 0) {
				controller.close();
				return;
			}
			controller.enqueue(new Uint8Array(size).fill(0x78));
			sent += size;
			if (sent > maximum) controller.close();
		},
	});
	return request(path, {
		method: 'POST',
		headers: { 'Content-Type': 'multipart/form-data; boundary=upload-test' },
		body,
		duplex: 'half',
	} as RequestInit & { duplex: 'half' });
}


async function main(): Promise<void> {
	const flexicms = getFlexicms();
	const uuid = randomUUID();
	const email = `uploads-http-${uuid}@example.com`;
	const username = `uht-${uuid.replaceAll('-', '').slice(0, 20)}`;
	const password = 'FlexiUploads-HTTP-2026!';
	let userId: string | undefined;
	let mediaId: string | undefined;
	let fieldMediaId: string | undefined;
	let uploadFieldPostId: string | undefined;
	let token: string | undefined;

	try {
		const user = await flexicms.create({
			collection: 'users',
			data: { name: 'Uploads HTTP Test', email, username, password },
			disableVerificationEmail: true,
			showHiddenFields: true,
		});
		userId = String(user.id);
		const verificationToken = (user as { _verificationToken?: string })._verificationToken;
		assert.ok(verificationToken, 'Expected a verification token for the test user.');
		assert.equal(await flexicms.verifyEmail({ collection: 'users', token: verificationToken }), true);
		const login = await flexicms.login({ collection: 'users', email, password });
		token = String(login.token);
		assert.ok(token && token !== 'undefined', 'Expected a JWT for the test user.');

		console.log('[HTTP] multipart upload and REST response');
		const unauthenticatedForm = new FormData();
		unauthenticatedForm.set('_payload', JSON.stringify({ alt: 'unauthorized' }));
		unauthenticatedForm.set('file', new File(['denied'], 'denied.txt', { type: 'text/plain' }));
		await expectError(await multipart('/api/media', undefined, unauthenticatedForm), 403, /not allowed/i);
		const missingRequiredFieldForm = new FormData();
		missingRequiredFieldForm.set('_payload', JSON.stringify({}));
		missingRequiredFieldForm.set('file', new File(['missing alt'], `missing-alt-${uuid}.txt`, { type: 'text/plain' }));
		await expectError(await multipart('/api/media', token, missingRequiredFieldForm), 400, /Alt es obligatorio/i);

		const uploadForm = new FormData();
		uploadForm.set('_payload', JSON.stringify({ alt: 'REST upload integration test' }));
		uploadForm.set('file', new File(['REST upload bytes'], `http-${uuid}.txt`, { type: 'text/plain' }));
		const createResponse = await multipart('/api/media', token, uploadForm);
		assert.equal(createResponse.status, 201, await createResponse.clone().text());
		const createdBody = (await createResponse.json()) as { doc?: Record<string, unknown>; message?: string };
		assert.match(createdBody.message ?? '', /successfully created/i);
		const created = createdBody.doc;
		assert.ok(created && typeof created.id === 'string');
		mediaId = String(created.id);
		assert.equal(created.filename, `http-${uuid}.txt`);
		assert.equal(created.alt, 'REST upload integration test');
		assert.equal(created.url, `/api/media/${mediaId}/file/http-${uuid}.txt`);
		assert.equal('storageKey' in created, false);

		console.log('[HTTP] upload field options and reference lifecycle');
		const fieldMedia = await flexicms.create({
			collection: 'media',
			data: { alt: 'Local API upload field integration' },
			file: uploadInput(`field-${uuid}.txt`, 'Local API upload field bytes'),
		});
		fieldMediaId = String(fieldMedia.id);
		const uploadFieldOptionsResponse = await request('/api/admin/upload-field/options', {
			method: 'POST',
			headers: authHeaders(token, { 'Content-Type': 'application/json' }),
			body: JSON.stringify({
				ownerCollection: 'posts',
				fieldPath: 'post_image',
				data: {},
				siblingData: {},
				operation: 'create',
				relationTo: 'media',
				includeCreateFields: true,
				validateSelected: true,
				selected: [{ relationTo: 'media', id: fieldMediaId }],
			}),
		});
		assert.equal(uploadFieldOptionsResponse.status, 200, await uploadFieldOptionsResponse.clone().text());
		const uploadFieldOptions = await uploadFieldOptionsResponse.json() as {
			targets?: Array<{ slug: string; canCreate: boolean }>;
			createFields?: Array<{ name: string; required: boolean }>;
			selectedDocs?: Array<{ relationTo: string; doc: Record<string, unknown> }>;
		};
		assert.equal(uploadFieldOptions.targets?.find((target) => target.slug === 'media')?.canCreate, true);
		assert.deepEqual(uploadFieldOptions.createFields?.map((field) => ({ name: field.name, required: field.required })), [
			{ name: 'alt', required: true },
		]);
		assert.equal(uploadFieldOptions.selectedDocs?.[0]?.doc.id, fieldMediaId);

		const ownerPost = await flexicms.create({
			collection: 'posts',
			data: {
				title: `Upload field ${uuid}`,
				slug: `upload-field-${uuid}`,
				zone: 'zone',
				zone_2: 'zone-2',
				address: { city: 'Test city' },
				gallery: [{ url: 'https://example.com/image.png' }],
				layout: [{ blockType: 'quote', text: 'Upload field integration' }],
				post_image: [fieldMediaId],
			},
		});
		uploadFieldPostId = String(ownerPost.id);
		const ownerPostAtDepthZero = await flexicms.findByID({ collection: 'posts', id: uploadFieldPostId, depth: 0 });
		assert.deepEqual(ownerPostAtDepthZero?.post_image, [fieldMediaId]);
		await flexicms.update({ collection: 'posts', id: uploadFieldPostId, data: { post_image: [] } });
		assert.ok(await flexicms.findByID({ collection: 'media', id: fieldMediaId }), 'Removing a reference must not delete its upload.');

		console.log('[HTTP] multipart payload cannot supply a local filePath');
		const filePathCreateForm = new FormData();
		filePathCreateForm.set('_payload', JSON.stringify({ alt: 'filePath must not be accepted', filePath: 'secret.txt' }));
		filePathCreateForm.set('file', new File(['ignored bytes'], `ignored-${uuid}.txt`, { type: 'text/plain' }));
		await expectError(await multipart('/api/media', token, filePathCreateForm), 400, /cannot include "filePath"/i);

		const filePathUpdateForm = new FormData();
		filePathUpdateForm.set('_payload', JSON.stringify({ alt: 'filePath must not be accepted', filePath: 'secret.txt' }));
		filePathUpdateForm.set('file', new File(['ignored replacement'], `ignored-replacement-${uuid}.txt`, { type: 'text/plain' }));
		await expectError(await multipart(`/api/media/${mediaId}`, token, filePathUpdateForm, 'PATCH'), 400, /cannot include "filePath"/i);
		const unchangedAfterFilePathAttempt = await flexicms.findByID({ collection: 'media', id: mediaId, showHiddenFields: true });
		assert.equal(unchangedAfterFilePathAttempt?.filename, `http-${uuid}.txt`);
		assert.equal(unchangedAfterFilePathAttempt?.alt, 'REST upload integration test');

		console.log('[HTTP] legacy/canonical serving, public read access, and rename redirect');
		const legacyResponse = await request(`/api/media/${mediaId}/file`);
		assert.equal(legacyResponse.status, 200);
		assert.equal(await legacyResponse.text(), 'REST upload bytes');
		assert.match(legacyResponse.headers.get('content-type') ?? '', /text\/plain/i);

		const canonicalPath = String(created.url);
		const canonicalResponse = await request(canonicalPath);
		assert.equal(canonicalResponse.status, 200);
		assert.equal(await canonicalResponse.text(), 'REST upload bytes');

		const oldPath = canonicalPath;
		const renameResponse = await request(`/api/media/${mediaId}`, {
			method: 'PATCH',
			headers: authHeaders(token, { 'Content-Type': 'application/json' }),
			body: JSON.stringify({ filename: `renamed-${uuid}.txt` }),
		});
		assert.equal(renameResponse.status, 200, await renameResponse.clone().text());
		const renamedBody = (await renameResponse.json()) as { doc?: Record<string, unknown> };
		assert.equal(renamedBody.doc?.filename, `renamed-${uuid}.txt`);
		assert.equal(renamedBody.doc?.url, `/api/media/${mediaId}/file/renamed-${uuid}.txt`);

		const staleResponse = await request(oldPath, { redirect: 'manual' });
		assert.equal(staleResponse.status, 308);
		assert.equal(staleResponse.headers.get('location'), renamedBody.doc?.url);
		const renamedFileResponse = await request(String(renamedBody.doc?.url));
		assert.equal(renamedFileResponse.status, 200);
		assert.equal(await renamedFileResponse.text(), 'REST upload bytes');

		const replacementForm = new FormData();
		replacementForm.set('_payload', JSON.stringify({ alt: 'REST replacement integration test' }));
		replacementForm.set('file', new File(['replacement bytes'], `replacement-${uuid}.txt`, { type: 'text/plain' }));
		const replacementResponse = await multipart(`/api/media/${mediaId}`, token, replacementForm, 'PATCH');
		assert.equal(replacementResponse.status, 200, await replacementResponse.clone().text());
		const replacementBody = (await replacementResponse.json()) as { doc?: Record<string, unknown> };
		assert.equal(replacementBody.doc?.filename, `replacement-${uuid}.txt`);
		assert.equal(replacementBody.doc?.alt, 'REST replacement integration test');
		assert.equal(replacementBody.doc?.url, `/api/media/${mediaId}/file/replacement-${uuid}.txt`);
		const replacedFileResponse = await request(String(replacementBody.doc?.url));
		assert.equal(replacedFileResponse.status, 200);
		assert.equal(await replacedFileResponse.text(), 'replacement bytes');

		console.log('[HTTP] malformed multipart and configured limits');
		const missingPayload = new FormData();
		missingPayload.set('file', new File(['x'], 'missing-payload.txt', { type: 'text/plain' }));
		await expectError(await multipart('/api/media', token, missingPayload), 400, /_payload.*required/i);

		const noFile = new FormData();
		noFile.set('_payload', JSON.stringify({ alt: 'file required' }));
		await expectError(await multipart('/api/media', token, noFile), 400, /file is required/i);

		const invalidJSON = new FormData();
		invalidJSON.set('_payload', '{invalid');
		await expectError(await multipart('/api/media', token, invalidJSON), 400, /valid JSON/i);

		const duplicateFile = new FormData();
		duplicateFile.set('_payload', '{}');
		duplicateFile.append('file', new File(['one'], 'one.txt', { type: 'text/plain' }));
		duplicateFile.append('file', new File(['two'], 'two.txt', { type: 'text/plain' }));
		await expectError(await multipart('/api/media', token, duplicateFile), 400, /Only one file/i);

		const plainCollectionForm = new FormData();
		plainCollectionForm.set('_payload', JSON.stringify({ title: `No upload ${uuid}` }));
		plainCollectionForm.set('file', new File(['no upload'], 'no-upload.txt', { type: 'text/plain' }));
		await expectError(await multipart('/api/posts', token, plainCollectionForm), 400, /does not have uploads enabled/i);

		const tooLargeField = new FormData();
		tooLargeField.set('_payload', JSON.stringify({ alt: 'x'.repeat(fieldSizeLimit + 1) }));
		await expectError(await multipart('/api/media', token, tooLargeField), 413, /field.*limit/i);

		const oversizedBodyResponse = await requestWithOversizedBody('/api/media', requestSizeLimit);
		await expectError(oversizedBodyResponse, 413, /Request body exceeds/i);

		console.log('[HTTP] remove file preserves the upload document and respects update access');
		await expectError(await request(`/api/media/${mediaId}/file`, { method: 'DELETE' }), 403, /not allowed/i);
		const removeFileResponse = await request(`/api/media/${mediaId}/file`, {
			method: 'DELETE',
			headers: authHeaders(token),
		});
		assert.equal(removeFileResponse.status, 200, await removeFileResponse.clone().text());
		const removeFileBody = (await removeFileResponse.json()) as { doc?: Record<string, unknown> };
		assert.equal(removeFileBody.doc?.id, mediaId);
		assert.equal(removeFileBody.doc?.filename, null);
		assert.equal(removeFileBody.doc?.alt, 'REST replacement integration test');
		assert.equal(removeFileBody.doc?.url, undefined);
		const documentAfterFileRemoval = await request(`/api/media/${mediaId}`);
		assert.equal(documentAfterFileRemoval.status, 200);
		const removedFileResponse = await request(`/api/media/${mediaId}/file`);
		assert.equal(removedFileResponse.status, 404);

		console.log('[HTTP] missing Media returns 404');
		const missingResponse = await request(`/api/media/${randomUUID()}/file/absent.txt`);
		assert.equal(missingResponse.status, 404);

		console.log('Uploads REST HTTP checks passed.');
	} finally {
		if (mediaId && token) {
			await request(`/api/media/${mediaId}`, { method: 'DELETE', headers: authHeaders(token) }).catch(() => undefined);
		}
		if (uploadFieldPostId) {
			await flexicms.delete({ collection: 'posts', id: uploadFieldPostId }).catch(() => undefined);
		}
		if (fieldMediaId) {
			await flexicms.delete({ collection: 'media', id: fieldMediaId }).catch(() => undefined);
		}
		if (userId) {
			await flexicms.delete({ collection: 'users', id: userId }).catch(() => undefined);
		}
	}
}

void main().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
