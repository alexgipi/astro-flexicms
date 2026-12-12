import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createFlexicms } from '@flexicms/core/local-api';
import type { FlexiCms } from '@flexicms/core/local-api';
import type { Where } from '@flexicms/db';

import { createGeoLiveConfig } from './fixtures/geo-live-config';

/**
 * Operadores geo (`near`/`within`/`intersects`) sobre campos `point`, migrado de
 * `scripts/tests/geo-operators-test.ts` (specs/queries/geo-operators).
 *
 * Dos suites LIVE independientes:
 * - REST: necesita el dev server (`TEST_BASE`) y el usuario del Admin sembrado.
 * - Local API: necesita PostgreSQL real (`DATABASE_URL`), porque los operadores se
 *   resuelven en la base de datos.
 * Sin su condición cada suite se reporta como skipped, nunca como passed.
 */
const REST_LIVE = Boolean(process.env.TEST_LIVE);
const DB_LIVE = Boolean(process.env.DATABASE_URL);
const BASE = (process.env.TEST_BASE ?? 'http://localhost:4321').replace(/\/$/, '');

const geo = (where: Record<string, unknown>): Where => where as unknown as Where;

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

const points: Array<[number, number]> = [
	[0, 50],
	[0.1, 50.1],
	[1, 51],
	[-3.7, 40.4],
];

const postsPayload = (slug: string, index: number, location: [number, number]): Record<string, unknown> => ({
	title: `geo-${slug}-${index}`,
	slug: `${slug}-${index}`,
	zone: 'z',
	zone_2: 'z2',
	status: 'draft',
	address: { city: 'geo-test' },
	location,
	gallery: [{ url: `https://example.com/geo-${index}.jpg` }],
	layout: [{ blockType: 'quote', text: 'geo' }],
});

describe.skipIf(!REST_LIVE)('geo operators en REST (live)', () => {
	let token = '';
	const createdIds: string[] = [];

	beforeAll(async () => {
		const login = await http('/api/users/login', {
			method: 'POST',
			body: JSON.stringify({
				email: process.env.TEST_EMAIL ?? 'alexgp895@gmail.com',
				password: process.env.TEST_PASSWORD ?? 'FlexiTest-2026!',
			}),
		});
		expect(login.status).toBe(200);
		token = String(login.body?.token ?? '');
	});

	afterAll(async () => {
		if (!token) return;
		for (const id of createdIds.reverse()) {
			await http(`/api/posts/${id}`, {
				method: 'DELETE',
				headers: { Authorization: `JWT ${token}` },
			}).catch(() => undefined);
		}
	});

	it('filtra por near en el radio y ordena por distancia', async () => {
		const slug = `geo-${randomUUID().replace(/-/g, '').slice(0, 10)}`;
		for (const [index, location] of points.entries()) {
			const created = await http('/api/posts', {
				method: 'POST',
				headers: { Authorization: `JWT ${token}`, 'Content-Type': 'application/json' },
				body: JSON.stringify(postsPayload(slug, index, location)),
			});
			expect(created.status).toBe(201);
			createdIds.push(String((created.body?.doc as { id?: string } | undefined)?.id));
		}

		const near = await http(
			'/api/posts?where[location][near][point][0]=0&where[location][near][point][1]=50&where[location][near][maxDistance]=0.5',
		);
		expect(near.status).toBe(200);
		const nearIds = ((near.body?.docs ?? []) as Array<{ id: string }>).map((doc) => doc.id);
		expect(nearIds).toEqual([createdIds[0], createdIds[1]]);

		const empty = await http(
			'/api/posts?where[location][near][point][0]=0&where[location][near][point][1]=60&where[location][near][maxDistance]=0.01',
		);
		expect(empty.status).toBe(200);
		expect((empty.body?.docs as unknown[]).length).toBe(0);
	});

	it('rechaza operandos geo inválidos con 400', async () => {
		const badLng = await http('/api/posts?where[location][near][point][0]=200&where[location][near][point][1]=50');
		expect(badLng.status).toBe(400);

		const openRing = await http(
			'/api/posts?where[location][within][type]=Polygon&where[location][within][coordinates][0][0][0]=0&where[location][within][coordinates][0][0][1]=0&where[location][within][coordinates][0][1][0]=1&where[location][within][coordinates][0][1][1]=1&where[location][within][coordinates][0][2][0]=2&where[location][within][coordinates][0][2][1]=0',
		);
		expect(openRing.status).toBe(400);
	});
});

describe.skipIf(!DB_LIVE)('geo operators en la Local API (live con DATABASE_URL)', () => {
	let flexicms: FlexiCms;
	const ids: string[] = [];
	let slug = '';

	const cleanup = async (): Promise<void> => {
		for (const id of ids.reverse()) {
			await flexicms.delete({ collection: 'posts', id, overrideAccess: true }).catch(() => undefined);
		}
	};

	beforeAll(async () => {
		flexicms = createFlexicms(createGeoLiveConfig(String(process.env.DATABASE_URL)));
		slug = `geo-${randomUUID().replace(/-/g, '').slice(0, 10)}`;

		for (const [index, location] of points.entries()) {
			const doc = await flexicms.create({
				collection: 'posts',
				overrideAccess: true,
				data: postsPayload(slug, index, location),
			});
			ids.push(String((doc as { id: string }).id));
		}
		expect(ids.every(Boolean)).toBe(true);
	}, 120000);

	afterAll(cleanup);

	const nearWhere = () => geo({ location: { near: { point: [0, 50], maxDistance: 0.5 } } });

	it('resuelve near con radio y sobrescribe el sort explícito', async () => {
		const near = (await flexicms.find({
			collection: 'posts',
			overrideAccess: true,
			where: nearWhere(),
		})) as unknown as { docs: Array<{ id: string }>; totalDocs: number };
		expect(near.totalDocs).toBe(2);
		expect(near.docs.map((doc) => doc.id)).toEqual([ids[0], ids[1]]);

		const sorted = (await flexicms.find({
			collection: 'posts',
			overrideAccess: true,
			sort: [{ field: 'title', direction: 'desc' }],
			where: nearWhere(),
		})) as unknown as { docs: Array<{ id: string }> };
		expect(sorted.docs.map((doc) => doc.id)).toEqual([ids[0], ids[1]]);

		const empty = (await flexicms.find({
			collection: 'posts',
			overrideAccess: true,
			where: geo({ location: { near: { point: [0, 60], maxDistance: 0.01 } } }),
		})) as unknown as { docs: unknown[]; totalDocs: number };
		expect(empty.totalDocs).toBe(0);
	});

	it('resuelve within con Polygon', async () => {
		const narrow = (await flexicms.find({
			collection: 'posts',
			overrideAccess: true,
			where: geo({
				location: {
					within: {
						type: 'Polygon',
						coordinates: [
							[
								[-0.05, 49.95],
								[0.05, 49.95],
								[0.05, 50.05],
								[-0.05, 50.05],
								[-0.05, 49.95],
							],
						],
					},
				},
			}),
		})) as unknown as { docs: Array<{ id: string }>; totalDocs: number };
		expect(narrow.totalDocs).toBe(1);
		expect(narrow.docs[0]?.id).toBe(ids[0]);

		const wide = (await flexicms.find({
			collection: 'posts',
			overrideAccess: true,
			where: geo({
				location: {
					within: {
						type: 'Polygon',
						coordinates: [
							[
								[-0.3, 49.7],
								[0.3, 49.7],
								[0.3, 50.5],
								[-0.3, 50.5],
								[-0.3, 49.7],
							],
						],
					},
				},
			}),
		})) as unknown as { docs: Array<{ id: string }>; totalDocs: number };
		expect(wide.totalDocs).toBe(2);
		// `within` no define orden: Postgres devuelve la filas en orden físico
		expect(wide.docs.map((doc) => doc.id).sort()).toEqual([ids[0], ids[1]].sort());
	});

	it('resuelve intersects con LineString', async () => {
		const intersecting = (await flexicms.find({
			collection: 'posts',
			overrideAccess: true,
			where: geo({
				location: {
					intersects: { type: 'LineString', coordinates: [[-0.3, 50.1], [0.3, 50.1]] },
				},
			}),
		})) as unknown as { docs: Array<{ id: string }>; totalDocs: number };
		expect(intersecting.totalDocs).toBe(1);
		expect(intersecting.docs[0]?.id).toBe(ids[1]);
	});

	it('mantiene la paridad entre count, find y paginación con near', async () => {
		const near = (await flexicms.find({
			collection: 'posts',
			overrideAccess: true,
			where: nearWhere(),
		})) as unknown as { docs: Array<{ id: string }>; totalDocs: number };

		const counted = await flexicms.count({ collection: 'posts', overrideAccess: true, where: nearWhere() });
		expect(counted.totalDocs).toBe(near.totalDocs);

		const paged = (await flexicms.find({
			collection: 'posts',
			overrideAccess: true,
			limit: 1,
			where: nearWhere(),
		})) as unknown as { docs: unknown[]; hasNextPage: boolean };
		expect(paged.docs.length).toBe(1);
		expect(paged.hasNextPage).toBe(true);

		const unique = new Set(near.docs.map((doc) => doc.id));
		expect(unique.size).toBe(near.docs.length);
	});
});
