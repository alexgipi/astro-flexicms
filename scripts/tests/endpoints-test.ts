import { randomUUID } from 'node:crypto';

import { getFlexicms } from '@flexicms/core/local-api';
import { matchCustomPath, headersWithCors } from '@flexicms/core/api/custom-endpoints';
import type { FlexiCmsRequest } from '@flexicms/core/flexi';

import config from '../../flexicms.config';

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

async function run(): Promise<void> {
	const flexicms = getFlexicms();

	console.log('\n[unit] matchCustomPath (rest-api R31)');
	ok('path estático matchea', matchCustomPath([{ path: '/export', method: 'get', handler: () => new Response() }], 'get', ['export'])?.routeParams !== null);
	ok('segmento dinámico :id captura', matchCustomPath([{ path: '/:id/tracking', method: 'get', handler: () => new Response() }], 'get', ['abc', 'tracking'])?.routeParams?.id === 'abc');
	ok('método distinto → null', matchCustomPath([{ path: '/export', method: 'post', handler: () => new Response() }], 'get', ['export']) === null);
	ok('longitud distinta → null', matchCustomPath([{ path: '/export', method: 'get', handler: () => new Response() }], 'get', ['export', 'extra']) === null);

	console.log('\n[unit] headersWithCors (rest-api R33)');
	const corsReq = {
		headers: new Headers({ origin: 'http://allowed.test' }),
		config: { ...config, cors: ['http://allowed.test'] },
	} as unknown as FlexiCmsRequest;
	const corsHeaders = headersWithCors({ headers: new Headers(), req: corsReq });
	ok('con cors permitido añade Access-Control-Allow-Origin', corsHeaders.get('access-control-allow-origin') === 'http://allowed.test', String(corsHeaders.get('access-control-allow-origin')));
	const noCorsReq = { headers: new Headers(), config } as unknown as FlexiCmsRequest;
	ok('sin cors → no añade header', headersWithCors({ headers: new Headers(), req: noCorsReq }).get('access-control-allow-origin') === null);

	console.log('\n[setup] user auth + post');
	const email = `endpoints-${randomUUID()}@example.com`;
	const password = 'FlexiTest-2026!';
	const created = (await flexicms.create({
		collection: 'users',
		data: { name: 'Endpoints Test', email, username: `epts-${randomUUID()}`, password },
		disableVerificationEmail: true,
		showHiddenFields: true,
	}));
	const userId = created.id as string;
	const verificationToken = (created as { _verificationToken?: string })._verificationToken as string;
	const verified = await flexicms.verifyEmail({ collection: 'users', token: verificationToken });
	ok('verifyEmail → true', verified === true);
	const login = await flexicms.login({ collection: 'users', email, password });
	const loginToken = login.token as string;
	const withAuth = (init: RequestInit = {}): RequestInit => ({
		...init,
		headers: { ...(init.headers ?? {}), Authorization: `JWT ${loginToken}` },
	});

	// `posts` exige `zone`/`zone_2` (row del fixture de `flexicms.config.ts`).
	const post = (await flexicms.create({ collection: 'posts', data: { title: `Endpoints ${randomUUID()}`, zone: 'Zona test', zone_2: 'Zona 2 test' } })) as { id: string };
	ok('post creado', typeof post.id === 'string');

	const relationshipGlobal = config.globals?.find((global) => global.slug === 'site_settings');
	const relationshipField = relationshipGlobal?.fields.find((field) => field.type === 'relationship');
	const relationTo = relationshipField
		? Array.isArray(relationshipField.relationTo) ? relationshipField.relationTo[0] : relationshipField.relationTo
		: undefined;
	const relatedId = relationTo === 'users' ? userId : relationTo === 'posts' ? post.id : undefined;
	const globalRelationshipOptions = await http('/api/admin/relationship-field/options', withAuth({
		method: 'POST',
		body: JSON.stringify({
			ownerGlobal: relationshipGlobal?.slug,
			fieldPath: relationshipField?.name,
			data: {},
			siblingData: {},
			operation: 'update',
			relationTo,
			selected: relatedId && relationTo ? [{ relationTo, id: relatedId }] : [],
		}),
	}));
	ok(
		'picker relationship de global → devuelve destinos y opciones',
		globalRelationshipOptions.status === 200 &&
			relationTo !== undefined &&
			globalRelationshipOptions.body?.targets?.some((target: { slug: string }) => target.slug === relationTo) &&
			Array.isArray(globalRelationshipOptions.body?.docs),
		JSON.stringify(globalRelationshipOptions.body),
	);
	if (relatedId) {
		ok(
			'picker relationship de global → hidrata selección existente',
			globalRelationshipOptions.body?.selectedDocs?.some(
				(item: { relationTo: string; doc: { id: string } }) => item.relationTo === relationTo && item.doc.id === relatedId,
			),
			JSON.stringify(globalRelationshipOptions.body?.selectedDocs),
		);
	}
	const collectionRelationshipOptions = await http('/api/admin/relationship-field/options', withAuth({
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
	}));
	ok(
		'picker relationship de collection → conserva opciones y selección',
		collectionRelationshipOptions.status === 200 &&
			collectionRelationshipOptions.body?.targets?.some((target: { slug: string }) => target.slug === 'users') &&
			collectionRelationshipOptions.body?.selectedDocs?.some(
				(item: { relationTo: string; doc: { id: string } }) => item.relationTo === 'users' && item.doc.id === userId,
			),
		JSON.stringify(collectionRelationshipOptions.body),
	);
	const existingGlobal = await flexicms.findGlobal({ slug: 'site_settings' });
	const existingTagline = existingGlobal?.tagline;
	const globalUpdate = await http('/api/globals/site_settings', withAuth({
		method: 'POST',
		body: JSON.stringify({ tagline: existingTagline }),
	}));
	ok(
		'global POST → actualiza y devuelve el global (método del formulario Admin)',
		globalUpdate.status === 200 && globalUpdate.body?.tagline === existingTagline,
		JSON.stringify(globalUpdate.body),
	);

	console.log('\n[unit] custom endpoints REST (rest-api R30–R32)');
	const hello = await http('/api/hello/world');
	ok('config GET /api/hello/:name → routeParams + flexicms', hello.status === 200 && hello.body?.message === 'hi world' && hello.body?.flexicms === 'function', JSON.stringify(hello.body));

	const helloBody = await http('/api/hello', { method: 'POST', body: JSON.stringify({ duration: 5, locale: 'en' }) });
	ok('config POST /api/hello → data y locale (addDataAndFileToRequest/addLocalesToRequestFromData)', helloBody.status === 200 && helloBody.body?.data?.duration === 5 && helloBody.body?.locale === 'en', JSON.stringify(helloBody.body));

	const tracking = await http(`/api/posts/${post.id}/tracking`);
	ok('colección GET /api/posts/:id/tracking → findByID vía req.flexicms', tracking.status === 200 && tracking.body?.id === post.id && tracking.body?.exists === true, JSON.stringify(tracking.body));

	const trackingMissing = await http('/api/posts/00000000-0000-0000-0000-000000000000/tracking');
	ok('tracking de id inexistente → exists false', trackingMissing.status === 200 && trackingMissing.body?.exists === false, JSON.stringify(trackingMissing.body));

	const trackingBody = await http(`/api/posts/${post.id}/tracking`, { method: 'POST', body: JSON.stringify({ event: 'view' }) });
	ok('colección POST /api/posts/:id/tracking → body vía req.json', trackingBody.status === 200 && trackingBody.body?.data?.event === 'view', JSON.stringify(trackingBody.body));

	const meeAuth = await http('/api/posts/whoami', withAuth());
	ok('colección GET /api/posts/whoami authed → req.user (middleware)', meeAuth.status === 200 && meeAuth.body?.user?.id === userId, JSON.stringify(meeAuth.body));

	const meeGuest = await http('/api/posts/whoami');
	ok('colección GET /api/posts/whoami guest → req.user null', meeGuest.status === 200 && meeGuest.body?.user === null, JSON.stringify(meeGuest.body));

	const gExport = await http('/api/globals/site_settings/export');
	ok('global GET /api/globals/site_settings/export → req.flexicms.config', gExport.status === 200 && gExport.body?.global === config.name, JSON.stringify(gExport.body));

	console.log('\n[unit] rutas built-in intactas');
	const builtIn = await http(`/api/posts/${post.id}`);
	ok('GET /api/posts/{id} sigue siendo findByID', builtIn.status === 200 && builtIn.body?.id === post.id, `status ${builtIn.status}`);
	const unknownCol = await http('/api/nonexistent-col');
	ok('colección desconocida sigue en 404', unknownCol.status === 404, `status ${unknownCol.status}`);

	await flexicms.delete({ collection: 'posts', id: post.id });
	await flexicms.delete({ collection: 'users', id: userId });

	console.log(`\nResultado: ${passed} passed, ${failed} failed`);
	if (failed > 0) process.exit(1);
}

run().catch((error) => {
	console.error(error);
	process.exit(1);
});
