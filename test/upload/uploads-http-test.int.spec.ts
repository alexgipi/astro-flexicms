import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * Uploads por REST (multipart, serving, rename redirect, límites y remove-file),
 * migrado de `scripts/tests/uploads-http-test.ts`.
 *
 * Es una suite LIVE: necesita el dev server (`TEST_BASE`) y un usuario del Admin
 * sembrado (`TEST_EMAIL` / `TEST_PASSWORD`). Los límites configurados por la app
 * consumidora se inyectan por env (`TEST_UPLOAD_REQUEST_LIMIT`,
 * `TEST_UPLOAD_FIELD_LIMIT`) para no importar su config.
 */
const LIVE = Boolean(process.env.TEST_LIVE);
const BASE = (process.env.TEST_BASE ?? 'http://localhost:4321').replace(/\/$/, '');
const requestSizeLimit = Number(process.env.TEST_UPLOAD_REQUEST_LIMIT ?? 50 * 1024 * 1024);
const fieldSizeLimit = Number(process.env.TEST_UPLOAD_FIELD_LIMIT ?? 1024 * 1024);

function authHeaders(token: string, headers: HeadersInit = {}): Headers {
	const result = new Headers(headers);
	result.set('Authorization', `JWT ${token}`);
	return result;
}

function request(path: string, init: RequestInit = {}): Promise<Response> {
	return fetch(`${BASE}${path}`, init);
}

function multipart(path: string, token: string | undefined, form: FormData, method = 'POST'): Promise<Response> {
	const headers = new Headers();
	if (token) headers.set('Authorization', `JWT ${token}`);
	return request(path, { method, headers, body: form });
}

async function expectError(response: Response, status: number, message: RegExp): Promise<void> {
	expect(response.status).toBe(status);
	const body = (await response.json()) as { errors?: Array<{ message?: string }> };
	expect(body.errors?.[0]?.message ?? '').toMatch(message);
}

function requestWithOversizedBody(path: string, maximum: number): Promise<Response> {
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

describe.skipIf(!LIVE)('uploads REST (live)', () => {
	const uuid = randomUUID();
	let token = '';
	const createdMedia: string[] = [];
	const createdPosts: string[] = [];

	const login = async (): Promise<string> => {
		if (token) return token;
		const response = await request('/api/users/login', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				email: process.env.TEST_EMAIL ?? 'alexgp895@gmail.com',
				password: process.env.TEST_PASSWORD ?? 'FlexiTest-2026!',
			}),
		});
		expect(response.status).toBe(200);
		token = String(((await response.json()) as { token?: string }).token ?? '');
		expect(token.length).toBeGreaterThan(0);
		return token;
	};

	const createMedia = async (alt: string, filename: string, contents: string): Promise<Record<string, unknown>> => {
		await login();
		const form = new FormData();
		form.set('_payload', JSON.stringify({ alt }));
		form.set('file', new File([contents], filename, { type: 'text/plain' }));
		const response = await multipart('/api/media', token, form);
		expect(response.status).toBe(201);
		const body = (await response.json()) as { doc?: Record<string, unknown> };
		const doc = body.doc ?? {};
		createdMedia.push(String(doc.id));
		return doc;
	};

	it('sube por multipart y devuelve el doc REST', async () => {
		await login();

		const unauthenticated = new FormData();
		unauthenticated.set('_payload', JSON.stringify({ alt: 'unauthorized' }));
		unauthenticated.set('file', new File(['denied'], 'denied.txt', { type: 'text/plain' }));
		await expectError(await multipart('/api/media', undefined, unauthenticated), 403, /not allowed/i);

		const missingAlt = new FormData();
		missingAlt.set('_payload', JSON.stringify({}));
		missingAlt.set('file', new File(['missing alt'], `missing-alt-${uuid}.txt`, { type: 'text/plain' }));
		await expectError(await multipart('/api/media', token, missingAlt), 400, /Alt es obligatorio/i);

		const doc = await createMedia('REST upload integration test', `http-${uuid}.txt`, 'REST upload bytes');
		expect(doc.filename).toBe(`http-${uuid}.txt`);
		expect(doc.alt).toBe('REST upload integration test');
		expect(doc.url).toBe(`/api/media/${doc.id}/file/http-${uuid}.txt`);
		expect('storageKey' in doc).toBe(false);
	});

	it('expone el picker del field upload y preserva el upload al quitar la referencia', async () => {
		await login();
		const media = await createMedia('Local API upload field integration', `field-${uuid}.txt`, 'field bytes');

		const optionsResponse = await request('/api/admin/upload-field/options', {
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
				selected: [{ relationTo: 'media', id: media.id }],
			}),
		});
		expect(optionsResponse.status).toBe(200);
		const options = (await optionsResponse.json()) as {
			targets?: Array<{ slug: string; canCreate: boolean }>;
			createFields?: Array<{ name: string; required: boolean }>;
			selectedDocs?: Array<{ relationTo: string; doc: Record<string, unknown> }>;
		};
		expect(options.targets?.find((target) => target.slug === 'media')?.canCreate).toBe(true);
		expect(options.createFields?.map((field) => ({ name: field.name, required: field.required }))).toEqual([
			{ name: 'alt', required: true },
		]);
		expect(options.selectedDocs?.[0]?.doc.id).toBe(media.id);

		const ownerResponse = await request('/api/posts', {
			method: 'POST',
			headers: authHeaders(token, { 'Content-Type': 'application/json' }),
			body: JSON.stringify({
				title: `Upload field ${uuid}`,
				slug: `upload-field-${uuid}`,
				zone: 'zone',
				zone_2: 'zone-2',
				address: { city: 'Test city' },
				gallery: [{ url: 'https://example.com/image.png' }],
				layout: [{ blockType: 'quote', text: 'Upload field integration' }],
				post_image: [media.id],
			}),
		});
		expect(ownerResponse.status).toBe(201);
		const ownerId = String(((await ownerResponse.json()) as { doc?: { id?: string } }).doc?.id ?? '');
		createdPosts.push(ownerId);

		const atDepthZero = await request(`/api/posts/${ownerId}?depth=0`);
		expect(((await atDepthZero.json()) as { post_image?: unknown }).post_image).toEqual([media.id]);

		const clearReference = await request(`/api/posts/${ownerId}`, {
			method: 'PATCH',
			headers: authHeaders(token, { 'Content-Type': 'application/json' }),
			body: JSON.stringify({ post_image: [] }),
		});
		expect(clearReference.status).toBe(200);

		const stillThere = await request(`/api/media/${String(media.id)}`);
		expect(stillThere.status).toBe(200);

		// El payload multipart del owner no puede aportar un filePath local.
		const ownerForm = new FormData();
		ownerForm.set('_payload', JSON.stringify({ title: `No filePath ${uuid}`, filePath: 'secret.png' }));
		await expectError(await multipart('/api/posts', token, ownerForm), 400, /cannot include "filePath"/i);
	});

	it('rechaza filePath en el payload multipart y no toca el documento', async () => {
		await login();
		const media = await createMedia('REST upload integration test', `http-${uuid}.txt`, 'REST upload bytes');

		const createForm = new FormData();
		createForm.set('_payload', JSON.stringify({ alt: 'filePath must not be accepted', filePath: 'secret.txt' }));
		createForm.set('file', new File(['ignored bytes'], `ignored-${uuid}.txt`, { type: 'text/plain' }));
		await expectError(await multipart('/api/media', token, createForm), 400, /cannot include "filePath"/i);

		const updateForm = new FormData();
		updateForm.set('_payload', JSON.stringify({ alt: 'filePath must not be accepted', filePath: 'secret.txt' }));
		updateForm.set(
			'file',
			new File(['ignored replacement'], `ignored-replacement-${uuid}.txt`, { type: 'text/plain' }),
		);
		await expectError(await multipart(`/api/media/${String(media.id)}`, token, updateForm, 'PATCH'), 400, /cannot include "filePath"/i);

		const unchanged = await request(`/api/media/${String(media.id)}`);
		const doc = (await unchanged.json()) as Record<string, unknown>;
		expect(doc.filename).toBe(`http-${uuid}.txt`);
		expect(doc.alt).toBe('REST upload integration test');
	});

	it('sirve el archivo, redirige el rename y acepta el reemplazo', async () => {
		await login();
		const media = await createMedia('REST upload integration test', `http-${uuid}.txt`, 'REST upload bytes');
		const mediaId = String(media.id);

		const legacy = await request(`/api/media/${mediaId}/file`);
		expect(legacy.status).toBe(200);
		expect(await legacy.text()).toBe('REST upload bytes');
		expect(legacy.headers.get('content-type') ?? '').toMatch(/text\/plain/i);

		const canonicalPath = String(media.url);
		const canonical = await request(canonicalPath);
		expect(canonical.status).toBe(200);
		expect(await canonical.text()).toBe('REST upload bytes');

		const rename = await request(`/api/media/${mediaId}`, {
			method: 'PATCH',
			headers: authHeaders(token, { 'Content-Type': 'application/json' }),
			body: JSON.stringify({ filename: `renamed-${uuid}.txt` }),
		});
		expect(rename.status).toBe(200);
		const renamed = ((await rename.json()) as { doc?: Record<string, unknown> }).doc ?? {};
		expect(renamed.filename).toBe(`renamed-${uuid}.txt`);
		expect(renamed.url).toBe(`/api/media/${mediaId}/file/renamed-${uuid}.txt`);

		const stale = await request(canonicalPath, { redirect: 'manual' });
		expect(stale.status).toBe(308);
		expect(stale.headers.get('location')).toBe(renamed.url);

		const renamedFile = await request(String(renamed.url));
		expect(renamedFile.status).toBe(200);
		expect(await renamedFile.text()).toBe('REST upload bytes');

		const replacementForm = new FormData();
		replacementForm.set('_payload', JSON.stringify({ alt: 'REST replacement integration test' }));
		replacementForm.set('file', new File(['replacement bytes'], `replacement-${uuid}.txt`, { type: 'text/plain' }));
		const replacement = await multipart(`/api/media/${mediaId}`, token, replacementForm, 'PATCH');
		expect(replacement.status).toBe(200);
		const replaced = ((await replacement.json()) as { doc?: Record<string, unknown> }).doc ?? {};
		expect(replaced.filename).toBe(`replacement-${uuid}.txt`);
		expect(replaced.alt).toBe('REST replacement integration test');
		expect(replaced.url).toBe(`/api/media/${mediaId}/file/replacement-${uuid}.txt`);

		const replacedFile = await request(String(replaced.url));
		expect(replacedFile.status).toBe(200);
		expect(await replacedFile.text()).toBe('replacement bytes');
	});

	it('rechaza multipart malformado y aplica los límites configurados', async () => {
		await login();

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

		const plainCollection = new FormData();
		plainCollection.set('_payload', JSON.stringify({ title: `No upload ${uuid}` }));
		plainCollection.set('file', new File(['no upload'], 'no-upload.txt', { type: 'text/plain' }));
		await expectError(await multipart('/api/posts', token, plainCollection), 400, /does not have uploads enabled/i);

		const tooLargeField = new FormData();
		tooLargeField.set('_payload', JSON.stringify({ alt: 'x'.repeat(fieldSizeLimit + 1) }));
		await expectError(await multipart('/api/media', token, tooLargeField), 413, /field.*limit/i);

		const oversizedBody = await requestWithOversizedBody('/api/media', requestSizeLimit);
		await expectError(oversizedBody, 413, /Request body exceeds/i);
	});

	it('remove-file preserva el documento y respeta el access de update', async () => {
		await login();
		const media = await createMedia('REST replacement integration test', `replacement-${uuid}.txt`, 'replacement bytes');
		const mediaId = String(media.id);

		await expectError(await request(`/api/media/${mediaId}/file`, { method: 'DELETE' }), 403, /not allowed/i);

		const removed = await request(`/api/media/${mediaId}/file`, {
			method: 'DELETE',
			headers: authHeaders(token),
		});
		expect(removed.status).toBe(200);
		const doc = ((await removed.json()) as { doc?: Record<string, unknown> }).doc ?? {};
		expect(doc.id).toBe(mediaId);
		expect(doc.filename).toBeNull();
		expect(doc.alt).toBe('REST replacement integration test');
		expect(doc.url).toBeUndefined();

		const documentAfterRemoval = await request(`/api/media/${mediaId}`);
		expect(documentAfterRemoval.status).toBe(200);

		const fileAfterRemoval = await request(`/api/media/${mediaId}/file`);
		expect(fileAfterRemoval.status).toBe(404);
	});

	it('devuelve 404 cuando el Media no existe', async () => {
		const missing = await request(`/api/media/${randomUUID()}/file/absent.txt`);
		expect(missing.status).toBe(404);
	});

	afterAll(async () => {
		if (!token) return;
		for (const id of createdPosts.reverse()) {
			await request(`/api/posts/${id}`, { method: 'DELETE', headers: authHeaders(token) }).catch(() => undefined);
		}
		for (const id of createdMedia.reverse()) {
			await request(`/api/media/${id}`, { method: 'DELETE', headers: authHeaders(token) }).catch(() => undefined);
		}
	});
});
