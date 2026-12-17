import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';

import { headersWithCors, matchCustomPath } from '@flexicms/core/api/custom-endpoints';
import type { FlexiCmsRequest } from '@flexicms/core/flexi';

/**
 * Endpoints custom y rutas built-in (rest-api R30–R33), migrado de
 * `scripts/tests/endpoints-test.ts`.
 *
 * La primera suite es determinista (resolución de rutas y CORS con un `req`
 * mínimo). La segunda es LIVE: necesita el dev server, porque prueba los
 * endpoints declarados por la app consumidora.
 */
const LIVE = Boolean(process.env.TEST_LIVE);
const BASE = (process.env.TEST_BASE ?? 'http://localhost:4321').replace(/\/$/, '');

interface HttpResponse {
	status: number;
	body: Record<string, unknown> | null;
}

async function http(path: string, init: RequestInit = {}): Promise<HttpResponse> {
	const response = await fetch(`${BASE}${path}`, {
		...init,
		headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) },
	});
	const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
	return { status: response.status, body };
}

const postData = (data: Record<string, unknown>): Record<string, unknown> => ({
	zone: 'Zona test',
	zone_2: 'Zona 2 test',
	gallery: [{ url: 'https://example.test/endpoints.jpg', alt: 'ep' }],
	layout: [{ blockType: 'quote', text: 'ep' }],
	...data,
});

describe('endpoints: resolución de rutas custom (R31)', () => {
	it('matchea un path estático', () => {
		const matched = matchCustomPath([{ path: '/export', method: 'get', handler: () => new Response() }], 'get', [
			'export',
		]);
		expect(matched?.routeParams).not.toBeNull();
	});

	it('captura un segmento dinámico :id', () => {
		const matched = matchCustomPath(
			[{ path: '/:id/tracking', method: 'get', handler: () => new Response() }],
			'get',
			['abc', 'tracking'],
		);
		expect(matched?.routeParams?.id).toBe('abc');
	});

	it('devuelve null con otro método o distinta longitud', () => {
		const routes = [{ path: '/export', method: 'post' as const, handler: () => new Response() }];
		expect(matchCustomPath(routes, 'get', ['export'])).toBeNull();

		const getRoutes = [{ path: '/export', method: 'get' as const, handler: () => new Response() }];
		expect(matchCustomPath(getRoutes, 'get', ['export', 'extra'])).toBeNull();
	});
});

describe('endpoints: headersWithCors (R33)', () => {
	const request = (origin?: string, cors?: string[]): FlexiCmsRequest =>
		({
			headers: new Headers(origin ? { origin } : {}),
			config: cors ? { cors } : {},
		}) as unknown as FlexiCmsRequest;

	it('añade Access-Control-Allow-Origin con un origen permitido', () => {
		const headers = headersWithCors({ headers: new Headers(), req: request('http://allowed.test', ['http://allowed.test']) });
		expect(headers.get('access-control-allow-origin')).toBe('http://allowed.test');
	});

	it('no añade el header cuando el origen no está permitido', () => {
		const headers = headersWithCors({ headers: new Headers(), req: request(undefined) });
		expect(headers.get('access-control-allow-origin')).toBeNull();
	});
});

describe.skipIf(!LIVE)('endpoints de la app consumidora (live)', () => {
	let token = '';
	let userId = '';
	const created: Array<{ collection: string; id: string }> = [];

	const auth = (init: RequestInit = {}): RequestInit => ({
		...init,
		headers: { ...(init.headers ?? {}), Authorization: `JWT ${token}` },
	});

	it('inicia sesión con el usuario sembrado del entorno', async () => {
		const login = await http('/api/users/login', {
			method: 'POST',
			body: JSON.stringify({
				email: process.env.TEST_EMAIL ?? 'alexgp895@gmail.com',
				password: process.env.TEST_PASSWORD ?? 'FlexiTest-2026!',
			}),
		});
		expect(login.status).toBe(200);
		token = String(login.body?.token ?? '');
		expect(token.length).toBeGreaterThan(0);

		const me = await http('/api/users/me', auth());
		expect(me.status).toBe(200);
		userId = String((me.body?.user as { id?: string } | undefined)?.id ?? '');
		expect(typeof userId).toBe('string');
	});

	it('expone el picker de relationship para globals y collections', async () => {
		const globalPicker = await http(
			'/api/admin/relationship-field/options',
			auth({
				method: 'POST',
				body: JSON.stringify({
					ownerGlobal: 'site_settings',
					fieldPath: 'featured_user',
					data: {},
					siblingData: {},
					operation: 'update',
					relationTo: 'users',
					selected: [{ relationTo: 'users', id: userId }],
				}),
			}),
		);
		expect(globalPicker.status).toBe(200);
		expect(
			(globalPicker.body?.targets as Array<{ slug: string }> | undefined)?.some((target) => target.slug === 'users'),
		).toBe(true);
		expect(Array.isArray(globalPicker.body?.docs)).toBe(true);
		expect(
			(globalPicker.body?.selectedDocs as Array<{ relationTo: string; doc: { id: string } }> | undefined)?.some(
				(item) => item.relationTo === 'users' && item.doc.id === userId,
			),
		).toBe(true);

		const collectionPicker = await http(
			'/api/admin/relationship-field/options',
			auth({
				method: 'POST',
				body: JSON.stringify({
					ownerCollection: 'posts',
					fieldPath: 'author',
					data: {},
					siblingData: {},
					operation: 'update',
					relationTo: 'users',
					selected: [{ relationTo: 'users', id: userId }],
				}),
			}),
		);
		expect(collectionPicker.status).toBe(200);
		expect(
			(collectionPicker.body?.selectedDocs as Array<{ relationTo: string; doc: { id: string } }> | undefined)?.some(
				(item) => item.relationTo === 'users' && item.doc.id === userId,
			),
		).toBe(true);
	});

	it('resuelve relationship y upload dentro de bloques embebidos de richText', async () => {
		const siblingData = { blockType: 'imageBlock', blockName: 'img', content: null, style: null };
		const relationshipPicker = await http(
			'/api/admin/relationship-field/options',
			auth({
				method: 'POST',
				body: JSON.stringify({
					ownerCollection: 'pages',
					fieldPath: 'rich_body.block.22.media_file_relationship',
					data: {},
					siblingData,
					includeDocs: false,
					operation: 'update',
					relationTo: 'media',
					selected: [],
				}),
			}),
		);
		expect(relationshipPicker.status).toBe(200);
		expect(
			(relationshipPicker.body?.targets as Array<{ slug: string }> | undefined)?.some((target) => target.slug === 'media'),
		).toBe(true);

		const uploadPicker = await http(
			'/api/admin/upload-field/options',
			auth({
				method: 'POST',
				body: JSON.stringify({
					ownerCollection: 'pages',
					fieldPath: 'rich_body.block.22.media_file_upload',
					data: {},
					siblingData,
					operation: 'update',
					relationTo: 'media',
					selected: [],
				}),
			}),
		);
		expect(uploadPicker.status).toBe(200);
		expect(
			(uploadPicker.body?.targets as Array<{ slug: string }> | undefined)?.some((target) => target.slug === 'media'),
		).toBe(true);
	});

	it('actualiza un global por POST (método del formulario Admin)', async () => {
		const current = await http('/api/globals/site_settings');
		const tagline = current.body?.tagline;

		const update = await http(
			'/api/globals/site_settings',
			auth({ method: 'POST', body: JSON.stringify({ tagline }) }),
		);
		expect(update.status).toBe(200);
		expect(update.body?.tagline).toBe(tagline);
	});

	it('sirve los custom endpoints de config y de colección', async () => {
		const hello = await http('/api/hello/world');
		expect(hello.status).toBe(200);
		expect(hello.body?.message).toBe('hi world');
		expect(hello.body?.flexicms).toBe('function');

		const helloBody = await http('/api/hello', {
			method: 'POST',
			body: JSON.stringify({ duration: 5, locale: 'en' }),
		});
		expect(helloBody.status).toBe(200);
		expect((helloBody.body?.data as { duration?: number } | undefined)?.duration).toBe(5);
		expect(helloBody.body?.locale).toBe('en');

		const post = await http(
			'/api/posts',
			auth({ method: 'POST', body: JSON.stringify(postData({ title: `Endpoints ${randomUUID()}` })) }),
		);
		expect(post.status).toBe(201);
		const postId = String((post.body?.doc as { id?: string } | undefined)?.id ?? '');
		created.push({ collection: 'posts', id: postId });

		const tracking = await http(`/api/posts/${postId}/tracking`);
		expect(tracking.status).toBe(200);
		expect(tracking.body?.id).toBe(postId);
		expect(tracking.body?.exists).toBe(true);

		const trackingMissing = await http('/api/posts/00000000-0000-0000-0000-000000000000/tracking');
		expect(trackingMissing.status).toBe(200);
		expect(trackingMissing.body?.exists).toBe(false);

		const trackingBody = await http(`/api/posts/${postId}/tracking`, {
			method: 'POST',
			body: JSON.stringify({ event: 'view' }),
		});
		expect(trackingBody.status).toBe(200);
		expect((trackingBody.body?.data as { event?: string } | undefined)?.event).toBe('view');

		const whoami = await http('/api/posts/whoami', auth());
		expect(whoami.status).toBe(200);
		expect((whoami.body?.user as { id?: string } | undefined)?.id).toBe(userId);

		const guestWhoami = await http('/api/posts/whoami');
		expect(guestWhoami.status).toBe(200);
		expect(guestWhoami.body?.user).toBeNull();

		const exported = await http('/api/globals/site_settings/export');
		expect(exported.status).toBe(200);
		expect(exported.body?.global).toBe('FlexiCMS');
	});

	it('mantiene intactas las rutas built-in', async () => {
		const builtIn = await http(`/api/users/${userId}`, auth());
		expect(builtIn.status).toBe(200);
		expect(builtIn.body?.id).toBe(userId);

		const unknownCollection = await http('/api/nonexistent-col');
		expect(unknownCollection.status).toBe(404);
	});

	afterAll(async () => {
		if (!token) return;
		for (const entry of created.reverse()) {
			await http(`/api/${entry.collection}/${entry.id}`, auth({ method: 'DELETE' })).catch(() => undefined);
		}
	});
});
