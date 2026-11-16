import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createFlexicms } from '@flexicms/core/local-api';
import type { FlexiCms } from '@flexicms/core/local-api';
import { postgresAdapter } from '@flexicms/db/postgres';

import { createLocalApiAppConfig, postData } from './fixtures/app-config';

/**
 * Paridad Local API ↔ REST, migrada de `scripts/tests/local-api-test.ts`
 * (`parityTests` + la parte REST del bloque de joins).
 *
 * Es una suite LIVE: require el dev server (`TEST_BASE`) y su base de datos
 * (`DATABASE_URL`), porque compara la Local API contra el servidor que corre
 * sobre ese mismo Postgres. Sin ninguna de las dos variables se reporta como
 * skipped, nunca como passed (spec Fase 4: suites live condicionales).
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

describe.skipIf(!LIVE)('local API ↔ REST parity (live)', () => {
	let flexicms: FlexiCms;
	let token: string;
	let userId: string;
	const created: Array<{ collection: string; id: string }> = [];
	const track = (collection: string, id: string): string => {
		created.push({ collection, id });
		return id;
	};
	const withAuth = (init: RequestInit = {}): RequestInit => ({
		...init,
		headers: { ...(init.headers ?? {}), Authorization: `JWT ${token}` },
	});

	beforeAll(async () => {
		const connectionString = process.env.DATABASE_URL ?? 'postgres://postgres:Postgres@127.0.0.1:5432/flexicms';
		flexicms = createFlexicms(
			createLocalApiAppConfig(postgresAdapter({ pool: { connectionString }, idType: 'uuid' })),
		);

		const email = `parity-${randomUUID()}@example.com`;
		const password = 'FlexiTest-2026!';
		const user = (await flexicms.create({
			collection: 'users',
			data: { name: 'Parity Test', email, username: `par-${randomUUID()}`, password },
			showHiddenFields: true,
		})) as { id: string; _verificationToken?: string };
		userId = track('users', user.id);
		if (user._verificationToken) {
			await flexicms.verifyEmail({ collection: 'users', token: user._verificationToken });
		}
		token = String((await flexicms.login({ collection: 'users', email, password })).token);
	});

	afterAll(async () => {
		for (const entry of created.reverse()) {
			await flexicms.delete({ collection: entry.collection, id: entry.id }).catch(() => undefined);
		}
		if (token) {
			await http('/api/users/logout', withAuth({ method: 'POST' })).catch(() => undefined);
		}
	});

	it('refleja en REST el documento creado por la Local API', async () => {
		const title = `Parity ${randomUUID()}`;
		const local = (await flexicms.create({
			collection: 'posts',
			data: postData({ title }),
		})) as { id: string };
		track('posts', local.id);

		const byHttp = await http(`/api/posts/${local.id}`);
		expect(byHttp.status).toBe(200);
		expect(byHttp.body?.id).toBe(local.id);
		expect(byHttp.body?.title).toBe(title);
	});

	it('crea por REST y refleja el update de la Local API', async () => {
		const createdRest = await http(
			'/api/posts',
			withAuth({ method: 'POST', body: JSON.stringify(postData({ title: `Parity REST ${randomUUID()}` })) }),
		);
		expect(createdRest.status).toBe(201);
		const restId = String((createdRest.body?.doc as { id?: string } | undefined)?.id);
		expect(typeof restId).toBe('string');
		track('posts', restId);

		const localUpdate = (await flexicms.update({ collection: 'posts', id: restId, data: { rating: 5 } })) as {
			rating: number;
		};
		expect(localUpdate.rating).toBe(5);

		const copied = await http(`/api/posts/${restId}`);
		expect(copied.body?.rating).toBe(5);
	});

	it('coincide en count entre REST y Local API', async () => {
		const restCount = await http('/api/posts/count');
		const localCount = await flexicms.count({ collection: 'posts' });
		expect(restCount.status).toBe(200);
		expect(restCount.body?.totalDocs).toBe(localCount.totalDocs);
	});

	it('proyecta select anidado por REST (group y array)', async () => {
		const createdRest = await http(
			'/api/posts',
			withAuth({
				method: 'POST',
				body: JSON.stringify(
					postData({
						title: `Nested REST ${randomUUID()}`,
						address: { street: 'Calle 3', city: 'Sevilla', zip: '41001' },
						gallery: [{ url: 'https://example.test/3.jpg', alt: 'a3', caption: 'c3' }],
					}),
				),
			}),
		);
		const nestedId = (createdRest.body?.doc as { id?: string } | undefined)?.id;
		expect(createdRest.status).toBe(201);
		expect(typeof nestedId).toBe('string');
		track('posts', String(nestedId));

		const group = await http(`/api/posts/${nestedId}?select[address][city]=true`);
		expect(group.status).toBe(200);
		expect(Object.keys((group.body?.address ?? {}) as Record<string, unknown>).join(',')).toBe('city');

		const array = await http(`/api/posts/${nestedId}?select[gallery][alt]=true`);
		expect(array.status).toBe(200);
		const rows = (array.body?.gallery ?? []) as Array<Record<string, unknown>>;
		expect(rows.every((row) => Object.keys(row).join(',') === 'alt')).toBe(true);

		const excluded = await http(`/api/posts/${nestedId}?select[address][city]=false`);
		expect(excluded.status).toBe(200);
		expect('city' in ((excluded.body?.address ?? {}) as Record<string, unknown>)).toBe(false);
		expect((excluded.body?.address as Record<string, unknown> | undefined)?.street).toBe('Calle 3');
	});

	it('refleja en REST el update de un global hecho por la Local API', async () => {
		const tagline = `parity-${randomUUID()}`;
		await flexicms.updateGlobal({ slug: 'site_settings', data: { tagline } });

		const restGlobal = await http('/api/globals/site_settings');
		expect(restGlobal.status).toBe(200);
		expect(restGlobal.body?.tagline).toBe(tagline);
	});

	it('resuelve joins por REST con sus query options', async () => {
		const articleIds: string[] = [];
		for (const title of ['R1', 'R2']) {
			const article = (await flexicms.create({
				collection: 'articles',
				data: { title, body: title, author: userId },
			})) as { id: string };
			articleIds.push(track('articles', article.id));
		}

		const joined = await http(`/api/users/${userId}`, withAuth());
		expect(joined.status).toBe(200);
		const join = joined.body?.user_articles as { docs: unknown[] } | undefined;
		expect(join?.docs.length).toBe(2);

		const limited = await http(
			`/api/users/${userId}?joins[user_articles][limit]=1&joins[user_articles][count]=true`,
			withAuth(),
		);
		const limitedJoin = limited.body?.user_articles as
			| { docs: unknown[]; hasNextPage: boolean; totalDocs: number }
			| undefined;
		expect(limitedJoin?.docs.length).toBe(1);
		expect(limitedJoin?.hasNextPage).toBe(true);
		expect(limitedJoin?.totalDocs).toBe(2);

		const off = await http(`/api/users/${userId}?joins=false`, withAuth());
		expect(off.body?.user_articles).toBeUndefined();
	});

	it('niega el doc de users a un guest', async () => {
		const guest = await http(`/api/users/${userId}`, {});
		expect([403, 404]).toContain(guest.status);
	});
});
