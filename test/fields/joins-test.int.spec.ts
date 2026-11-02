import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * Field `join` por REST y su SSR en el Admin (fields/join R5), migrado de
 * `scripts/tests/joins-test.ts`.
 *
 * Es una suite LIVE: necesita el dev server (`TEST_BASE`), la DB de ese servidor
 * y un usuario del Admin sembrado (`TEST_EMAIL` / `TEST_PASSWORD`). Las colecciones
 * `variants`/`products` de los casos de drawer las aporta la app que sirve el dev
 * server, no una fixture de test (spec T3.1/T5.1).
 */
const LIVE = Boolean(process.env.TEST_LIVE);
const BASE = (process.env.TEST_BASE ?? 'http://localhost:4321').replace(/\/$/, '');

interface HttpResponse {
	status: number;
	body: Record<string, unknown> | null;
	headers: Headers;
}

async function http(path: string, init: RequestInit = {}): Promise<HttpResponse> {
	const response = await fetch(`${BASE}${path}`, {
		...init,
		headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) },
	});
	const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
	return { status: response.status, body, headers: response.headers };
}

const big = (value: number): string => `${value}${randomUUID().replace(/-/g, '').slice(0, 12)}`;

describe.skipIf(!LIVE)('join field por REST y Admin SSR (live)', () => {
	let cookie = '';
	const created: Array<{ collection: string; id: string }> = [];
	let userId = '';
	let otherId = '';
	let commentIds: string[] = [];
	let strayId = '';

	const withSession = (init: RequestInit = {}): RequestInit => ({
		...init,
		headers: { ...(init.headers ?? {}), Cookie: cookie },
	});

	const createDoc = async (
		collection: string,
		body: Record<string, unknown>,
		init: RequestInit = {},
	): Promise<Record<string, unknown>> => {
		const response = await http(`/api/${collection}`, withSession({ method: 'POST', body: JSON.stringify(body), ...init }));
		expect(response.status).toBe(201);
		const doc = (response.body?.doc as Record<string, unknown>) ?? {};
		created.push({ collection, id: String(doc.id) });
		return doc;
	};

	beforeAll(async () => {
		const login = await http('/api/users/login', {
			method: 'POST',
			body: JSON.stringify({
				email: process.env.TEST_EMAIL ?? 'alexgp895@gmail.com',
				password: process.env.TEST_PASSWORD ?? 'FlexiTest-2026!',
			}),
		});
		expect(login.status).toBe(200);
		cookie = login.headers.get('set-cookie')?.split(';')[0] ?? '';
		expect(cookie.startsWith('flexicms-token=')).toBe(true);

		const target = await createDoc('users', {
			name: 'Join Target',
			email: `join-${big(Date.now())}@test.dev`,
			username: big(1),
			password: 'JoinTest-2026!',
		});
		userId = String(target.id);
		const other = await createDoc('users', {
			name: 'Join Other',
			email: `other-${big(Date.now())}@test.dev`,
			username: big(2),
			password: 'JoinTest-2026!',
		});
		otherId = String(other.id);

		// `defaultSort: '-createdAt'` necesita timestamps distintos: dos escrituras
		// consecutivas comparten milisegundo y el orden quedaría indefinido.
		const first = await createDoc('comments', { title: 'J1', body: 'uno', author: userId });
		await new Promise((resolve) => setTimeout(resolve, 5));
		const second = await createDoc('comments', { title: 'J2', body: 'dos', author: userId });
		const stray = await createDoc('comments', { title: 'Stray', body: 'no', author: otherId });
		commentIds = [String(first.id), String(second.id)];
		strayId = String(stray.id);
	});

	afterAll(async () => {
		for (const entry of created.reverse()) {
			await http(`/api/${entry.collection}/${entry.id}`, withSession({ method: 'DELETE' })).catch(() => undefined);
		}
		if (cookie) {
			await http('/api/users/logout', withSession({ method: 'POST' })).catch(() => undefined);
		}
	});

	const getById = (query = '') => http(`/api/users/${userId}${query}`, withSession());

	const joinFormContext = () => ({
		ownerCollection: 'users',
		ownerId: userId,
		ownerMode: 'edit',
		fieldPath: 'user_comments',
		fieldType: 'join',
		targetCollection: 'comments',
		data: { id: userId },
		siblingData: { id: userId },
	});

	it('resuelve el join con defaultSort de config y su shape de paginación', async () => {
		const base = await getById();
		expect(base.status).toBe(200);
		const join = base.body?.user_comments as
			| { docs: Array<{ id: string }>; hasNextPage: boolean; totalDocs?: unknown }
			| undefined;
		expect(Array.isArray(join?.docs)).toBe(true);
		expect(typeof join?.hasNextPage).toBe('boolean');
		expect(join?.totalDocs).toBeUndefined();
		expect(join?.docs.map((doc) => doc.id)).toEqual([commentIds[1], commentIds[0]]);
		expect(join?.hasNextPage).toBe(false);
	});

	it('acepta las query options joins[...] de REST', async () => {
		const limited = await getById('?joins[user_comments][limit]=1');
		const limitedJoin = limited.body?.user_comments as { docs: unknown[]; hasNextPage: boolean } | undefined;
		expect(limitedJoin?.docs.length).toBe(1);
		expect(limitedJoin?.hasNextPage).toBe(true);

		const counted = await getById('?joins[user_comments][count]=true');
		expect((counted.body?.user_comments as { totalDocs?: number } | undefined)?.totalDocs).toBe(2);

		const where = await getById('?joins[user_comments][where][title][equals]=J1');
		const whereDocs = (where.body?.user_comments as { docs: Array<{ id: string }> } | undefined)?.docs ?? [];
		expect(whereDocs.length).toBe(1);
		expect(whereDocs[0]?.id).toBe(commentIds[0]);

		const sorted = await getById('?joins[user_comments][sort]=title');
		const sortDocs = (sorted.body?.user_comments as { docs: Array<{ id: string }> } | undefined)?.docs ?? [];
		expect(sortDocs.map((doc) => doc.id)).toEqual([commentIds[0], commentIds[1]]);

		const zero = await getById('?joins[user_comments][limit]=0');
		expect(((zero.body?.user_comments as { docs: unknown[] } | undefined)?.docs ?? []).length).toBe(2);

		const off = await getById('?joins=false');
		expect(off.body?.user_comments).toBeUndefined();
	});

	it('rechaza query options de join inválidas con 400', async () => {
		expect((await getById('?joins[user_comments][limit]=abc')).status).toBe(400);
		expect((await getById('?joins[user_comments][bogus]=1')).status).toBe(400);
		expect((await getById(`?joins[user_comments][where]=${encodeURIComponent('[1,2]')}`)).status).toBe(400);
	});

	it('resuelve joins también en find (list)', async () => {
		const listed = await http(
			`/api/users?where[id][equals]=${encodeURIComponent(userId)}&joins[user_comments][limit]=1`,
			withSession(),
		);
		expect(listed.status).toBe(200);
		const docs = (listed.body?.docs ?? []) as Array<{ user_comments?: { docs: unknown[]; hasNextPage: boolean } }>;
		expect(docs[0]?.user_comments?.docs.length).toBe(1);
		expect(docs[0]?.user_comments?.hasNextPage).toBe(true);
	});

	it('el PATCH del padre no devuelve el join virtual y el GET lo rehidrata', async () => {
		const patched = await http(
			`/api/users/${userId}`,
			withSession({ method: 'PATCH', body: JSON.stringify({ name: 'Join Target Updated' }) }),
		);
		expect(patched.status).toBe(200);
		expect((patched.body?.doc as Record<string, unknown> | undefined)?.user_comments).toBeUndefined();

		const reloaded = await getById();
		const docs = (reloaded.body?.user_comments as { docs: Array<{ id: string }> } | undefined)?.docs ?? [];
		expect(docs.length).toBe(2);
		expect(docs.some((doc) => doc.id === commentIds[0])).toBe(true);
		expect(docs.some((doc) => doc.id === commentIds[1])).toBe(true);
	});

	it('expone permisos y formularios del join en el Admin', async () => {
		const permissions = await http(
			'/api/admin/related-form',
			withSession({
				method: 'POST',
				body: JSON.stringify({ ...joinFormContext(), intent: 'joinPermissions', targetIds: commentIds }),
			}),
		);
		expect(permissions.status).toBe(200);
		expect(permissions.body?.canCreate).toBe(true);
		expect(
			commentIds.every((id) => (permissions.body?.editableIds as string[] | undefined)?.includes(id)),
		).toBe(true);

		const createForm = await http(
			'/api/admin/related-form',
			withSession({ method: 'POST', body: JSON.stringify({ ...joinFormContext(), action: 'create' }) }),
		);
		expect(createForm.status).toBe(200);
		expect(createForm.body?.mode).toBe('create');
		expect((createForm.body?.initial as { author?: { id?: string } } | undefined)?.author?.id).toBe(userId);

		const editForm = await http(
			'/api/admin/related-form',
			withSession({ method: 'POST', body: JSON.stringify({ ...joinFormContext(), action: 'edit', targetId: commentIds[0] }) }),
		);
		expect(editForm.status).toBe(200);
		expect(editForm.body?.mode).toBe('edit');
		expect((editForm.body?.initial as { id?: string } | undefined)?.id).toBe(commentIds[0]);

		const unrelatedEdit = await http(
			'/api/admin/related-form',
			withSession({ method: 'POST', body: JSON.stringify({ ...joinFormContext(), action: 'edit', targetId: strayId }) }),
		);
		expect(unrelatedEdit.status).toBe(404);
	});

	it('abre un relationship permitido y rechaza un target fuera de relationTo', async () => {
		const relationshipEdit = await http(
			'/api/admin/related-form',
			withSession({
				method: 'POST',
				body: JSON.stringify({
					ownerCollection: 'comments',
					ownerId: commentIds[0],
					ownerMode: 'edit',
					fieldPath: 'author',
					fieldType: 'relationship',
					targetCollection: 'users',
					action: 'edit',
					targetId: userId,
					data: { author: userId },
					siblingData: { author: userId },
				}),
			}),
		);
		expect(relationshipEdit.status).toBe(200);
		expect(relationshipEdit.body?.mode).toBe('edit');
		expect((relationshipEdit.body?.initial as { id?: string } | undefined)?.id).toBe(userId);

		const invalidTarget = await http(
			'/api/admin/related-form',
			withSession({
				method: 'POST',
				body: JSON.stringify({
					ownerCollection: 'comments',
					ownerId: commentIds[0],
					ownerMode: 'edit',
					fieldPath: 'author',
					fieldType: 'relationship',
					targetCollection: 'products',
					action: 'create',
					data: {},
					siblingData: {},
				}),
			}),
		);
		expect(invalidTarget.status).toBe(400);
	});

	it('precrea el draft del target y lo reabre en modo edit (parity Create New)', async () => {
		const createForm = await http(
			'/api/admin/related-form',
			withSession({
				method: 'POST',
				body: JSON.stringify({
					ownerCollection: 'variants',
					ownerMode: 'create',
					fieldPath: 'product',
					fieldType: 'relationship',
					targetCollection: 'products',
					action: 'create',
					data: {},
					siblingData: {},
				}),
			}),
		);
		expect(createForm.status).toBe(200);
		expect(createForm.body?.mode).toBe('edit');
		expect(createForm.body?.draftsEnabled).toBe(true);
		const bootstrappedId = String((createForm.body?.initial as { id?: string } | undefined)?.id ?? '');
		expect(bootstrappedId.length).toBeGreaterThan(0);
		expect((createForm.body?.initial as { _status?: string } | undefined)?._status).toBe('draft');
		created.push({ collection: 'products', id: bootstrappedId });

		const draftProduct = await createDoc('products', {
			title: 'Drawer Draft',
			slug: `drawer-draft-${big(Date.now())}`,
			_status: 'draft',
		});
		expect(draftProduct._status).toBe('draft');

		const reopened = await http(
			'/api/admin/related-form',
			withSession({
				method: 'POST',
				body: JSON.stringify({
					ownerCollection: 'variants',
					ownerMode: 'create',
					fieldPath: 'product',
					fieldType: 'relationship',
					targetCollection: 'products',
					action: 'edit',
					targetId: String(draftProduct.id),
					data: {},
					siblingData: {},
				}),
			}),
		);
		expect(reopened.status).toBe(200);
		expect(reopened.body?.mode).toBe('edit');
		expect((reopened.body?.initial as { id?: string } | undefined)?.id).toBe(String(draftProduct.id));
		expect((reopened.body?.initial as { _status?: string } | undefined)?._status).toBe('draft');
	});

	it('renderiza la tabla del join en el SSR del Admin', async () => {
		const page = await fetch(`${BASE}/admin/c/users/${userId}`, withSession());
		expect(page.status).toBe(200);
		const html = await page.text();
		expect(html).toContain('User Comments');
		expect(html).toContain('J1');
		expect(html).toContain('J2');
		expect(html).toContain('Title');
		expect(/<th[^>]*>Type<\/th>/.test(html)).toBe(false);
	});

	it('aísla el join por documento: el otro user solo ve su comentario', async () => {
		const other = await http(`/api/users/${otherId}?joins[user_comments][count]=true`, withSession());
		const join = other.body?.user_comments as
			| { docs: Array<{ id: string; title?: string }>; totalDocs?: number }
			| undefined;
		expect(join?.docs.length).toBe(1);
		expect(join?.docs[0]?.title).toBe('Stray');
		expect(join?.totalDocs).toBe(1);
	});
});
