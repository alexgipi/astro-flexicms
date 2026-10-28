import {
	buildAccessRequest,
	filterFieldsByAccess,
	mergeWhere,
	resolveAccess,
	stripFieldAccess,
} from '@flexicms/core/access/index';
import type { Collection, CollectionField, Global } from '@flexicms/core/flexi/types';
import { runFieldHooks } from '@flexicms/core/hooks/fields';
import { buildFormMeta, type FormFieldMeta } from '@flexicms/core/admin/form-meta';

const BASE = process.env.TEST_BASE ?? 'http://localhost:4321';
const EMAIL = process.env.TEST_EMAIL ?? 'alexgp895@gmail.com';
const PASSWORD = process.env.TEST_PASSWORD ?? 'FlexiTest-2026!';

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

const fakeConfig = { name: 'test', db: {}, collections: [] } as never;

async function unitTests(): Promise<void> {
	console.log('\n[unit] resolveAccess / defaults');
	const collection = {
		slug: 'thing',
		label: 'Thing',
		fields: [],
	} as unknown as Collection;
	const guest = buildAccessRequest(collection, null, fakeConfig);
	const user = buildAccessRequest(collection, { id: '1', role: 'admin' }, fakeConfig);

	ok('colección sin access + guest → deny', (await resolveAccess({ owner: collection, operation: 'read', req: guest })) === false);
	ok('colección sin access + user → allow', (await resolveAccess({ owner: collection, operation: 'read', req: user })) === true);

	console.log('\n[unit] constraint (Where) y mergeWhere');
	const constrained = {
		slug: 'thing',
		label: 'Thing',
		fields: [],
		access: { read: () => ({ published: { equals: true } }) },
	} as unknown as Collection;
	const resolution = await resolveAccess({ owner: constrained, operation: 'read', req: guest });
	ok('access.read devuelve Where', typeof resolution === 'object' && resolution !== null);

	const merged = mergeWhere({ rating: { greater_than: 1 } }, { published: { equals: true } });
	ok('mergeWhere produce and[]', Array.isArray((merged as { and?: unknown[] }).and) && (merged as { and: unknown[] }).and.length === 2);
	ok('mergeWhere con vacío devuelve el otro', JSON.stringify(mergeWhere(undefined, { a: { equals: 1 } })) === JSON.stringify({ a: { equals: 1 } }));

	console.log('\n[unit] field access read/create/update');
	const fields: CollectionField[] = [
		{ name: 'title', type: 'text' },
		{ name: 'secret', type: 'text', access: { read: () => false, create: () => false, update: () => false } },
		{ name: 'open', type: 'text', access: { read: () => true, create: () => true } },
	];
	const owner = { slug: 'thing', label: 'Thing', fields } as unknown as Collection;

	const docs = [{ id: '1', title: 't', secret: 's', open: 'o' }];
	const stripped = await stripFieldAccess({ owner, req: guest, docs });
	ok('stripFieldAccess omite access.read=false', !('secret' in stripped[0]));
	ok('stripFieldAccess conserva el resto', 'title' in stripped[0] && 'open' in stripped[0]);

	const filtered = await filterFieldsByAccess({
		owner,
		operation: 'create',
		req: guest,
		body: { title: 't', secret: 's', open: 'o' },
	});
	ok('filterFieldsByAccess descarta access.create=false', !('secret' in filtered) && 'title' in filtered);

	const filteredUpdate = await filterFieldsByAccess({
		owner,
		operation: 'update',
		req: guest,
		body: { title: 't', secret: 's', open: 'o' },
	});
	ok('filterFieldsByAccess update descarta access.update=false', !('secret' in filteredUpdate));

	console.log('\n[unit] field access recursivo (group/array/blocks)');
	const nestedFields: CollectionField[] = [
		{ name: 'title', type: 'text' },
		{
			name: 'secret',
			type: 'text',
			access: { read: () => false, create: () => false, update: () => false },
		},
		{
			name: 'address',
			type: 'group',
			fields: [
				{ name: 'city', type: 'text' },
				{ name: 'secret', type: 'text', access: { read: () => false, create: () => false, update: () => false } },
			],
		},
		{
			name: 'rows',
			type: 'array',
			fields: [
				{ name: 'label', type: 'text' },
				{ name: 'secret', type: 'text', access: { read: () => false, create: () => false, update: () => false } },
			],
		},
		{
			name: 'content',
			type: 'blocks',
			blocks: [
				{
					slug: 'quote',
					fields: [
						{ name: 'text', type: 'text' },
						{ name: 'secret', type: 'text', access: { read: () => false, create: () => false, update: () => false } },
					],
				},
				{ slug: 'plain', fields: [{ name: 'text', type: 'text' }] },
			],
		},
	];
	const nestedOwner = { slug: 'nested', label: 'Nested', fields: nestedFields } as unknown as Collection;

	const nestedDoc = {
		id: '1',
		title: 't',
		secret: 'top',
		address: { city: 'Madrid', secret: 'geo' },
		rows: [
			{ label: 'a', secret: 'r0' },
			{ label: 'b', secret: 'r1' },
		],
		content: [
			{ blockType: 'quote', text: 'q', secret: 'b0' },
			{ blockType: 'plain', text: 'p' },
		],
	};
	const [nestedStripped] = await stripFieldAccess({ owner: nestedOwner, req: guest, docs: [structuredClone(nestedDoc)] });

	ok('read: omite el secreto top-level', !('secret' in nestedStripped));
	ok('read: conserva el resto del top-level', nestedStripped.title === 't');
	ok(
		'read: omite el secreto dentro de un group',
		!('secret' in (nestedStripped.address as Record<string, unknown>)) &&
			(nestedStripped.address as Record<string, unknown>).city === 'Madrid',
	);
	ok(
		'read: omite el secreto en todas las filas de un array',
		(nestedStripped.rows as Record<string, unknown>[]).every(
			(row) => !('secret' in row) && typeof row.label === 'string',
		),
	);
	ok(
		'read: omite el secreto en el bloque que lo declara y respeta el otro',
		!('secret' in (nestedStripped.content as Record<string, unknown>[])[0]) &&
			!('secret' in (nestedStripped.content as Record<string, unknown>[])[1]),
	);
	ok(
		'read: no muta el documento original',
		'secret' in nestedDoc && 'secret' in (nestedDoc.address as Record<string, unknown>),
	);

	const nestedCreate = await filterFieldsByAccess({
		owner: nestedOwner,
		operation: 'create',
		req: guest,
		body: structuredClone(nestedDoc),
	});
	ok(
		'create: descarta el secreto anidado en group/array/blocks',
		!('secret' in (nestedCreate.address as Record<string, unknown>)) &&
			(nestedCreate.rows as Record<string, unknown>[]).every((row) => !('secret' in row)) &&
			!('secret' in (nestedCreate.content as Record<string, unknown>[])[0]),
	);
	ok('create: conserva los valores permitidos', (nestedCreate.address as Record<string, unknown>).city === 'Madrid');

	const nestedUpdate = await filterFieldsByAccess({
		owner: nestedOwner,
		operation: 'update',
		req: guest,
		body: structuredClone(nestedDoc),
	});
	ok('update: descarta el secreto anidado', !('secret' in (nestedUpdate.address as Record<string, unknown>)));

	console.log('\n[unit] un contenedor denegado corta su subárbol');
	const blockedOwner = {
		slug: 'blocked',
		label: 'Blocked',
		fields: [
			{
				name: 'address',
				type: 'group',
				access: { read: () => false },
				fields: [{ name: 'secret', type: 'text', access: { read: () => true } }],
			},
		],
	} as unknown as Collection;
	const [blocked] = await stripFieldAccess({
		owner: blockedOwner,
		req: guest,
		docs: [{ id: '1', address: { secret: 'x' } }],
	});
	ok('read: si el group está denegado, se omite entero', !('address' in blocked));

	console.log('\n[unit] el access anidado se evalúa por fila, no por path global');
	const perRowOwner = {
		slug: 'per-row',
		label: 'Per row',
		fields: [
			{
				name: 'rows',
				type: 'array',
				fields: [
					{
						name: 'secret',
						type: 'text',
						access: { read: ({ siblingData }: { siblingData?: Record<string, unknown> }) => siblingData?.role === 'admin' },
					},
				],
			},
		],
	} as unknown as Collection;
	const [perRow] = await stripFieldAccess({
		owner: perRowOwner,
		req: guest,
		docs: [
			{
				id: '1',
				rows: [
					{ role: 'admin', secret: 'visible' },
					{ role: 'guest', secret: 'oculto' },
				],
			},
		],
	});
	ok(
		'read: solo se omite el secreto de la fila denegada',
		(perRow.rows as Record<string, unknown>[])[0].secret === 'visible' &&
			!('secret' in (perRow.rows as Record<string, unknown>[])[1]),
		JSON.stringify(perRow.rows),
	);
	ok('read: el resto de la fila denegada se conserva', (perRow.rows as Record<string, unknown>[])[1].role === 'guest');

	console.log('\n[unit] siblingData es el contenedor directo (A6)');
	const seen: (unknown | undefined)[] = [];
	const siblingOwner = {
		slug: 'sib',
		label: 'Sib',
		fields: [
			{
				name: 'address',
				type: 'group',
				fields: [
					{
						name: 'city',
						type: 'text',
						access: {
							read: ({ siblingData }: { siblingData?: Record<string, unknown> }) => {
								seen.push(siblingData);
								return siblingData?.city === 'Visible';
							},
						},
					},
				],
			},
			{ name: 'row', type: 'row', fields: [{ name: 'flat', type: 'text', access: { read: () => false } }] },
			{
				type: 'tabs',
				tabs: [
					{ label: 'A', fields: [{ name: 'inAnonTab', type: 'text', access: { read: () => false } }] },
					{ label: 'B', name: 'advanced', fields: [{ name: 'deep', type: 'text', access: { read: () => false } }] },
				],
			},
		],
	} as unknown as Collection;
	const [sib] = await stripFieldAccess({
		owner: siblingOwner,
		req: guest,
		docs: [{ id: '1', address: { city: 'Visible' }, flat: 'x', inAnonTab: 'y', advanced: { deep: 'z' } }],
	});
	ok('group: siblingData es el valor del group', seen.length === 1 && (seen[0] as Record<string, unknown>)?.city === 'Visible');
	ok('group: access puede depender de siblingData', (sib.address as Record<string, unknown>)?.city === 'Visible');
	ok('row: sus hijos se evalúan como top-level', !('flat' in sib));
	ok('tabs sin name: sus hijos se evalúan como top-level', !('inAnonTab' in sib));
	ok('tabs con name: sus hijos cuelgan del sub-objeto', !('deep' in (sib.advanced as Record<string, unknown>)));

	console.log('\n[unit] afterRead de un campo anidado denegado no corre');
	const hookCalls: string[] = [];
	const hookOwner = {
		slug: 'hooks',
		label: 'Hooks',
		fields: [
			{ name: 'secret', type: 'text', hooks: { afterRead: [() => { hookCalls.push('top'); }] } },
			{
				name: 'address',
				type: 'group',
				fields: [{ name: 'secret', type: 'text', hooks: { afterRead: [() => { hookCalls.push('nested'); }] } }],
			},
		],
	} as unknown as Collection;
	await runFieldHooks('afterRead', {
		fields: hookOwner.fields,
		data: { secret: 'a', address: { secret: 'b' } },
		config: fakeConfig,
		context: {} as never,
		operation: 'read',
		excluded: new Set(['address.secret']),
	});
	ok('el afterRead del homónimo top-level sí corre', hookCalls.includes('top'));
	ok('el afterRead del anidado denegado no corre', !hookCalls.includes('nested'), hookCalls.join(','));

	console.log('\n[unit] meta del Admin: access anidado');
	const deny = { read: () => false };
	const metaCollection = {
		slug: 'meta',
		label: 'Meta',
		fields: [
			{ name: 'secret', type: 'text' },
			{
				name: 'address',
				type: 'group',
				fields: [
					{ name: 'city', type: 'text' },
					{ name: 'secret', type: 'text', access: deny },
				],
			},
			{
				name: 'rows',
				type: 'array',
				fields: [
					{ name: 'label', type: 'text' },
					{ name: 'secret', type: 'text', access: deny },
				],
			},
			{
				name: 'content',
				type: 'blocks',
				blocks: [
					{
						slug: 'quote',
						fields: [
							{ name: 'text', type: 'text' },
							{ name: 'secret', type: 'text', access: deny },
						],
					},
				],
			},
			{ name: 'row', type: 'row', fields: [{ name: 'flat', type: 'text', access: deny }] },
			{
				type: 'tabs',
				tabs: [
					{ label: 'A', fields: [{ name: 'inAnonTab', type: 'text', access: deny }] },
					{ label: 'B', name: 'advanced', fields: [{ name: 'deep', type: 'text', access: deny }] },
				],
			},
		],
	} as unknown as Collection;

	const meta = await buildFormMeta({ collection: metaCollection, user: null, config: fakeConfig, mode: 'edit' });
	const byName = (list: FormFieldMeta[] | undefined, name: string) => (list ?? []).find((f) => f.name === name);
	const root = (name: string) => byName(meta.fields, name);
	// `tabs` es un contenedor sin `name`: se localiza por tipo.
	const rootTabs = meta.fields.find((f) => f.type === 'tabs');

	ok('meta: el top-level permitido sigue permitido', root('secret')?.allowedRead === true);
	ok('meta: el hijo denegado de un group va en false', byName(root('address')?.fields, 'secret')?.allowedRead === false);
	ok('meta: el hermano permitido del group va en true', byName(root('address')?.fields, 'city')?.allowedRead === true);
	ok('meta: el access del array se evalúa en sus filas', byName(root('rows')?.fields, 'secret')?.allowedRead === false);
	ok('meta: el access de blocks se evalúa en sus campos', byName(root('content')?.blocks?.[0]?.fields, 'secret')?.allowedRead === false);
	ok('meta: los hijos de un row transparent heredan el access', byName(root('row')?.fields, 'flat')?.allowedRead === false);
	ok('meta: los hijos de un tab anónimo heredan el access', byName(rootTabs?.tabs?.[0]?.fields, 'inAnonTab')?.allowedRead === false);
	ok('meta: los hijos de un tab con name heredan el access', byName(rootTabs?.tabs?.[1]?.fields, 'deep')?.allowedRead === false);
	ok('meta: `ui` y `hidden` no entran en el formulario', meta.fields.every((f) => f.name !== 'ui'));

	console.log('\n[unit] meta del Admin: el access anidado usa el doc en edición');
	const sibCollection = {
		slug: 'meta-sib',
		label: 'Meta sib',
		fields: [
			{
				name: 'address',
				type: 'group',
				fields: [
					{
						name: 'city',
						type: 'text',
						access: { read: ({ siblingData }: { siblingData?: Record<string, unknown> }) => siblingData?.city === 'Visible' },
					},
				],
			},
		],
	} as unknown as Collection;
	const metaWithDoc = await buildFormMeta({
		collection: sibCollection,
		user: null,
		config: fakeConfig,
		mode: 'edit',
		doc: { id: '1', address: { city: 'Visible' } },
	});
	const metaNoDoc = await buildFormMeta({ collection: sibCollection, user: null, config: fakeConfig, mode: 'create' });
	ok(
		'meta: con doc, el hijo del group se resuelve por siblingData',
		byName(byName(metaWithDoc.fields, 'address')?.fields, 'city')?.allowedRead === true,
	);
	ok(
		'meta: sin doc (create), el acceso dependientes de siblingData queda denegado',
		byName(byName(metaNoDoc.fields, 'address')?.fields, 'city')?.allowedRead === false,
	);

	console.log('\n[unit] global default');
	const global = { slug: 'g', label: 'G', fields: [] } as unknown as Global;
	const globalReq = buildAccessRequest(global, null, fakeConfig);
	ok('global sin access + guest → deny', (await resolveAccess({ owner: global, operation: 'read', req: globalReq })) === false);
	ok('global sin access + user → allow', (await resolveAccess({ owner: global, operation: 'update', req: buildAccessRequest(global, { id: '1' }, fakeConfig) })) === true);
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

async function httpTests(): Promise<void> {
	console.log('\n[http] público vs privado');
	const posts = await http('/api/posts?limit=1');
	ok('GET /api/posts (guest) → 200', posts.status === 200, `status ${posts.status}`);

	const usersGuest = await http('/api/users?limit=1');
	ok(
		'GET /api/users (guest, read default false) → 403 envelope',
		usersGuest.status === 403 &&
			usersGuest.body?.errors?.[0]?.message === 'You are not allowed to perform this action.',
		`status ${usersGuest.status} ${JSON.stringify(usersGuest.body)}`,
	);

	const login = await http('/api/users/login', { method: 'POST', body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
	ok('POST /api/users/login → 200 + token', login.status === 200 && typeof login.body?.token === 'string', `status ${login.status}`);
	const token = login.body?.token as string | undefined;
	const auth: Record<string, string> = token ? { Authorization: `JWT ${token}` } : {};

	const usersAuth = await http('/api/users?limit=1', { headers: auth });
	ok('GET /api/users (token) → 200 con docs', usersAuth.status === 200 && (usersAuth.body?.docs?.length ?? 0) >= 1, JSON.stringify(usersAuth.body));
	const userId = usersAuth.body?.docs?.[0]?.id;

	if (userId) {
		const usersGuestById = await http(`/api/users/${userId}`, {});
		ok(
			'GET /api/users/{id} (guest, read=false) → 403 envelope',
			usersGuestById.status === 403 &&
				usersGuestById.body?.errors?.[0]?.message === 'You are not allowed to perform this action.',
			`status ${usersGuestById.status} ${JSON.stringify(usersGuestById.body)}`,
		);
		const usersAuthById = await http(`/api/users/${userId}`, { headers: auth });
		ok('GET /api/users/{id} (token) → 200', usersAuthById.status === 200, `status ${usersAuthById.status}`);
	}

	console.log('\n[http] create/list/delete posts');
	const createDenied = await http('/api/posts', { method: 'POST', body: JSON.stringify({ title: 'Access Test', slug: 'access-test-denied' }) });
	ok(
		'POST /api/posts (guest, create default) → 403 envelope',
		createDenied.status === 403 &&
			createDenied.body?.errors?.[0]?.message === 'You are not allowed to perform this action.',
		`status ${createDenied.status} ${JSON.stringify(createDenied.body)}`,
	);

	// `posts` exige `zone`/`zone_2` (row del fixture de `flexicms.config.ts`).
	const create = await http('/api/posts', {
		method: 'POST',
		headers: auth,
		body: JSON.stringify({ title: 'Access Test', slug: `access-test-${Date.now()}`, zone: 'Zona test', zone_2: 'Zona 2 test' }),
	});
	ok('POST /api/posts (token) → 201', create.status === 201, `status ${create.status} ${JSON.stringify(create.body)}`);
	const postId = create.body?.doc?.id;
	if (postId) {
		const dup = await http(`/api/posts/${postId}/duplicate`, { method: 'POST', headers: auth });
		ok('POST /api/posts/{id}/duplicate (token, read+create) → 201', dup.status === 201, `status ${dup.status} ${JSON.stringify(dup.body)}`);
		const duplicateId = dup.body?.doc?.id;
		const del = await http(`/api/posts/${postId}`, { method: 'DELETE', headers: auth });
		ok('DELETE /api/posts/{id} (token, delete default) → 200', del.status === 200, `status ${del.status}`);
		if (duplicateId) await http(`/api/posts/${duplicateId}`, { method: 'DELETE', headers: auth });
	}

	const dupDenied = await http(`/api/posts/00000000-0000-0000-0000-000000000000/duplicate`, { method: 'POST', body: '{}' });
	ok('POST /api/posts/{id}/duplicate (guest, create default) → 403/404', dupDenied.status === 403 || dupDenied.status === 404, `status ${dupDenied.status}`);

	console.log('\n[http] count');
	const count = await http('/api/posts/count');
	ok('GET /api/posts/count (guest) → 200', count.status === 200 && typeof count.body?.totalDocs === 'number', `status ${count.status}`);

	console.log('\n[http] globals');
	const globalRead = await http('/api/globals/site_settings');
	ok('GET /api/globals/site_settings (guest) → 200', globalRead.status === 200, `status ${globalRead.status}`);
	const updateDenied = await http('/api/globals/site_settings', { method: 'POST', body: JSON.stringify({ tagline: 'nope' }) });
	ok('POST /api/globals/site_settings (guest, update default) → 403', updateDenied.status === 403, `status ${updateDenied.status}`);

	const originalTagline = globalRead.body?.tagline ?? null;
	const updateAllowed = await http('/api/globals/site_settings', { method: 'POST', headers: auth, body: JSON.stringify({ tagline: '__access_test__' }) });
	ok('POST /api/globals/site_settings (token) → 200', updateAllowed.status === 200, `status ${updateAllowed.status}`);
	await http('/api/globals/site_settings', { method: 'POST', headers: auth, body: JSON.stringify({ tagline: originalTagline }) });

	console.log('\n[http] unlock');
	const unlockGuest = await http('/api/users/unlock', { method: 'POST', body: JSON.stringify({ email: EMAIL }) });
	ok('POST /api/users/unlock (guest) → 401', unlockGuest.status === 401, `status ${unlockGuest.status}`);
	const unlockAuth = await http('/api/users/unlock', { method: 'POST', headers: auth, body: JSON.stringify({ email: EMAIL }) });
	ok('POST /api/users/unlock (token) → 200', unlockAuth.status === 200, `status ${unlockAuth.status}`);

	console.log('\n[http] admin gate');
	const adminGuest = await fetch(`${BASE}/admin`, { redirect: 'manual' });
	ok('GET /admin (guest) → redirect 3xx', adminGuest.status >= 300 && adminGuest.status < 400, `status ${adminGuest.status}`);
	const adminAuth = await fetch(`${BASE}/admin`, { headers: auth, redirect: 'manual' });
	ok('GET /admin (token) → 200', adminAuth.status === 200, `status ${adminAuth.status}`);
}

async function main(): Promise<void> {
	await unitTests();
	// `--unit` corta antes de la parte HTTP, que necesita un servidor listening
	// en `TEST_BASE` (lo usa el agregado `pnpm test`, que debe correr offline).
	if (!process.argv.includes('--unit')) {
		try {
			await httpTests();
		} catch (error) {
			failed += 1;
			console.log(`  FAIL http tests — ${String(error)}`);
		}
	}
	console.log(`\nResultado: ${passed} passed, ${failed} failed`);
	process.exit(failed === 0 ? 0 : 1);
}

void main();
