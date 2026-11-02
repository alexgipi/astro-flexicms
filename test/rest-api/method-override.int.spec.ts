import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';

import { METHOD_OVERRIDE_HEADER } from '@flexicms/core/api/method-override';

/**
 * Method override en REST (R34), migrado de `scripts/tests/method-override-test.ts`.
 *
 * Es una suite LIVE: necesita el dev server (`TEST_BASE`) y un usuario del Admin
 * sembrado (`TEST_EMAIL` / `TEST_PASSWORD`). Sin `TEST_LIVE` se reporta como
 * skipped, nunca como passed.
 */
const LIVE = Boolean(process.env.TEST_LIVE);
const BASE = (process.env.TEST_BASE ?? 'http://localhost:4321').replace(/\/$/, '');

interface HttpResponse {
	status: number;
	body: Record<string, unknown> | null;
}

async function http(path: string, init: RequestInit = {}): Promise<HttpResponse> {
	const response = await fetch(`${BASE}${path}`, init);
	const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
	return { status: response.status, body };
}

/** POST con method override y body form-urlencoded (payload R34). */
async function overrideForm(
	path: string,
	params: Record<string, string> = {},
	init: RequestInit = {},
): Promise<HttpResponse> {
	return http(path, {
		method: 'POST',
		...init,
		headers: {
			'Content-Type': 'application/x-www-form-urlencoded',
			[METHOD_OVERRIDE_HEADER]: 'GET',
			...(init.headers ?? {}),
		},
		body: new URLSearchParams(params).toString(),
	});
}

const postData = (data: Record<string, unknown>): Record<string, unknown> => ({
	zone: 'Zona test',
	zone_2: 'Zona 2 test',
	gallery: [{ url: 'https://example.test/method-override.jpg', alt: 'mo' }],
	layout: [{ blockType: 'quote', text: 'mo' }],
	...data,
});

describe.skipIf(!LIVE)('REST method override (live)', () => {
	const created: Array<{ collection: string; id: string }> = [];
	let token = '';

	const auth = (init: RequestInit = {}): RequestInit => ({
		...init,
		headers: { ...(init.headers ?? {}), Authorization: `JWT ${token}` },
	});

	const login = async (): Promise<string> => {
		if (token) return token;
		const response = await http('/api/users/login', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				email: process.env.TEST_EMAIL ?? 'alexgp895@gmail.com',
				password: process.env.TEST_PASSWORD ?? 'FlexiTest-2026!',
			}),
		});
		token = String(response.body?.token ?? '');
		return token;
	};

	const createPost = async (title: string): Promise<{ id: string; title: string }> => {
		await login();
		const response = await http(
			'/api/posts',
			auth({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(postData({ title })) }),
		);
		expect(response.status).toBe(201);
		const doc = response.body?.doc as { id: string; title: string };
		created.push({ collection: 'posts', id: doc.id });
		return doc;
	};

	it('resuelve POST /api/{col} como find con query en el body form', async () => {
		const post = await createPost(`MethodOverride ${randomUUID()}`);

		const overrideList = await overrideForm('/api/posts', { limit: '1', depth: '0' });
		expect(overrideList.status).toBe(200);
		expect(Array.isArray(overrideList.body?.docs)).toBe(true);
		expect((overrideList.body?.docs as unknown[]).length).toBe(1);
		expect(overrideList.body?.limit).toBe(1);
		expect(Number(overrideList.body?.totalDocs)).toBeGreaterThanOrEqual(1);

		const plainGet = await http('/api/posts?limit=1&depth=0');
		expect(JSON.stringify(overrideList.body)).toBe(JSON.stringify(plainGet.body));

		const overrideWhere = await overrideForm('/api/posts', { 'where[id][equals]': post.id, depth: '0' });
		expect(overrideWhere.status).toBe(200);
		const whereDocs = overrideWhere.body?.docs as Array<{ id: string }>;
		expect(whereDocs.length).toBe(1);
		expect(whereDocs[0]?.id).toBe(post.id);

		const overrideSort = await overrideForm('/api/posts', { sort: 'title', limit: '1', depth: '0' });
		expect(overrideSort.status).toBe(200);
		expect(Array.isArray(overrideSort.body?.docs)).toBe(true);

		const jsonList = await http('/api/posts', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', [METHOD_OVERRIDE_HEADER]: 'GET' },
			body: JSON.stringify({ limit: 1 }),
		});
		expect(jsonList.status).toBe(400);
	});

	it('resuelve POST /api/{col}/{id} como findByID', async () => {
		const post = await createPost(`MethodOverrideById ${randomUUID()}`);

		const byIdForm = await overrideForm(`/api/posts/${post.id}`, { depth: '0' });
		expect(byIdForm.status).toBe(200);
		expect(byIdForm.body?.id).toBe(post.id);
		expect(byIdForm.body?.title).toBe(post.title);

		const byIdJson = await http(`/api/posts/${post.id}`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', [METHOD_OVERRIDE_HEADER]: 'GET' },
			body: JSON.stringify({ data: { depth: 0 } }),
		});
		expect(byIdJson.status).toBe(200);
		expect(byIdJson.body?.id).toBe(post.id);

		const noHeader = await http(`/api/posts/${post.id}`, {
			method: 'POST',
			body: JSON.stringify({ title: 'nope' }),
		});
		expect(noHeader.status).toBe(405);

		const untouched = await http(`/api/posts/${post.id}`);
		expect(untouched.body?.title).toBe(post.title);

		const missing = await http('/api/posts/00000000-0000-0000-0000-000000000000', {
			method: 'POST',
			headers: { [METHOD_OVERRIDE_HEADER]: 'GET' },
		});
		expect(missing.status).toBe(404);
	});

	it('resuelve POST /api/globals/{global} como findGlobal', async () => {
		const overrideGlobal = await overrideForm('/api/globals/site_settings', { depth: '0' });
		expect(overrideGlobal.status).toBe(200);
		expect(overrideGlobal.body?.company_name).toBeDefined();

		const plainGet = await http('/api/globals/site_settings?depth=0');
		expect(JSON.stringify(overrideGlobal.body)).toBe(JSON.stringify(plainGet.body));

		const jsonGlobal = await http('/api/globals/site_settings', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', [METHOD_OVERRIDE_HEADER]: 'GET' },
			body: JSON.stringify({ tagline: 'no debe aplicarse' }),
		});
		expect(jsonGlobal.status).toBe(400);
		const after = await http('/api/globals/site_settings');
		expect(after.body?.tagline).not.toBe('no debe aplicarse');
	});

	it('mantiene POST como create/update sin la cabecera de override', async () => {
		await login();
		const response = await http(
			'/api/posts',
			auth({
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(postData({ title: `R34 create ${randomUUID()}` })),
			}),
		);
		expect(response.status).toBe(201);
		const doc = response.body?.doc as { id?: string };
		expect(typeof doc?.id).toBe('string');
		if (doc?.id) created.push({ collection: 'posts', id: doc.id });
	});

	afterAll(async () => {
		if (!token) return;
		for (const entry of created.reverse()) {
			await http(`/api/${entry.collection}/${entry.id}`, auth({ method: 'DELETE' })).catch(() => undefined);
		}
	});
});
