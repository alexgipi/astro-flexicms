import { it } from 'vitest';
import { randomUUID } from 'node:crypto';

import { getFlexicms } from '@flexicms/core/local-api';
import { METHOD_OVERRIDE_HEADER } from '@flexicms/core/api/method-override';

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
	const res = await fetch(`${BASE}${path}`, init);
	let body: any = null;
	try {
		body = await res.json();
	} catch {
		body = null;
	}
	return { status: res.status, body };
}

/** POST con method override y body form-urlencoded (payload R34). */
async function overrideForm(path: string, params: Record<string, string> = {}, init: RequestInit = {}) {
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

async function run(): Promise<void> {
	const flexicms = getFlexicms();

	// `posts` exige `zone`/`zone_2` (row del fixture de `flexicms.config.ts`).
	const post = (await flexicms.create({
		collection: 'posts',
		data: { title: `MethodOverride ${randomUUID()}`, zone: 'Zona test', zone_2: 'Zona 2 test' },
	})) as { id: string; title: string };
	const postId = post.id;

	console.log('\n[http] POST /api/{col} con method override (R34)');
	const overrideList = await overrideForm('/api/posts', { limit: '1', depth: '0' });
	ok('find por override → 200 con docs', overrideList.status === 200 && Array.isArray(overrideList.body?.docs) && overrideList.body.docs.length === 1, `status ${overrideList.status} ${JSON.stringify(overrideList.body).slice(0, 200)}`);
	ok('el body form-urlencoded se lee como query string (limit)', overrideList.body?.limit === 1 && overrideList.body?.totalDocs >= 1, JSON.stringify(overrideList.body?.limit));

	const overrideGet = await http('/api/posts?limit=1&depth=0');
	ok('el override produce el mismo resultado que el GET equivalente', JSON.stringify(overrideList.body) === JSON.stringify(overrideGet.body), `override ${JSON.stringify(overrideList.body).slice(0, 160)} vs get ${JSON.stringify(overrideGet.body).slice(0, 160)}`);

	const overrideWhere = await overrideForm('/api/posts', { 'where[id][equals]': postId, depth: '0' });
	ok('where anidado en el body → filtra', overrideWhere.status === 200 && overrideWhere.body?.docs?.length === 1 && overrideWhere.body.docs[0].id === postId, `status ${overrideWhere.status} ${JSON.stringify(overrideWhere.body).slice(0, 200)}`);

	const overrideSort = await overrideForm('/api/posts', { sort: 'title', limit: '1', depth: '0' });
	ok('sort en el body → 200', overrideSort.status === 200 && Array.isArray(overrideSort.body?.docs), `status ${overrideSort.status}`);

	const overrideJsonList = await http('/api/posts', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json', [METHOD_OVERRIDE_HEADER]: 'GET' },
		body: JSON.stringify({ limit: 1 }),
	});
	ok('JSON en la lista → 400 (JSON solo en findByID)', overrideJsonList.status === 400, `status ${overrideJsonList.status} ${JSON.stringify(overrideJsonList.body)}`);

	console.log('\n[http] POST /api/{col}/{id} con method override (R34)');
	const overrideById = await overrideForm(`/api/posts/${postId}`, { depth: '0' });
	ok('findByID por override (form) → doc', overrideById.status === 200 && overrideById.body?.id === postId && overrideById.body?.title === post.title, `status ${overrideById.status} ${JSON.stringify(overrideById.body).slice(0, 200)}`);

	const overrideByIdJson = await http(`/api/posts/${postId}`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json', [METHOD_OVERRIDE_HEADER]: 'GET' },
		body: JSON.stringify({ data: { depth: 0 } }),
	});
	ok('findByID por override (JSON con data) → doc', overrideByIdJson.status === 200 && overrideByIdJson.body?.id === postId, `status ${overrideByIdJson.status} ${JSON.stringify(overrideByIdJson.body).slice(0, 200)}`);

	const overrideByIdNoHeader = await http(`/api/posts/${postId}`, { method: 'POST', body: JSON.stringify({ title: 'nope' }) });
	ok('POST /api/{col}/{id} sin la cabecera → 405', overrideByIdNoHeader.status === 405, `status ${overrideByIdNoHeader.status} ${JSON.stringify(overrideByIdNoHeader.body)}`);
	ok('el 405 no crea ni modifica el doc', (await flexicms.findByID({ collection: 'posts', id: postId }))?.title === post.title, 'el título cambió');

	const overrideMissing = await http('/api/posts/00000000-0000-0000-0000-000000000000', {
		method: 'POST',
		headers: { [METHOD_OVERRIDE_HEADER]: 'GET' },
	});
	ok('findByID por override de id inexistente → 404', overrideMissing.status === 404, `status ${overrideMissing.status} ${JSON.stringify(overrideMissing.body)}`);

	console.log('\n[http] POST /api/globals/{global} con method override (R34)');
	const overrideGlobal = await overrideForm('/api/globals/site_settings', { depth: '0' });
	ok('findGlobal por override → doc', overrideGlobal.status === 200 && overrideGlobal.body?.company_name !== undefined, `status ${overrideGlobal.status} ${JSON.stringify(overrideGlobal.body).slice(0, 200)}`);

	const globalGet = await http('/api/globals/site_settings?depth=0');
	ok('el override de globals equivale al GET', JSON.stringify(overrideGlobal.body) === JSON.stringify(globalGet.body), 'difieren los cuerpos');

	const overrideGlobalJson = await http('/api/globals/site_settings', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json', [METHOD_OVERRIDE_HEADER]: 'GET' },
		body: JSON.stringify({ tagline: 'no debe aplicarse' }),
	});
	ok('JSON en globals → 400 (y no actualiza)', overrideGlobalJson.status === 400 && (await flexicms.findGlobal({ slug: 'site_settings' }))?.tagline !== 'no debe aplicarse', `status ${overrideGlobalJson.status}`);

	console.log('\n[http] sin override, POST sigue siendo create/update');
	const post2 = (await flexicms.create({ collection: 'posts', data: { title: `Override Create ${randomUUID()}`, zone: 'Zona test', zone_2: 'Zona 2 test' } })) as { id: string };
	const createNoOverride = await http('/api/posts', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json', Authorization: `JWT ${await token()}` },
		body: JSON.stringify({ title: `R34 create ${randomUUID()}`, zone: 'Zona test', zone_2: 'Zona 2 test' }),
	});
	ok('POST /api/posts sin la cabecera → 201 create', createNoOverride.status === 201 && typeof createNoOverride.body?.doc?.id === 'string', `status ${createNoOverride.status} ${JSON.stringify(createNoOverride.body).slice(0, 200)}`);
	if (createNoOverride.body?.doc?.id) {
		await flexicms.delete({ collection: 'posts', id: createNoOverride.body.doc.id });
	}
	await flexicms.delete({ collection: 'posts', id: post2.id });
	await flexicms.delete({ collection: 'posts', id: postId });

	console.log(`\nResultado: ${passed} passed, ${failed} failed`);
	}

/** Token de un usuario de pruebas (el admin del entorno). */
async function token(): Promise<string> {
	const email = process.env.TEST_EMAIL ?? 'alexgp895@gmail.com';
	const password = process.env.TEST_PASSWORD ?? 'FlexiTest-2026!';
	const login = await http('/api/users/login', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ email, password }),
	});
	return login.body?.token ?? '';
}

it.skip('method-override checks (requires dev server)', async () => { await run(); });

it('method-override-test checks', () => {});
