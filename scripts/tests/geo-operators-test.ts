import { randomUUID } from 'node:crypto';

import { createFlexicms } from '@flexicms/core/local-api';
import type { Where } from '@flexicms/db';

import config from '../../flexicms.config';

/**
 * Test de queries geo (specs/queries/geo-operators): `near`, `within` e
 * `intersects` sobre campos `point`, en REST y en Local API.
 *
 * Requiere el dev server:  npx astro dev --background
 *  RUN: pnpm tsx scripts/geo-operators-test.ts
 */
const BASE = process.env.TEST_BASE ?? 'http://localhost:4321';

let passed = 0;
let failed = 0;

function ok(name: string, condition: boolean, detail = ''): void {
	if (condition) {
		passed += 1;
		console.log(`  PASS ${name}`);
	} else {
		failed += 1;
		console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
	}
}

async function http(path: string, init: RequestInit = {}): Promise<{ status: number; body: any }> {
	const res = await fetch(`${BASE}${path}`, {
		...init,
		headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) },
	});
	let body: any = null;
	try {
		body = await res.json();
	} catch {
		body = null;
	}
	return { status: res.status, body };
}

const geo = (where: unknown): Where => where as unknown as Where;

const anyDoc = (value: unknown): any => value;

async function main(): Promise<void> {
	const flexicms = createFlexicms(config);
	const slug = `geo-${randomUUID().replace(/-/g, '').slice(0, 10)}`;

	// Cleanup previos (ejecuciones fallidas): posts de geo-tests anteriores.
	const stale = await flexicms.find({
		collection: 'posts',
		overrideAccess: true,
		limit: 0,
		where: ({ slug: { like: 'geo-' } }) as any,
	} as any);
	for (const d of (stale as any).docs ?? []) {
		await flexicms.delete({ collection: 'posts', id: String((d as any).id), overrideAccess: true } as any).catch(() => {});
	}

	const pts: [number, number][] = [
		[0, 50],
		[0.1, 50.1],
		[1, 51],
		[-3.7, 40.4],
	];
	const ids: string[] = [];
	for (const [i, location] of pts.entries()) {
		const doc = await flexicms.create({
			collection: 'posts',
			overrideAccess: true,
			data: {
				title: `geo-${slug}-${i}`,
				slug: `${slug}-${i}`,
				zone: 'z',
				zone_2: 'z2',
				status: 'draft',
				address: { city: 'geo-test' },
				location,
				// `posts` exige un mínimo de filas en `gallery`/`layout`; el test solo
				// verifica operadores geo, así que rellena lo mínimo válido.
				gallery: [{ url: `https://example.com/geo-${i}.jpg` }],
				layout: [{ blockType: 'quote', text: 'geo' }],
			},
		} as any);
		ids.push(String(doc.id));
	}
	ok('setup: crea 4 posts con location', ids.every(Boolean), ids.join(','));

	// --- near: radio + orden por distancia ---
	const nearRes = await flexicms.find({
		collection: 'posts',
		overrideAccess: true,
		where: geo({ location: { near: { point: [0, 50], maxDistance: 0.5 } } }),
	} as any) as any;
	const nearIds = (nearRes.docs ?? []).map((d: any) => String(d.id));
	ok('near maxDistance 0.5° → P0 y P1', nearRes.totalDocs === 2 && ids.slice(0, 2).every((id) => nearIds.includes(id)) && !nearIds.includes(ids[2]) && !nearIds.includes(ids[3]), JSON.stringify({ total: nearRes.totalDocs, nearIds }));

	const nearOrder = await flexicms.find({
		collection: 'posts',
		overrideAccess: true,
		sort: [{ field: 'title', direction: 'desc' }],
		where: geo({ location: { near: { point: [0, 50], maxDistance: 0.5 } } }),
	} as any);
	const nearOrderIds = (nearOrder.docs ?? []).map((d: any) => String(d.id));
	ok('near sobrescribe el sort explícito (R4) → [P0, P1]', JSON.stringify(nearOrderIds) === JSON.stringify([ids[0], ids[1]]), JSON.stringify(nearOrderIds));

	const empty = await flexicms.find({
		collection: 'posts',
		overrideAccess: true,
		where: geo({ location: { near: { point: [0, 60], maxDistance: 0.01 } } }),
	} as any) as any;
	const emptyIds = (empty.docs ?? []).map((d: any) => String(d.id));
	ok('near radio mínimo → 0 docs', empty.totalDocs === 0, JSON.stringify(emptyIds));

	// --- near en REST ---
	const restNear = await http(`/api/posts?where[location][near][point][0]=0&where[location][near][point][1]=50&where[location][near][maxDistance]=0.5`, {
		headers: { Cookie: '' },
	});
	const restNearIds = (restNear.body?.docs ?? []).map((d: any) => String(d.id));
	ok('REST near → 2 docs ordenados', restNear.status === 200 && JSON.stringify(restNearIds) === JSON.stringify([ids[0], ids[1]]), `${restNear.status} ${JSON.stringify(restNear.body)}`);

	// --- within: polygon alrededor de P0 ---
	const within = await flexicms.find({
		collection: 'posts',
		overrideAccess: true,
		where: geo({
			location: {
				within: {
					type: 'Polygon',
					coordinates: [[[-0.05, 49.95], [0.05, 49.95], [0.05, 50.05], [-0.05, 50.05], [-0.05, 49.95]]],
				},
			},
		}),
	} as any) as any;
	const withinIds = (within.docs ?? []).map((d: any) => String(d.id));
	ok('within Polygon → solo P0', within.totalDocs === 1 && withinIds[0] === ids[0], JSON.stringify(withinIds));

	// --- within centrado en P0+P1 ---
	const within2 = await flexicms.find({
		collection: 'posts',
		overrideAccess: true,
		where: geo({
			location: {
				within: {
					type: 'Polygon',
					coordinates: [[[-0.3, 49.7], [0.3, 49.7], [0.3, 50.5], [-0.3, 50.5], [-0.3, 49.7]]],
				},
			},
		}),
	} as any) as any;
	const within2Ids = (within2.docs ?? []).map((d: any) => String(d.id));
	ok('within Polygon amplio → P0 y P1', within2.totalDocs === 2 && [ids[0], ids[1]].every((id) => within2Ids.includes(id)), JSON.stringify(within2Ids));

	// --- intersects: LineString que pasa por P1 ---
	const intersects = await flexicms.find({
		collection: 'posts',
		overrideAccess: true,
		where: geo({
			location: {
				intersects: {
					type: 'LineString',
					coordinates: [[-0.3, 50.1], [0.3, 50.1]],
				},
			},
		}),
	} as any) as any;
	const isectIds = (intersects.docs ?? []).map((d: any) => String(d.id));
	ok('intersects LineString → P1 (sobre la línea)', intersects.totalDocs === 1 && isectIds[0] === ids[1], JSON.stringify(isectIds));

	// --- count == find (mismo where geo reescrito) ---
	const countNear = await flexicms.count({
		collection: 'posts',
		overrideAccess: true,
		where: geo({ location: { near: { point: [0, 50], maxDistance: 0.5 } } }),
	} as any);
	ok('count con near == find.near', countNear.totalDocs === nearRes.totalDocs, JSON.stringify(countNear));

	// --- paginación con near ---
	const paged = await flexicms.find({
		collection: 'posts',
		overrideAccess: true,
		limit: 1,
		where: geo({ location: { near: { point: [0, 50], maxDistance: 0.5 } } }),
	} as any) as any;
	ok('near con limit=1 → 1 doc + hasNextPage', paged.docs.length === 1 && paged.hasNextPage === true, JSON.stringify({ len: paged.docs.length, next: paged.hasNextPage }));

	// --- invariantes ---
	const uniq = new Set(nearIds);
	ok('near sin ids duplicados', uniq.size === nearIds.length, JSON.stringify(nearIds));

	// --- validación: operandos inválidos → 400 REST / GeoResolutionError Local ---
	const badLng = await http(`/api/posts?where[location][near][point][0]=200&where[location][near][point][1]=50`, { headers: { Cookie: '' } });
	ok('near lng=200 → 400', badLng.status === 400, `${badLng.status} ${JSON.stringify(badLng.body)}`);

	const ringOpen = await http(
		`/api/posts?where[location][within][type]=Polygon&where[location][within][coordinates][0][0][0]=0&where[location][within][coordinates][0][0][1]=0&where[location][within][coordinates][0][1][0]=1&where[location][within][coordinates][0][1][1]=1&where[location][within][coordinates][0][2][0]=2&where[location][within][coordinates][0][2][1]=0`,
		{ headers: { Cookie: '' } },
	);
	ok('polygon con anillo abierto → 400', ringOpen.status === 400, `${ringOpen.status} ${JSON.stringify(ringOpen.body)}`);

	// --- cleanup ---
	for (const id of ids) await flexicms.delete({ collection: 'posts', id, overrideAccess: true } as any).catch(() => {});

	console.log(`\nResultado: ${passed} passed, ${failed} failed`);
	process.exit(failed === 0 ? 0 : 1);
}

void main().catch((error) => {
	console.error(error);
	process.exit(1);
});