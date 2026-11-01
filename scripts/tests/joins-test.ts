import { randomUUID } from 'node:crypto';

import { createFlexicms, getFlexicms } from '@flexicms/core/local-api';

import config from '../../flexicms.config';

/**
 * Test HTTP de `join` (fields/join R5, parity Payload): shape `{docs,hasNextPage,totalDocs?}`,
 * query options `joins[...]` en REST y `joins=false`, y el SSR de la página de edición
 * del Admin (resuelve joins server-side).
 *
 * Requiere el dev server:  npx astro dev --background
 *  RUN: pnpm tsx scripts/joins-test.ts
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

async function http(path: string, init: RequestInit = {}): Promise<{ status: number; body: any; headers: Headers }> {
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
	return { status: res.status, body, headers: res.headers };
}

function big(num: number): string {
	return `${num}${randomUUID().replace(/-/g, '').slice(0, 12)}`;
}

async function main(): Promise<void> {
	const email = `join-${big(Date.now())}@test.dev`;
	const otherEmail = `other-${big(Date.now())}@test.dev`;
	const password = 'JoinTest-2026!';

	const flexicms = createFlexicms(config);

	const user = await flexicms.create({ collection: 'users', data: { name: 'Join Target', username: big(1), email, password, role: 'admin' }, showHiddenFields: true });
	const other = await flexicms.create({ collection: 'users', data: { name: 'Join Other', username: big(2), email: otherEmail, password }, showHiddenFields: true });
	// La config del proyecto tiene la verificación de email deshabilitada en
	// `users.auth.verify`, así que solo se verifica cuando la colección lo pide.
	const usersAuth = config.collections.find((c) => c.slug === 'users')?.auth;
	if (usersAuth && typeof usersAuth === 'object' && (usersAuth as { verify?: unknown }).verify) {
		await flexicms.verifyEmail({ collection: 'users', token: user._verificationToken as string });
		await flexicms.verifyEmail({ collection: 'users', token: other._verificationToken as string });
	}
	ok('setup: crea 2 users', typeof user.id === 'string' && typeof other.id === 'string', JSON.stringify({ user: user.id, other: other.id }));

	const c1 = await flexicms.create({ collection: 'comments', data: { title: 'J1', body: 'uno', author: user.id } });
	const c2 = await flexicms.create({ collection: 'comments', data: { title: 'J2', body: 'dos', author: user.id } });
	const stray = await flexicms.create({ collection: 'comments', data: { title: 'Stray', body: 'no', author: other.id } });
	const commentIds = [c1.id as string, c2.id as string];
	ok('setup: crea 3 comments', commentIds.every(Boolean) && Boolean(stray.id));

	// Cookie de sesión para admin SSR.
	const login = await http('/api/users/login', {
		method: 'POST',
		body: JSON.stringify({ email, password }),
	});
	const cookie = login.headers.get('set-cookie')?.split(';')[0] ?? '';
	ok('setup: login OK y cookie emitida', login.status === 200 && cookie.startsWith('flexicms-token='), `status ${login.status} cookie ${cookie.slice(0, 20)}`);

	const getById = async (qs: string) => http(`/api/users/${String(user.id)}${qs}`, { headers: { Cookie: cookie } });
	const relatedFormContext = {
		ownerCollection: 'users',
		ownerId: String(user.id),
		ownerMode: 'edit',
		fieldPath: 'user_comments',
		fieldType: 'join',
		targetCollection: 'comments',
		data: { id: String(user.id) },
		siblingData: { id: String(user.id) },
	};
	const relatedPermissions = await http('/api/admin/related-form', {
		method: 'POST',
		headers: { Cookie: cookie },
		body: JSON.stringify({ ...relatedFormContext, intent: 'joinPermissions', targetIds: commentIds }),
	});
	ok(
		'Join permisos → solo habilita edición de hijos del padre y creación autorizada',
		relatedPermissions.status === 200 &&
			relatedPermissions.body?.canCreate === true &&
			commentIds.every((id) => relatedPermissions.body?.editableIds?.includes(id)),
		JSON.stringify(relatedPermissions.body),
	);
	const joinCreateForm = await http('/api/admin/related-form', {
		method: 'POST',
		headers: { Cookie: cookie },
		body: JSON.stringify({ ...relatedFormContext, action: 'create' }),
	});
	ok(
		'Join crea formulario target con `author` preseleccionado en servidor',
		joinCreateForm.status === 200 && joinCreateForm.body?.mode === 'create' && joinCreateForm.body?.initial?.author?.id === String(user.id),
		JSON.stringify(joinCreateForm.body?.initial),
	);
	const joinEditForm = await http('/api/admin/related-form', {
		method: 'POST',
		headers: { Cookie: cookie },
		body: JSON.stringify({ ...relatedFormContext, action: 'edit', targetId: String(c1.id) }),
	});
	ok(
		'Join Edit → carga el documento relacionado con permisos y metadata de edición',
		joinEditForm.status === 200 && joinEditForm.body?.mode === 'edit' && joinEditForm.body?.initial?.id === String(c1.id),
		JSON.stringify(joinEditForm.body),
	);
	const unrelatedJoinEdit = await http('/api/admin/related-form', {
		method: 'POST',
		headers: { Cookie: cookie },
		body: JSON.stringify({ ...relatedFormContext, action: 'edit', targetId: String(stray.id) }),
	});
	ok('Join rechaza editar un documento fuera de la relación `on`', unrelatedJoinEdit.status === 404, `status ${unrelatedJoinEdit.status}`);
	const relationshipEditForm = await http('/api/admin/related-form', {
		method: 'POST',
		headers: { Cookie: cookie },
		body: JSON.stringify({
			ownerCollection: 'comments',
			ownerId: String(c1.id),
			ownerMode: 'edit',
			fieldPath: 'author',
			fieldType: 'relationship',
			targetCollection: 'users',
			action: 'edit',
			targetId: String(user.id),
			data: { author: String(user.id) },
			siblingData: { author: String(user.id) },
		}),
	});
	ok(
		'Relationship Edit → carga solo un target permitido y autorizado',
		relationshipEditForm.status === 200 && relationshipEditForm.body?.mode === 'edit' && relationshipEditForm.body?.initial?.id === String(user.id),
		JSON.stringify(relationshipEditForm.body),
	);
	const relationshipCreateForm = await http('/api/admin/related-form', {
		method: 'POST',
		headers: { Cookie: cookie },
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
	});
	ok(
		'Relationship create de drawer con drafts precrea el draft y abre el editor (parity Create New)',
		relationshipCreateForm.status === 200 && relationshipCreateForm.body?.mode === 'edit' && relationshipCreateForm.body?.draftsEnabled === true && Boolean(relationshipCreateForm.body?.initial?.id ?? '') && relationshipCreateForm.body?.initial?._status === 'draft',
		JSON.stringify({ status: relationshipCreateForm.status, mode: relationshipCreateForm.body?.mode, draftsEnabled: relationshipCreateForm.body?.draftsEnabled, id: relationshipCreateForm.body?.initial?.id, statusValue: relationshipCreateForm.body?.initial?._status }),
	);
	const draftProductSlug = `drawer-draft-${big(Date.now())}`;
	const draftProduct = await http('/api/products?draft=true', {
		method: 'POST',
		headers: { Cookie: cookie },
		body: JSON.stringify({ title: 'Drawer Draft', slug: draftProductSlug, _status: 'draft' }),
	});
	const draftProductId = String(draftProduct.body?.doc?.id ?? '');
	ok('Drafts bootstrap create → crea un documento inicial con status draft', draftProduct.status === 201 && Boolean(draftProductId) && draftProduct.body?.doc?._status === 'draft', JSON.stringify(draftProduct.body));
	const openBootstrappedDraft = await http('/api/admin/related-form', {
		method: 'POST',
		headers: { Cookie: cookie },
		body: JSON.stringify({
			ownerCollection: 'variants',
			ownerMode: 'create',
			fieldPath: 'product',
			fieldType: 'relationship',
			targetCollection: 'products',
			action: 'edit',
			targetId: draftProductId,
			data: {},
			siblingData: {},
		}),
	});
	ok(
		'El draft bootstrap se puede reabrir en modo edit con su ID/status',
		openBootstrappedDraft.status === 200 && openBootstrappedDraft.body?.mode === 'edit' && openBootstrappedDraft.body?.initial?.id === draftProductId && openBootstrappedDraft.body?.initial?._status === 'draft',
		JSON.stringify({ status: openBootstrappedDraft.status, mode: openBootstrappedDraft.body?.mode, id: openBootstrappedDraft.body?.initial?.id, statusValue: openBootstrappedDraft.body?.initial?._status }),
	);
	const invalidRelationshipTarget = await http('/api/admin/related-form', {
		method: 'POST',
		headers: { Cookie: cookie },
		body: JSON.stringify({
			ownerCollection: 'comments',
			ownerId: String(c1.id),
			ownerMode: 'edit',
			fieldPath: 'author',
			fieldType: 'relationship',
			targetCollection: 'products',
			action: 'create',
			data: {},
			siblingData: {},
		}),
	});
	ok('Relationship rechaza un target que no está en relationTo', invalidRelationshipTarget.status === 400, `status ${invalidRelationshipTarget.status}`);

	// El PATCH de una colección con un join virtual no devuelve el campo virtual;
	// el form Admin debe volver a leer el documento tras guardar para rehidratarlo.
	const update = await http(`/api/users/${String(user.id)}`, {
		method: 'PATCH',
		headers: { Cookie: cookie },
		body: JSON.stringify({ name: 'Join Target Updated' }),
	});
	ok('PATCH del padre guarda sin incluir el join virtual', update.status === 200 && update.body?.doc?.user_comments === undefined, `status ${update.status} join ${JSON.stringify(update.body?.doc?.user_comments)}`);
	const afterUpdate = await getById('');
	const afterUpdateDocs = (afterUpdate.body?.user_comments?.docs ?? []) as { id: string }[];
	ok('GET tras PATCH vuelve a resolver las filas del join', afterUpdate.status === 200 && afterUpdateDocs.length === 2 && afterUpdateDocs.some((doc) => doc.id === c1.id) && afterUpdateDocs.some((doc) => doc.id === c2.id), JSON.stringify(afterUpdate.body?.user_comments));

	// Shape + defaultSort de config (-createdAt → el más reciente primero).
	const base = await getById('');
	ok('GET /api/users/:id → join {docs,hasNextPage} sin totalDocs', base.status === 200 && Array.isArray(base.body?.user_comments?.docs) && typeof base.body?.user_comments?.hasNextPage === 'boolean' && base.body?.user_comments?.totalDocs === undefined, JSON.stringify(base.body?.user_comments));
	const baseDocs = (base.body?.user_comments?.docs ?? []) as { id: string }[];
	ok('defaultSort -createdAt → [J2, J1]', baseDocs.length === 2 && baseDocs[0].id === c2.id && baseDocs[1].id === c1.id, JSON.stringify(baseDocs.map((d) => d.id)));
	ok('hasNextPage false con limit completo', base.body?.user_comments?.hasNextPage === false, JSON.stringify(base.body?.user_comments?.hasNextPage));

	// joins[field] options en REST.
	const limited = await getById('?joins[user_comments][limit]=1');
	ok('joins[user_comments][limit]=1 → 1 doc + hasNextPage:true', limited.status === 200 && (limited.body?.user_comments?.docs ?? []).length === 1 && limited.body?.user_comments?.hasNextPage === true, JSON.stringify(limited.body?.user_comments));

	const counted = await getById('?joins[user_comments][count]=true');
	ok('joins[user_comments][count]=true → totalDocs:2', counted.status === 200 && counted.body?.user_comments?.totalDocs === 2, JSON.stringify(counted.body?.user_comments));

	const wheres = await getById('?joins[user_comments][where][title][equals]=J1');
	const whereDocs = (wheres.body?.user_comments?.docs ?? []) as { id: string }[];
	ok('joins[user_comments][where][title][equals]=J1 → 1 doc J1', wheres.status === 200 && whereDocs.length === 1 && whereDocs[0].id === c1.id, JSON.stringify(whereDocs));

	const sorted = await getById('?joins[user_comments][sort]=title');
	const sortDocs = (sorted.body?.user_comments?.docs ?? []) as { id: string }[];
	ok('joins[user_comments][sort]=title → order asc [J1, J2]', sorted.status === 200 && sortDocs[1]?.id === c2.id && sortDocs[0]?.id === c1.id, JSON.stringify(sortDocs.map((d) => d.id)));

	const zero = await getById('?joins[user_comments][limit]=0');
	ok('joins[user_comments][limit]=0 → todos', zero.status === 200 && (zero.body?.user_comments?.docs ?? []).length === 2, JSON.stringify(zero.body?.user_comments));

	const joinsFalse = await getById('?joins=false');
	ok('joins=false → user_comments undefined', joinsFalse.status === 200 && joinsFalse.body?.user_comments === undefined, JSON.stringify(joinsFalse.body?.user_comments));

	const badLimit = await getById('?joins[user_comments][limit]=abc');
	ok('joins[user_comments][limit]=abc → 400', badLimit.status === 400, `status ${badLimit.status} ${JSON.stringify(badLimit.body)}`);
	const badProp = await getById('?joins[user_comments][bogus]=1');
	ok('joins[user_comments][bogus]=1 → 400', badProp.status === 400, `status ${badProp.status} ${JSON.stringify(badProp.body)}`);
	const badWhere = await getById(`?joins[user_comments][where]=${encodeURIComponent('[1,2]')}`);
	ok('joins[user_comments][where]=JSON no-Where → 400', badWhere.status === 400, `status ${badWhere.status} ${JSON.stringify(badWhere.body)}`);

	// find (list) también resuelve joins.
	const listed = await http(`/api/users?where[id][equals]=${encodeURIComponent(String(user.id))}&joins[user_comments][limit]=1`, { headers: { Cookie: cookie } });
	ok('GET /api/users con joins[user_comments][limit]=1', listed.status === 200 && (listed.body?.docs?.[0]?.user_comments?.docs ?? []).length === 1 && listed.body.docs[0].user_comments.hasNextPage === true, JSON.stringify(listed.body?.docs?.[0]?.user_comments));

	// SSR del Admin: la página de edición muestra la tabla del join.
	const adminHtml = await fetch(`${BASE}/admin/c/users/${String(user.id)}`, { headers: { Cookie: cookie } });
	const html = await adminHtml.text();
	ok('admin SSR → 200 con cookies', adminHtml.status === 200, `status ${adminHtml.status}`);
	ok('admin SSR muestra tabla de join (User Comments + columnas defaultColumns)', html.includes('User Comments') && html.includes('J1') && html.includes('J2') && html.includes('Title'), `len ${html.length}`);
	ok('admin SSR no muestra columna Type fija', !/<th[^>]*>Type<\/th>/.test(html), `len ${html.length}`);

	// Aislamiento: el otro user solo ve su propio comentario (Stray).
	const otherDoc = await http(`/api/users/${String(other.id)}?joins[user_comments][count]=true`, { headers: { Cookie: cookie } });
	const otherDocs = (otherDoc.body?.user_comments?.docs ?? []) as { id: string; title?: string }[];
	ok('el otro user solo ve sus comments (Stray)', otherDocs.length === 1 && otherDocs[0].title === 'Stray' && otherDoc.body?.user_comments?.totalDocs === 1, JSON.stringify(otherDoc.body?.user_comments));

	// Cleanup.
	for (const id of commentIds) await flexicms.delete({ collection: 'comments', id }).catch(() => {});
	try { await flexicms.delete({ collection: 'comments', id: String(stray.id) }); } catch {}
	try { await flexicms.delete({ collection: 'users', id: String(user.id) }); } catch {}
	try { await flexicms.delete({ collection: 'users', id: String(other.id) }); } catch {}
	if (draftProductId) {
		try { await flexicms.delete({ collection: 'products', id: draftProductId, overrideAccess: true }); } catch {}
	}
	await http('/api/users/logout', { method: 'POST', headers: { Cookie: cookie } });

	ok('getFlexicms singleton compartido', typeof getFlexicms().find === 'function');
	console.log(`\nResultado: ${passed} passed, ${failed} failed`);
	process.exit(failed === 0 ? 0 : 1);
}

void main().catch((error) => {
	console.error(error);
	process.exit(1);
});
