import { it } from 'vitest';
/**
 * Checks HTTP del field `upload`: endpoint de candidates del picker, previews,
 * `filterOptions` (Where y función por operación), subida rápida con create del
 * destino (access.create y hooks) y serving de variantes `?size=`.
 *
 * Requiere el dev server: `pnpm test:upload-field:http`.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { getFlexicms } from '@flexicms/core/local-api';

const BASE = (process.env.TEST_BASE ?? 'http://localhost:4321').replace(/\/$/, '');

const PNG_1X1 = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
	'base64',
);

interface Target {
	slug: string;
	label: string;
	canCreate: boolean;
	displayPreview: boolean;
	adminThumbnail?: string;
	fields?: Array<{ name: string }>;
	defaultColumns?: string[];
}

interface OptionsBody {
	targets: Target[];
	docs: Array<Record<string, unknown>>;
	selectedDocs: Array<{ relationTo: string; doc: Record<string, unknown> }>;
	invalidSelected: string[];
	createFields?: Array<{ name: string; required: boolean }>;
	totalDocs?: number;
	totalPages?: number;
	hasPrevPage?: boolean;
	hasNextPage?: boolean;
}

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
	assert.equal(response.status, status, await response.clone().text());
	const body = (await response.json()) as { errors?: Array<{ message?: string }> };
	assert.match(body.errors?.[0]?.message ?? '', message);
}

function optionsPayload(body: Record<string, unknown>): string {
	return JSON.stringify({ data: {}, siblingData: {}, operation: 'create', ...body });
}

async function postOptions(token: string, body: Record<string, unknown>): Promise<Response> {
	return request('/api/admin/upload-field/options', {
		method: 'POST',
		headers: authHeaders(token, { 'Content-Type': 'application/json' }),
		body: optionsPayload(body),
	});
}

async function readOptions(response: Response): Promise<OptionsBody> {
	assert.equal(response.status, 200, await response.clone().text());
	return (await response.json()) as OptionsBody;
}

function uploadForm(payload: Record<string, unknown>, file: File): FormData {
	const form = new FormData();
	form.set('_payload', JSON.stringify(payload));
	form.set('file', file);
	return form;
}

function pngFile(name: string): File {
	return new File([new Uint8Array(PNG_1X1)], name, { type: 'image/png' });
}

function textFile(name: string, contents: string): File {
	return new File([contents], name, { type: 'text/plain' });
}

async function main(): Promise<void> {
	const flexicms = getFlexicms();
	const uuid = randomUUID();
	const email = `upload-field-http-${uuid}@example.com`;
	const username = `ufh-${uuid.replaceAll('-', '').slice(0, 20)}`;
	const password = 'FlexiUploadField-HTTP-2026!';
	const created: Array<{ collection: string; id: string }> = [];
	let userId: string | undefined;
	let token: string | undefined;

	try {
		const user = await flexicms.create({
			collection: 'users',
			data: { name: 'Upload Field HTTP Test', email, username, password },
			disableVerificationEmail: true,
			showHiddenFields: true,
		});
		userId = String(user.id);
		const verificationToken = (user as { _verificationToken?: string })._verificationToken;
		assert.ok(verificationToken, 'Expected a verification token for the test user.');
		assert.equal(await flexicms.verifyEmail({ collection: 'users', token: verificationToken }), true);
		token = String((await flexicms.login({ collection: 'users', email, password })).token);
		assert.ok(token && token !== 'undefined', 'Expected a JWT for the test user.');

		console.log('[HTTP] candidates respect a Where filterOptions and expose create fields');
		const png = await flexicms.create({
			collection: 'media',
			data: { alt: `hero ${uuid}` },
			file: { name: `hero-${uuid}.png`, size: PNG_1X1.byteLength, mimeType: 'image/png', data: new Uint8Array(PNG_1X1) },
		});
		const pngId = String(png.id);
		created.push({ collection: 'media', id: pngId });
		const txt = await flexicms.create({
			collection: 'media',
			data: { alt: `notes ${uuid}` },
			file: { name: `notes-${uuid}.txt`, size: 5, mimeType: 'text/plain', data: new TextEncoder().encode('notes') },
		});
		const txtId = String(txt.id);
		created.push({ collection: 'media', id: txtId });

		const heroOptions = await readOptions(await postOptions(token, {
			ownerCollection: 'posts',
			fieldPath: 'post_hero',
			relationTo: 'media',
			includeCreateFields: true,
			validateSelected: true,
			selected: [{ relationTo: 'media', id: pngId }],
		}));
		assert.deepEqual(
			heroOptions.targets.map(({ slug, canCreate, displayPreview, adminThumbnail }) => ({
				slug,
				canCreate,
				displayPreview,
				adminThumbnail,
			})),
			[{ slug: 'media', canCreate: true, displayPreview: true, adminThumbnail: 'thumbnail' }],
			'displayPreview without override delega en UploadConfig y adminThumbnail se toma del destino',
		);
		assert.deepEqual(
			heroOptions.createFields?.map(({ name, required }) => ({ name, required })),
			[{ name: 'alt', required: true }],
			'Solo se piden los campos escalares requeridos y editables del destino',
		);
		assert.ok(
			heroOptions.docs.some((doc) => doc.id === pngId),
			'El documento que cumple el filtro debe aparecer como candidato',
		);
		assert.ok(
			!heroOptions.docs.some((doc) => doc.id === txtId),
			'filterOptions debe excluir los candidatos que no cumplen el Where',
		);
		for (const doc of heroOptions.docs) {
			assert.equal(doc.mimeType, 'image/png');
			assert.equal(typeof doc.url, 'string', 'Cada candidato debe traer la URL de preview');
			assert.equal(typeof doc.thumbnailURL, 'string', 'Cada candidato debe traer la miniatura de admin');
		}
		assert.deepEqual(heroOptions.invalidSelected, []);
		assert.equal(heroOptions.selectedDocs[0]?.doc.id, pngId, 'El documento ya referenciado se devuelve populado');
		assert.ok(heroOptions.targets[0]?.fields?.some((field) => field.name === 'alt'), 'El target incluye la metadata de campos para el drawer picker');
		assert.ok(heroOptions.targets[0]?.defaultColumns?.includes('alt'), 'El target incluye las columnas por defecto del listado');

		console.log('[HTTP] paginación del drawer picker y related-form upload');
		const paged = await readOptions(await postOptions(token, {
			ownerCollection: 'posts',
			fieldPath: 'post_hero',
			relationTo: 'media',
			page: 1,
			limit: 1,
			pagination: true,
		}));
		assert.equal(paged.docs.length, 1, 'El drawer picker pagina los documentos del target');
		assert.equal(typeof paged.totalDocs, 'number');
		assert.equal(typeof paged.totalPages, 'number');
		const relatedCreate = await request('/api/admin/related-form', {
			method: 'POST',
			headers: authHeaders(token, { 'Content-Type': 'application/json' }),
			body: JSON.stringify({
				ownerCollection: 'posts',
				fieldPath: 'post_hero',
				fieldType: 'upload',
				targetCollection: 'media',
				action: 'create',
				ownerMode: 'create',
				data: {},
				siblingData: {},
			}),
		});
		assert.equal(relatedCreate.status, 200, await relatedCreate.clone().text());
		const relatedCreateBody = (await relatedCreate.json()) as { slug: string; mode: string; upload?: unknown; fields?: Array<{ name: string }> };
		assert.equal(relatedCreateBody.slug, 'media');
		assert.equal(relatedCreateBody.mode, 'create');
		assert.ok(relatedCreateBody.upload, 'El drawer create recibe la metadata de upload de la colección destino');
		assert.ok(relatedCreateBody.fields?.some((field) => field.name === 'alt'), 'El drawer create recibe los campos del DocForm destino');
		const relatedEdit = await request('/api/admin/related-form', {
			method: 'POST',
			headers: authHeaders(token, { 'Content-Type': 'application/json' }),
			body: JSON.stringify({
				ownerCollection: 'posts',
				fieldPath: 'post_hero',
				fieldType: 'upload',
				targetCollection: 'media',
				action: 'edit',
				targetId: pngId,
				ownerMode: 'create',
				data: {},
				siblingData: {},
			}),
		});
		assert.equal(relatedEdit.status, 200, await relatedEdit.clone().text());
		const relatedEditBody = (await relatedEdit.json()) as { slug: string; mode: string; initial?: { id?: string } };
		assert.equal(relatedEditBody.mode, 'edit');
		assert.equal(String(relatedEditBody.initial?.id), pngId, 'El drawer edit carga el documento Media seleccionado');

		console.log('[HTTP] validateSelected rechaza la referencia que no cumple el filtro');
		const invalidHero = await readOptions(await postOptions(token, {
			ownerCollection: 'posts',
			fieldPath: 'post_hero',
			relationTo: 'media',
			validateSelected: true,
			selected: [{ relationTo: 'media', id: txtId }],
		}));
		assert.deepEqual(invalidHero.invalidSelected, [`media:${txtId}`]);
		assert.deepEqual(invalidHero.selectedDocs, []);

		const nonUploadField = await postOptions(token, { ownerCollection: 'posts', fieldPath: 'title' });
		await expectError(nonUploadField, 400, /no corresponde a un field upload/i);
		const unknownOwner = await postOptions(token, { ownerCollection: 'no_existe', fieldPath: 'post_hero' });
		await expectError(unknownOwner, 404, /Unknown collection/i);
		const missingParams = await request('/api/admin/upload-field/options', {
			method: 'POST',
			headers: authHeaders(token, { 'Content-Type': 'application/json' }),
			body: JSON.stringify({}),
		});
		await expectError(missingParams, 400, /Faltan ownerCollection o fieldPath/i);

		console.log('[HTTP] búsqueda de candidatos');
		const searchResponse = await readOptions(await postOptions(token, {
			ownerCollection: 'posts',
			fieldPath: 'post_hero',
			relationTo: 'media',
			search: `hero ${uuid}`,
		}));
		assert.ok(searchResponse.docs.some((doc) => doc.id === pngId));
		assert.ok(!searchResponse.docs.some((doc) => doc.id === txtId));

		console.log('[HTTP] subida rápida desde el picker: create del destino y selección automática');
		const quickForm = uploadForm({ alt: 'quick hero' }, pngFile(`quick-${uuid}.png`));
		const quickResponse = await multipart('/api/media', token, quickForm);
		assert.equal(quickResponse.status, 201, await quickResponse.clone().text());
		const quickBody = (await quickResponse.json()) as { doc?: Record<string, unknown> };
		const quickId = String(quickBody.doc?.id);
		created.push({ collection: 'media', id: quickId });
		assert.equal(quickBody.doc?.alt, 'quick hero');
		assert.equal(quickBody.doc?.url, `/api/media/${quickId}/file/quick-${uuid}.png`);
		const afterQuickUpload = await readOptions(await postOptions(token, {
			ownerCollection: 'posts',
			fieldPath: 'post_hero',
			relationTo: 'media',
			validateSelected: true,
			selected: [{ relationTo: 'media', id: quickId }],
		}));
		assert.deepEqual(afterQuickUpload.invalidSelected, []);
		assert.equal(afterQuickUpload.selectedDocs[0]?.doc.id, quickId, 'El documento recién creado se puede seleccionar');

		console.log('[HTTP] preview protegido y variantes de tamaño');
		const preview = await request(String(png.url));
		assert.equal(preview.status, 200, await preview.clone().text());
		assert.match(preview.headers.get('content-type') ?? '', /image\/png/i);
		const thumbnail = await request(`${String(png.url)}?size=thumbnail`);
		assert.equal(thumbnail.status, 200, await thumbnail.clone().text());
		assert.match(thumbnail.headers.get('content-type') ?? '', /image\/png/i);
		assert.ok((await thumbnail.arrayBuffer()).byteLength > 0);
		const unknownSize = await request(`${String(png.url)}?size=does-not-exist`);
		await expectError(unknownSize, 404, /size was not found/i);

		console.log('[HTTP] el field upload no acepta filePath en el payload del owner');
		const ownerForm = new FormData();
		ownerForm.set('_payload', JSON.stringify({ post_hero: pngId, filePath: 'secret.png' }));
		await expectError(await multipart('/api/posts', token, ownerForm), 400, /cannot include "filePath"/i);

		console.log('Upload field REST HTTP checks passed.');
	} finally {
		for (const entry of created.reverse()) {
			await flexicms.delete({ collection: entry.collection, id: entry.id }).catch(() => undefined);
		}
		if (userId) {
			await flexicms.delete({ collection: 'users', id: userId }).catch(() => undefined);
		}
	}
}

it.skipIf(!process.env.TEST_LIVE)('upload-field-http-test checks', async () => {
	await main();
});
