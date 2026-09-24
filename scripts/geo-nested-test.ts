import { randomUUID } from 'node:crypto';

import { createFlexicms } from '../src/lib/local-api';
import type { Where } from '../src/lib/db';

import config from '../flexicms.config';

/**
 * Test de queries geo anidadas (specs/queries/geo-nested): `near`, `within` e
 * `intersects` sobre campos `point` dentro de group/array/blocks, en REST y Local API.
 *
 * Requiere el dev server:  npx astro dev --background
 *  RUN: pnpm tsx scripts/geo-nested-test.ts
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

const point = (lng: number, lat: number): [number, number] => [lng, lat];

async function main(): Promise<void> {
	const flexicms = createFlexicms(config as never);
	const slug = `geo-nested-${randomUUID().replace(/-/g, '').slice(0, 10)}`;

	const stale = await flexicms.find({
		collection: 'places',
		overrideAccess: true,
		limit: 0,
		where: ({ title: { like: 'geo-nested-' } }) as any,
	} as any);
	for (const d of (stale as any).docs ?? []) {
		await flexicms.delete({ collection: 'places', id: String((d as any).id), overrideAccess: true } as any).catch(() => {});
	}

	// P0..P3: mismos puntos que geo-operators, pero metidos en contenedores:
	//   address.location (group), services[].location (array), layout[].location (blocks).
	const pts: [number, number][] = [point(0, 50), point(0.1, 50.1), point(1, 51), point(-3.7, 40.4)];
	const ids: string[] = [];
	for (const [i, location] of pts.entries()) {
		const doc = await flexicms.create({
			collection: 'places',
			overrideAccess: true,
			data: {
				title: `${slug}-${i}`,
				address: {
					street: 'geo-test',
					location,
					branches: [
						{ branch: 'main', location },
						{ branch: 'alt', location: point(location[0] + 0.4, location[1] + 0.4) },
					],
				},
				services: [
					{ name: 'svc-0', location },
					{ name: 'svc-1', location: point(location[0] + 0.2, location[1] + 0.2) },
				],
				layout: [
					{ blockType: 'spot', label: 'spot', location },
					{ blockType: 'note', text: 'nota' },
				],
			},
		} as any);
		ids.push(String(doc.id));
	}
	ok('setup: crea 4 places', ids.every(Boolean), ids.join(','));

	// --- group: address.location ---
	const groupNear = await flexicms.find({
		collection: 'places',
		overrideAccess: true,
		where: geo({ 'address.location': { near: { point: [0, 50], maxDistance: 0.5 } } }),
	} as any) as any;
	const groupNearIds = (groupNear.docs ?? []).map((d: any) => String(d.id));
	ok('group near maxDistance 0.5° → P0 y P1', groupNear.totalDocs === 2 && ids.slice(0, 2).every((id) => groupNearIds.includes(id)), JSON.stringify({ total: groupNear.totalDocs, groupNearIds }));

	const groupWithin = await flexicms.find({
		collection: 'places',
		overrideAccess: true,
		where: geo({
			'address.location': {
				within: {
					type: 'Polygon',
					coordinates: [[[-0.05, 49.95], [0.05, 49.95], [0.05, 50.05], [-0.05, 50.05], [-0.05, 49.95]]],
				},
			},
		}),
	} as any) as any;
	const groupWithinIds = (groupWithin.docs ?? []).map((d: any) => String(d.id));
	ok('group within Polygon → solo P0', groupWithin.totalDocs === 1 && groupWithinIds[0] === ids[0], JSON.stringify(groupWithinIds));

	// --- array: services.location (varias ocurrencias por doc) ---
	const arrayNear = await flexicms.find({
		collection: 'places',
		overrideAccess: true,
		where: geo({ 'services.location': { near: { point: [0.2, 50.2], maxDistance: 0.5 } } }),
	} as any) as any;
	const arrayNearIds = (arrayNear.docs ?? []).map((d: any) => String(d.id));
	// El punto más cercano de P0 es services[1] (0.2, 50.2) → P0 primero; P1 via services[0] (0.1,50.1).
	ok('array near: coincide si cualquier fila cumple; orden por el punto más cercano', arrayNear.totalDocs === 2 && arrayNearIds[0] === ids[0] && arrayNearIds[1] === ids[1], JSON.stringify(arrayNearIds));

	// --- blocks: layout.location (cualquier bloque con location) ---
	const blocksWithin = await flexicms.find({
		collection: 'places',
		overrideAccess: true,
		where: geo({
			'layout.location': {
				within: {
					type: 'Polygon',
					coordinates: [[[-0.3, 49.7], [0.3, 49.7], [0.3, 50.5], [-0.3, 50.5], [-0.3, 49.7]]],
				},
			},
		}),
	} as any) as any;
	const blocksWithinIds = (blocksWithin.docs ?? []).map((d: any) => String(d.id));
	ok('blocks within Polygon → P0 y P1', blocksWithin.totalDocs === 2 && [ids[0], ids[1]].every((id) => blocksWithinIds.includes(id)), JSON.stringify(blocksWithinIds));

	// --- blocks: intersects (LineString cruzando los puntos de P0 y P1) ---
	const blocksIntersects = await flexicms.find({
		collection: 'places',
		overrideAccess: true,
		where: geo({
			'layout.location': {
				intersects: { type: 'LineString', coordinates: [[-0.05, 49.95], [0.15, 50.15]] },
			},
		}),
	} as any) as any;
	const blocksIntersectsIds = (blocksIntersects.docs ?? []).map((d: any) => String(d.id));
	ok('blocks intersects LineString → P0 (on-segment) y P1', blocksIntersects.totalDocs === 2 && [ids[0], ids[1]].every((id) => blocksIntersectsIds.includes(id)), JSON.stringify(blocksIntersectsIds));

	// --- anidación group > array: address.branches.location ---
	const deepNear = await flexicms.find({
		collection: 'places',
		overrideAccess: true,
		where: geo({ 'address.branches.location': { near: { point: [0.4, 50.4], maxDistance: 0.5 } } }),
	} as any) as any;
	const deepNearIds = (deepNear.docs ?? []).map((d: any) => String(d.id));
	// El point más cercano de P0 es branches[1] (0.4,50.4) → P0 primero; P1 via branches[0] (0.1,50.1).
	ok('group > array near: cualquiera coincide; orden por el más cercano', deepNear.totalDocs === 2 && deepNearIds[0] === ids[0] && deepNearIds[1] === ids[1], JSON.stringify(deepNearIds));

	// --- anidación group > array en un group (extension rara pero proxy de recursión) ---
	// En realidad validamos el caso documentado `group.array.subfield` no cubierto por el schema:
	// usamos el reset con `and` combinando paths anidados distintos.
	const andCombo = await flexicms.find({
		collection: 'places',
		overrideAccess: true,
		where: geo({
			and: [
				{ 'address.location': { near: { point: [0, 50], maxDistance: 0.5 } } },
				{ 'services.location': { within: { type: 'Point', coordinates: [0.1, 50.1] } } },
			],
		}),
	} as any) as any;
	const andIds = (andCombo.docs ?? []).map((d: any) => String(d.id));
	ok('and: address near + services within Point → solo P1', andCombo.totalDocs === 1 && andIds[0] === ids[1], JSON.stringify(andIds));

	// --- count == find ---
	const countArrayNear = await flexicms.count({
		collection: 'places',
		overrideAccess: true,
		where: geo({ 'services.location': { near: { point: [0.2, 50.2], maxDistance: 0.5 } } }),
	} as any);
	ok('count con near anidado == find.near', countArrayNear.totalDocs === arrayNear.totalDocs, JSON.stringify(countArrayNear));

	// --- REST: group near (qs Payload) ---
	const restGroupNear = await http(`/api/places?where[address.location][near][point][0]=0&where[address.location][near][point][1]=50&where[address.location][near][maxDistance]=0.5`, {
		headers: { Cookie: '' },
	});
	const restGroupNearIds = ((restGroupNear.body?.docs ?? []).map((d: any) => String(d.id)));
	ok('REST group near → 2 docs', restGroupNear.status === 200 && restGroupNearIds.length === 2, `${restGroupNear.status} ${JSON.stringify(restGroupNear.body)}`);

	// --- validación: path a campo no-point dentro de contenedor → 400 ---
	const badPath = await http(`/api/places?where[address.street][near][point][0]=0&where[address.street][near][point][1]=50`, {
		headers: { Cookie: '' },
	});
	ok('near sobre address.street (no point) → 400', badPath.status === 400, `${badPath.status} ${JSON.stringify(badPath.body)}`);

	// --- invariantes: sin duplicados ---
	const uniq = new Set(arrayNearIds);
	ok('array near sin ids duplicados', uniq.size === arrayNearIds.length, JSON.stringify(arrayNearIds));

	// --- cleanup ---
	for (const id of ids) await flexicms.delete({ collection: 'places', id, overrideAccess: true } as any).catch(() => {});

	console.log(`\nResultado: ${passed} passed, ${failed} failed`);
	process.exit(failed === 0 ? 0 : 1);
}

void main().catch((error) => {
	console.error(error);
	process.exit(1);
});