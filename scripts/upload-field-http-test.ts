/**
 * Checks HTTP del field `upload`: endpoint de candidates del picker, previews,
 * `filterOptions` (Where y función por operación), subida rápida con create del
 * destino (access.create y hooks) y serving de variantes `?size=`.
 *
 * Requiere el dev server: `pnpm test:upload-field:http`.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { getFlexicms } from '../src/lib/local-api';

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
}

interface OptionsBody {
	targets: Target[];
	docs: Array<Record<string, unknown>>;
	selectedDocs: Array<{ relationTo: string; doc: Record<string, unknown> }>;
	invalidSelected: string[];
	createFields?: Array<{ name: string; required: boolean }>;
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

	const track = (collection: string, doc: Record<string, unknown> | undefined): void => {
		if (doc && typeof doc.id === 'string') created.push({ collection, id: doc.id });
	};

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

		console.log('[HTTP] destinos polimórficos, access.create y displayPreview del field');
		const assetOptions = await readOptions(await postOptions(token, {
			ownerCollection: 'posts',
			fieldPath: 'post_asset',
			relationTo: 'media',
		}));
		assert.deepEqual(
			assetOptions.targets.map(({ slug, canCreate, displayPreview }) => ({ slug, canCreate, displayPreview })),
			[
				{ slug: 'media', canCreate: true, displayPreview: false },
				{ slug: 'uploads-field-readonly-media', canCreate: false, displayPreview: false },
				{ slug: 'uploads-field-hooks-media', canCreate: true, displayPreview: false },
			],
			'canCreate refleja access.create del destino y displayPreview del field manda sobre UploadConfig',
		);
		const foreignTarget = await postOptions(token, {
			ownerCollection: 'posts',
			fieldPath: 'post_asset',
			relationTo: 'uploads-http-private-media',
		});
		await expectError(foreignTarget, 400, /no está permitida/i);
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

		console.log('[HTTP] filterOptions como función distingue create y update');
		const allowedMedia = await flexicms.create({
			collection: 'media',
			data: { alt: 'picker-allowed' },
			file: { name: `allowed-${uuid}.txt`, size: 6, mimeType: 'text/plain', data: new TextEncoder().encode('picker') },
		});
		const allowedId = String(allowedMedia.id);
		created.push({ collection: 'media', id: allowedId });
		const blockedMedia = await flexicms.create({
			collection: 'media',
			data: { alt: `picker-denied-${uuid}` },
			file: { name: `denied-${uuid}.txt`, size: 6, mimeType: 'text/plain', data: new TextEncoder().encode('picker') },
		});
		const blockedId = String(blockedMedia.id);
		created.push({ collection: 'media', id: blockedId });

		const createCandidates = await readOptions(await postOptions(token, {
			ownerCollection: 'posts',
			fieldPath: 'post_asset',
			relationTo: 'media',
		}));
		assert.ok(createCandidates.docs.some((doc) => doc.id === allowedId));
		assert.ok(!createCandidates.docs.some((doc) => doc.id === blockedId));
		const updateCandidates = await readOptions(await postOptions(token, {
			ownerCollection: 'posts',
			fieldPath: 'post_asset',
			relationTo: 'media',
			operation: 'update',
		}));
		assert.ok(updateCandidates.docs.some((doc) => doc.id === allowedId));
		assert.ok(updateCandidates.docs.some((doc) => doc.id === blockedId));
		const functionFilterSelected = await readOptions(await postOptions(token, {
			ownerCollection: 'posts',
			fieldPath: 'post_asset',
			relationTo: 'media',
			validateSelected: true,
			selected: [{ relationTo: 'media', id: blockedId }],
		}));
		assert.deepEqual(functionFilterSelected.invalidSelected, [`media:${blockedId}`]);
		assert.deepEqual(functionFilterSelected.selectedDocs, []);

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
		const quickForm = uploadForm({ alt: 'picker-allowed' }, textFile(`quick-${uuid}.txt`, 'quick upload bytes'));
		const quickResponse = await multipart('/api/media', token, quickForm);
		assert.equal(quickResponse.status, 201, await quickResponse.clone().text());
		const quickBody = (await quickResponse.json()) as { doc?: Record<string, unknown> };
		const quickId = String(quickBody.doc?.id);
		created.push({ collection: 'media', id: quickId });
		assert.equal(quickBody.doc?.alt, 'picker-allowed');
		assert.equal(quickBody.doc?.url, `/api/media/${quickId}/file/quick-${uuid}.txt`);
		const afterQuickUpload = await readOptions(await postOptions(token, {
			ownerCollection: 'posts',
			fieldPath: 'post_asset',
			relationTo: 'media',
			validateSelected: true,
			selected: [{ relationTo: 'media', id: quickId }],
		}));
		assert.deepEqual(afterQuickUpload.invalidSelected, []);
		assert.equal(afterQuickUpload.selectedDocs[0]?.doc.id, quickId, 'El documento recién creado se puede seleccionar');

		console.log('[HTTP] la subida rápida respeta access.create del destino');
		const deniedForm = uploadForm({ alt: 'picker-allowed' }, textFile(`denied-${uuid}.txt`, 'denied upload bytes'));
		await expectError(
			await multipart('/api/uploads-field-readonly-media', token, deniedForm),
			403,
			/not allowed/i,
		);
		const deniedTargets = await readOptions(await postOptions(token, {
			ownerCollection: 'posts',
			fieldPath: 'post_asset',
			relationTo: 'uploads-field-readonly-media',
			includeCreateFields: true,
		}));
		assert.equal(deniedTargets.targets.find((target) => target.slug === 'uploads-field-readonly-media')?.canCreate, false);
		assert.equal(deniedTargets.createFields, undefined, 'Sin create no se piden los campos de creación');

		console.log('[HTTP] la subida rápida ejecuta los hooks del destino');
		const hooksForm = uploadForm({ alt: 'picker-allowed' }, textFile(`hooks-${uuid}.txt`, 'hooks upload bytes'));
		const hooksResponse = await multipart('/api/uploads-field-hooks-media', token, hooksForm);
		assert.equal(hooksResponse.status, 201, await hooksResponse.clone().text());
		const hooksBody = (await hooksResponse.json()) as { doc?: Record<string, unknown> };
		track('uploads-field-hooks-media', hooksBody.doc);
		assert.equal(hooksBody.doc?.alt, 'changed:validated:picker-allowed');
		assert.deepEqual(hooksBody.doc?.hookTrace, [
			'create:beforeOperation',
			'create:beforeValidate',
			'create:beforeChange',
			'create:afterChange',
		]);
		const afterHooksUpload = await readOptions(await postOptions(token, {
			ownerCollection: 'posts',
			fieldPath: 'post_asset',
			relationTo: 'uploads-field-hooks-media',
			operation: 'update',
			validateSelected: true,
			selected: [{ relationTo: 'uploads-field-hooks-media', id: String(hooksBody.doc?.id) }],
		}));
		assert.deepEqual(afterHooksUpload.invalidSelected, []);
		assert.equal(
			afterHooksUpload.selectedDocs[0]?.doc.alt,
			'changed:validated:picker-allowed',
			'El preview usa el documento devuelto por el create, sin refetch del owner',
		);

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

void main().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
