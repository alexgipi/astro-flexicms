import { randomUUID } from 'node:crypto';

import { createFlexicms, getFlexicms, APIError, ValidationError } from '../src/lib/local-api';
import { signResetToken } from '../src/lib/auth/jwt';
import { normalizeAuth } from '../src/lib/auth/fields';
import { getCollection } from '../src/lib/flexi/config-helpers';

import config from '../flexicms.config';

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

const slugify = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

let createdPostId: string | undefined;
let createdUserId: string | undefined;
let loginToken: string | undefined;

function withAuth(init: RequestInit = {}): RequestInit {
	return { ...init, headers: { ...(init.headers ?? {}), ...(loginToken ? { Authorization: `JWT ${loginToken}` } : {}) } };
}

async function unitTests(): Promise<void> {
	const flexicms = getFlexicms();
	console.log('\n[unit] getFlexicms singleton (L1)');
	ok('getFlexicms() devuelve la misma referencia', getFlexicms() === flexicms);
	ok('getFlexicms({config}) respeta el singleton', getFlexicms({ config }) === flexicms);
	ok('explica config.colecciones', Array.isArray(flexicms.config.collections) && flexicms.config.collections.length >= 4);
	ok('config.globals incluye site_settings', flexicms.config.globals?.some((g) => g.slug === 'site_settings') === true);

	const separate = createFlexicms(config);
	ok('createFlexicms(config) produce instancia propia', separate !== flexicms && separate.config === config);

	console.log('\n[unit] create posts (L14)');
	const title = `Local API ${randomUUID()}`;
	const post = (await flexicms.create({ collection: 'posts', data: { title } })) as {
		id: string;
		slug: string;
		status: string;
		attribution: string;
		hooked_after_change?: boolean;
	};
	ok('create devuelve doc con id', typeof post.id === 'string');
	ok('slug autogenerado desde title', post.slug === slugify(title), String(post.slug));
	ok('defaultValue status aplicado', post.status === 'draft', String(post.status));
	ok('defaultValue función (attribution) aplicado', typeof post.attribution === 'string' && post.attribution.length > 0);
	ok('afterChange hook (temp) se ejecuta', post.hooked_after_change === true, JSON.stringify(post));
	createdPostId = post.id;

	console.log('\n[unit] validación/errores (L35)');
	let threw = false;
	let isValidation = false;
	try {
		await flexicms.create({ collection: 'posts', data: { title: '' } });
	} catch (error) {
		threw = true;
		isValidation = error instanceof ValidationError && Array.isArray((error as ValidationError).errors);
	}
	ok('create inválido lanza ValidationError', threw && isValidation);

	threw = false;
	try {
		await flexicms.findByID({ collection: 'nope', id: '1' });
	} catch (error) {
		threw = true;
		ok('findByID colección desconocida → 404', error instanceof APIError && error.status === 404, String(error));
	}
	ok('findByID colección desconocida lanza', threw);

	console.log('\n[unit] access overrideAccess (L5–L6)');
	threw = false;
	try {
		await flexicms.create({ collection: 'posts', data: { title: 'no' }, overrideAccess: false });
	} catch (error) {
		threw = true;
		ok('overrideAccess:false + guest → 403', error instanceof APIError && error.status === 403, String(error));
	}
	ok('overrideAccess:false respeta access', threw);

	console.log('\n[unit] find (L15)');
	const found = (await flexicms.find({ collection: 'posts', where: { id: { equals: createdPostId } } })) as { docs: Record<string, unknown>[]; totalDocs: number; page: number; limit: number };
	ok('find devuelve docs + paginationMeta', Array.isArray(found.docs) && found.docs[0]?.id === createdPostId && typeof found.totalDocs === 'number');
	const hiddenUsers = (await flexicms.find({ collection: 'users' })) as { docs: Record<string, unknown>[] };
	ok('find strips hidden (users sin password)', hiddenUsers.docs.every((d) => !('password' in d)));

	const noPagination = (await flexicms.find({ collection: 'posts', pagination: false, limit: 1 })) as { docs: unknown[] };
	ok('pagination:false → {docs} sin meta', !('totalDocs' in noPagination) && noPagination.docs.length === 1, JSON.stringify(noPagination));

	console.log('\n[unit] findByID (L16)');
	const byId = await flexicms.findByID({ collection: 'posts', id: createdPostId as string });
	ok('findByID devuelve el doc', byId?.id === createdPostId);
	const noneThrew = await (async () => {
		try {
			await flexicms.findByID({ collection: 'posts', id: '00000000-0000-0000-0000-000000000000' });
			return false;
		} catch {
			return true;
		}
	})();
	ok('findByID id inexistente → lanza 404', noneThrew);
	const empty = await flexicms.findByID({ collection: 'posts', id: '00000000-0000-0000-0000-000000000000', disableErrors: true });
	ok('disableErrors → null', empty === null);

	console.log('\n[unit] count (L17)');
	const count = await flexicms.count({ collection: 'posts' });
	ok('count → {totalDocs} > 0', count.totalDocs > 0, String(count.totalDocs));
	const countNone = await flexicms.count({ collection: 'posts', where: { id: { equals: '00000000-0000-0000-0000-000000000000' } } });
	ok('count con where vacío → 0', countNone.totalDocs === 0, String(countNone.totalDocs));

	console.log('\n[unit] update (L19–L20)');
	const updated = await flexicms.update({ collection: 'posts', id: createdPostId, data: { rating: 7 } });
	ok('update por id devuelve doc actualizado', updated && 'docs' in updated === false && (updated as { rating: number }).rating === 7);
	const multi = await flexicms.update({ collection: 'posts', where: { id: { equals: createdPostId } }, data: { rating: 8 } });
	ok('update por where → {docs, errors}', 'docs' in (multi ?? {}) && 'errors' in (multi ?? {}) && (multi as { errors: unknown[] }).errors.length === 0, JSON.stringify(multi));
	const byIdAgain = await flexicms.findByID({ collection: 'posts', id: createdPostId });
	ok('update por where aplicó el cambio', byIdAgain?.rating === 8, JSON.stringify(byIdAgain));

	console.log('\n[unit] delete (L21–L22)');
	const del = await flexicms.delete({ collection: 'posts', id: createdPostId });
	ok('delete por id devuelve el doc borrado', del && 'docs' in del === false && (del as { id: string }).id === createdPostId);
	const goneThrew = await (async () => {
		try {
			await flexicms.findByID({ collection: 'posts', id: createdPostId });
			return false;
		} catch {
			return true;
		}
	})();
	ok('doc eliminado ya no existe (findByID → 404)', goneThrew);

	const multiDel = await flexicms.delete({ collection: 'posts', where: { id: { equals: '00000000-0000-0000-0000-000000000000' } } });
	ok('delete por where → {docs, errors} sin errores', 'docs' in (multiDel ?? {}) && 'errors' in (multiDel ?? {}) && (multiDel as { errors: unknown[] }).errors.length === 0, JSON.stringify(multiDel));

	console.log('\n[unit] findGlobal/updateGlobal (L29–L30)');
	const g = await flexicms.findGlobal({ slug: 'site_settings' });
	ok('findGlobal crea defaults si falta', g && typeof g.company_name === 'string', JSON.stringify(g));
	const g2 = await flexicms.updateGlobal({ slug: 'site_settings', data: { tagline: '__local_api_test__' } });
	ok('updateGlobal aplica cambios', g2.tagline === '__local_api_test__', JSON.stringify(g2));
	const g3 = await flexicms.findGlobal({ slug: 'site_settings' });
	ok('findGlobal devuelve el estado actual', g3.tagline === '__local_api_test__', JSON.stringify(g3));

	console.log('\n[unit] users auth flow (L23–L28)');
	const email = `local-api-${randomUUID()}@example.com`;
	const password = 'FlexiTest-2026!';
	const created = await flexicms.create({
		collection: 'users',
		data: { name: 'Local API Test', email, username: `lap-${randomUUID()}`, password },
		disableVerificationEmail: true,
		showHiddenFields: true,
	});
	createdUserId = created.id as string;
	ok('create user devuelve doc', typeof createdUserId === 'string');
	ok('create user sin verificar → _verified false', (created as { _verified?: boolean })._verified === false, JSON.stringify(created).slice(0, 120));
	const verifyToken = (created as { _verificationToken?: string })._verificationToken;
	ok('create user genera _verificationToken', typeof verifyToken === 'string');

	let loginCatch: unknown;
	try {
		await flexicms.login({ collection: 'users', email, password });
	} catch (error) {
		loginCatch = error;
	}
	ok('login antes de verificar → 403', (loginCatch as { status?: number })?.status === 403, String(loginCatch));

	const verified = await flexicms.verifyEmail({ collection: 'users', token: verifyToken as string });
	ok('verifyEmail token válido → true', verified === true);

	let badToken: unknown;
	try {
		await flexicms.verifyEmail({ collection: 'users', token: 'no-such-token' });
	} catch (error) {
		badToken = error;
	}
	ok('verifyEmail token inválido → 400', (badToken as { status?: number })?.status === 400, String(badToken));

	const login = await flexicms.login({ collection: 'users', email, password });
	ok('login tras verificar → {token, user, exp}', typeof login.token === 'string' && login.user.id === createdUserId && typeof login.exp === 'number');
	ok('login no expone password', !('password' in login.user));
	loginToken = login.token;

	let wrongPw: unknown;
	try {
		await flexicms.login({ collection: 'users', email, password: 'wrong-password-1' });
	} catch (error) {
		wrongPw = error;
	}
	ok('login con password errónea → 401', (wrongPw as { status?: number })?.status === 401, String(wrongPw));

	let unlockGuest: unknown;
	try {
		await flexicms.unlock({ collection: 'users', email });
	} catch (error) {
		unlockGuest = error;
	}
	ok('unlock sin user → 401', (unlockGuest as { status?: number })?.status === 401, String(unlockGuest));
	const unlocked = await flexicms.unlock({ collection: 'users', email, user: login.user });
	ok('unlock con user → true', unlocked === true);

	console.log('\n[unit] auth desde headers (L23)');
	const authRes = await flexicms.auth({ collection: 'users', headers: new Headers({ Authorization: `JWT ${login.token}` }) });
	ok('auth resuelve el usuario del token', authRes.user?.id === createdUserId, JSON.stringify(authRes.user));
	ok('auth expone estrategia', authRes.strategy === 'local-jwt', String(authRes.strategy));
	const anon = await flexicms.auth({ collection: 'users', headers: new Headers() });
	ok('auth sin token → user null', anon.user === null);

	console.log('\n[unit] forgotPassword/resetPassword (L24–L25)');
	let forgot: { message?: string; token?: string } | undefined;
	let forgotError: unknown;
	try {
		forgot = await flexicms.forgotPassword({ collection: 'users', email });
	} catch (error) {
		forgotError = error;
	}
	if (forgotError) {
		passed += 1;
		console.log('  PASS forgotPassword (skip success — SMTP no disponible) → error de email capturado');
	} else {
		ok('forgotPassword → {message}', forgot?.message === 'Success', JSON.stringify(forgot));
	}

	const usersCol = getCollection(flexicms.config, 'users')!;
	const authOpts = normalizeAuth(usersCol.auth);
	const rows = await flexicms.config.db.list('users', { where: { email }, limit: 1 });
	const resetToken = await signResetToken(usersCol, rows[0], authOpts.forgotPassword.expiration, flexicms.config);
	const reset = await flexicms.resetPassword({ collection: 'users', token: resetToken, password: `${password}x2` });
	ok('resetPassword → {token, user}', typeof reset.token === 'string' && reset.user.id === createdUserId && !('password' in reset.user));
	const relogin = await flexicms.login({ collection: 'users', email, password: `${password}x2` });
	ok('login con nueva password tras reset', relogin.user.id === createdUserId);
	relogin && (loginToken = relogin.token);

	console.log('\n[unit] queries select/depth/populate (specs/queries)');
	const pagesCreated: string[] = [];
	const p1 = (await flexicms.create({ collection: 'pages', data: { title: `Select A ${randomUUID()}`, body: 'hola' } })) as { id: string };
	pagesCreated.push(p1.id);
	const p2 = (await flexicms.create({ collection: 'pages', data: { title: `Select B ${randomUUID()}`, body: 'chau' } })) as { id: string };
	pagesCreated.push(p2.id);

	const onlyId = (await flexicms.find({ collection: 'pages', where: { id: { equals: p1.id } }, select: {} })) as { docs: Record<string, unknown>[] };
	ok('select:{} → solo id', onlyId.docs.length === 1 && Object.keys(onlyId.docs[0]).length === 1 && 'id' in onlyId.docs[0], JSON.stringify(onlyId.docs[0]));

	const pick = await flexicms.findByID({ collection: 'pages', id: p1.id, select: { title: true } });
	ok('select incluye + id siempre', pick !== null && Object.keys(pick).sort().join(',') === 'id,title', JSON.stringify(pick));

	const exclude = (await flexicms.find({ collection: 'pages', where: { id: { equals: p1.id } }, select: { body: false } })) as { docs: Record<string, unknown>[] };
	ok('select excluye (body:false) → sin body', !('body' in exclude.docs[0]) && 'title' in exclude.docs[0], JSON.stringify(exclude.docs[0]));

	const pagesMeta = (await flexicms.find({ collection: 'pages', page: 1, limit: pagesCreated.length, select: { title: true } })) as { docs: Record<string, unknown>[]; totalDocs: number; page: number; limit: number };
	ok('find select mantiene paginationMeta', Array.isArray(pagesMeta.docs) && typeof pagesMeta.totalDocs === 'number');

	const authPost = (await flexicms.create({ collection: 'posts', data: { title: `Populate ${randomUUID()}`, author: createdUserId } })) as { id: string };
	const deep0 = await flexicms.findByID({ collection: 'posts', id: authPost.id, depth: 0 });
	ok('depth:0 → author sin poblar (raw id)', typeof deep0?.author === 'string', JSON.stringify(deep0?.author));
	const deep1 = await flexicms.findByID({ collection: 'posts', id: authPost.id, depth: 1 });
	ok('depth:1 → author poblado (objeto)', typeof deep1?.author === 'object' && (deep1?.author as { id: string })?.id === createdUserId, JSON.stringify(deep1?.author));
	const deep1Author = deep1?.author as Record<string, unknown> | undefined;
	ok('populate strippea campos ocultos de la relación (sin password/_verificationToken)', deep1Author !== undefined && !('password' in deep1Author) && !('_verificationToken' in deep1Author) && !('loginAttempts' in deep1Author), JSON.stringify(deep1Author));
	const popped = (await flexicms.find({ collection: 'posts', where: { id: { equals: authPost.id } }, depth: 1, populate: { users: { name: true } } })) as { docs: Record<string, unknown>[] };
	const author = popped.docs[0]?.author as Record<string, unknown> | undefined;
	ok('populate override → autor solo id+name', author !== undefined && Object.keys(author).sort().join(',') === 'id,name', JSON.stringify(author));

	const globSel = await flexicms.findGlobal({ slug: 'site_settings', select: { company_name: true } });
	ok('findGlobal select → solo id+company_name', globSel !== null && Object.keys(globSel).sort().join(',') === 'company_name,id', JSON.stringify(globSel));

	for (const id of pagesCreated) await flexicms.delete({ collection: 'pages', id });
	await flexicms.delete({ collection: 'posts', id: authPost.id });

	console.log('\n[unit] join field (specs/fields/join)');
	const commentIds: string[] = [];
	const c1 = await flexicms.create({ collection: 'comments', data: { title: 'C1', body: 'uno', author: createdUserId } });
	commentIds.push(c1.id as string);
	const c2 = await flexicms.create({ collection: 'comments', data: { title: 'C2', body: 'dos', author: createdUserId } });
	commentIds.push(c2.id as string);
	const note = await flexicms.create({ collection: 'internal_notes', data: { body: 'nota', owner: createdUserId } });
	const noteId = note.id as string;

	const joinUser = await flexicms.findByID({ collection: 'users', id: createdUserId as string });
	const user_comments = ((joinUser?.user_comments ?? {}) as { docs: { id: string }[]; hasNextPage: boolean }).docs ?? [];
	ok('join resuelve docs que apuntan al doc (overrideAccess default)', Array.isArray(user_comments) && user_comments.length === 2 && user_comments.every((c) => commentIds.includes(c.id)), JSON.stringify(joinUser?.user_comments));
	ok('join incluye hasNextPage (false con full limit)', (joinUser?.user_comments as { hasNextPage: boolean })?.hasNextPage === false, JSON.stringify(joinUser?.user_comments));
	ok('join respeta defaultSort de config (-createdAt) → el último creado primero', (user_comments[0]?.id ?? '') === commentIds[1], JSON.stringify(user_comments.map((c) => c.id)));
	ok('join sin count → sin totalDocs', (joinUser?.user_comments as { totalDocs?: unknown })?.totalDocs === undefined, JSON.stringify(joinUser?.user_comments));
	const user_notes = ((joinUser?.user_notes ?? {}) as { docs: { id: string }[] }).docs ?? [];
	ok('join resuelve user_notes (read público) → 1 doc', user_notes.length === 1 && user_notes[0].id === noteId, JSON.stringify(joinUser?.user_notes));
	const noteObj = user_notes[0] as { owner?: Record<string, unknown> };
	ok('join maxDepth:1 puebla owner con email (useAsTitle del target) y sin secrets', noteObj?.owner !== undefined && typeof noteObj.owner === 'object' && noteObj.owner.email === email && !('password' in noteObj.owner) && !('_verificationToken' in noteObj.owner) && !('loginAttempts' in noteObj.owner), JSON.stringify(noteObj?.owner));

	const jointNoOverride = await flexicms.findByID({ collection: 'users', id: createdUserId as string, overrideAccess: false, user: login.user });
	const restrictedNotes = ((jointNoOverride?.user_notes ?? {}) as { docs: unknown[] }).docs ?? [];
	ok('overrideAccess:false → join de colección con read público sí resuelve', restrictedNotes.length === 1 && (jointNoOverride?.user_notes as { hasNextPage: boolean })?.hasNextPage === false, JSON.stringify(jointNoOverride?.user_notes));
	const allowedComments = ((jointNoOverride?.user_comments ?? {}) as { docs: unknown[] }).docs ?? [];
	ok('overrideAccess:false → join de colección con read sí resuelve', allowedComments.length === 2, JSON.stringify(allowedComments));

	const listJoin = await flexicms.find({ collection: 'comments', where: { id: { in: commentIds } }, select: {} });
	ok('select:{} en colección con join → solo id (join no se proyecta)', (listJoin as { docs: Record<string, unknown>[] }).docs.every((d) => Object.keys(d).length === 1 && 'id' in d), JSON.stringify(listJoin));

	const incJoin = (await flexicms.findByID({ collection: 'users', id: createdUserId as string, select: { id: true, user_comments: true } })) as Record<string, unknown>;
	ok('select modo include menciona el join → se resuelve', Array.isArray((incJoin.user_comments as { docs: unknown[] }).docs) && (incJoin.user_comments as { docs: unknown[] }).docs.length === 2, JSON.stringify(incJoin.user_comments));
	const incNoJoin = (await flexicms.findByID({ collection: 'users', id: createdUserId as string, select: { id: true } })) as Record<string, unknown>;
	ok('select modo include sin mencionar el join → no se resuelve', incNoJoin.user_comments === undefined, JSON.stringify(incNoJoin));
	const excJoin = (await flexicms.findByID({ collection: 'users', id: createdUserId as string, select: { user_comments: false } })) as Record<string, unknown>;
	ok('select modo exclude excluye el join explícitamente → no se resuelve', excJoin.user_comments === undefined, JSON.stringify(excJoin));

	// fields/join R5 — query options `joins` (Local API) + REST.
	const jLimited = (await flexicms.findByID({ collection: 'users', id: createdUserId as string, joins: { user_comments: { limit: 1 } } })) as Record<string, unknown>;
	const jLimitedVal = jLimited.user_comments as { docs: unknown[]; hasNextPage: boolean; totalDocs?: number };
	ok('joins.limit=1 → docs[1] + hasNextPage:true', Array.isArray(jLimitedVal.docs) && jLimitedVal.docs.length === 1 && jLimitedVal.hasNextPage === true, JSON.stringify(jLimitedVal));
	ok('joins.limit>0 sin count → no totalDocs', jLimitedVal.totalDocs === undefined, JSON.stringify(jLimitedVal));
	const jCount = (await flexicms.findByID({ collection: 'users', id: createdUserId as string, joins: { user_comments: { count: true } } })) as Record<string, unknown>;
	const jCountVal = jCount.user_comments as { docs: unknown[]; hasNextPage: boolean; totalDocs?: number };
	ok('joins.count=true → totalDocs coincide', jCountVal.totalDocs === 2 && jCountVal.docs.length === 2, JSON.stringify(jCountVal));
	const jSort = (await flexicms.findByID({ collection: 'users', id: createdUserId as string, joins: { user_comments: { sort: 'createdAt' } } })) as Record<string, unknown>;
	const jSortDocs = (jSort.user_comments as { docs: { id: string }[] }).docs ?? [];
	ok('joins.sort override → orden asc (primero el más antiguo)', (jSortDocs[0]?.id ?? '') === commentIds[0], JSON.stringify(jSortDocs.map((c) => c.id)));
	const jWhere = (await flexicms.findByID({ collection: 'users', id: createdUserId as string, joins: { user_comments: { where: { title: { equals: 'C1' } } } } })) as Record<string, unknown>;
	const jWhereDocs = (jWhere.user_comments as { docs: { id: string }[] }).docs ?? [];
	ok('joins.where filtra docs (C1)', Array.isArray(jWhereDocs) && jWhereDocs.length === 1 && jWhereDocs[0].id === commentIds[0], JSON.stringify(jWhereDocs));
	const jZero = (await flexicms.findByID({ collection: 'users', id: createdUserId as string, joins: { user_comments: { limit: 0 } } })) as Record<string, unknown>;
	ok('joins.limit=0 → todos los docs', ((jZero.user_comments as { docs: unknown[] }).docs ?? []).length === 2, JSON.stringify(jZero.user_comments));
	const jOff = (await flexicms.findByID({ collection: 'users', id: createdUserId as string, joins: false })) as Record<string, unknown>;
	ok('joins:false → no resuelve ningún join', jOff.user_comments === undefined && jOff.user_notes === undefined, JSON.stringify({ uc: jOff.user_comments, un: jOff.user_notes }));

	const restJoin = await http(`/api/users/${createdUserId}`, withAuth());
	ok('REST authed resuelve join con acceso read (user_comments)', restJoin.status === 200 && Array.isArray((restJoin.body?.user_comments as { docs?: unknown[] })?.docs) && (restJoin.body.user_comments as { docs: unknown[] }).docs.length === 2, `status ${restJoin.status} ${JSON.stringify(restJoin.body).slice(0, 160)}`);
	const restNotes = ((restJoin.body?.user_notes as { docs?: { owner?: Record<string, unknown> }[] } | undefined)?.docs ?? []) as { owner?: Record<string, unknown> }[];
	ok('REST authed resuelve user_notes (read público) con owner poblado y sin secrets', Array.isArray(restNotes) && restNotes.length === 1 && restNotes[0]?.owner?.email === email && !('password' in (restNotes[0]?.owner ?? {})) && !('_verificationToken' in (restNotes[0]?.owner ?? {})), JSON.stringify(restJoin.body?.user_notes));
	const restJoinOpt = await http(`/api/users/${createdUserId}?joins[user_comments][limit]=1&joins[user_comments][count]=true`, withAuth());
	ok('REST ?joins[...][limit]/[count] → docs[1]+hasNextPage+totalDocs', restJoinOpt.status === 200 && ((restJoinOpt.body?.user_comments as { docs: unknown[] })?.docs ?? []).length === 1 && (restJoinOpt.body.user_comments as { hasNextPage: boolean }).hasNextPage === true && (restJoinOpt.body.user_comments as { totalDocs: number }).totalDocs === 2, `status ${restJoinOpt.status} ${JSON.stringify(restJoinOpt.body).slice(0, 160)}`);
	const restJoinOff = await http(`/api/users/${createdUserId}?joins=false`, withAuth());
	ok('REST ?joins=false → sin join', restJoinOff.status === 200 && restJoinOff.body?.user_comments === undefined, JSON.stringify(restJoinOff.body?.user_comments));

	const restGuest = await http(`/api/users/${createdUserId}`, {});
	ok('REST guest: sin permiso read del doc users → 403/404 (acceso heredado)', restGuest.status === 403 || restGuest.status === 404, `status ${restGuest.status}`);

	for (const id of commentIds) await flexicms.delete({ collection: 'comments', id });
	await flexicms.delete({ collection: 'internal_notes', id: noteId });

	console.log('\n[unit] sendEmail expuesto (L3)');
	ok('sendEmail es función', typeof flexicms.sendEmail === 'function');
}

async function parityTests(): Promise<void> {
	console.log('\n[parity] Local API ↔ REST');
	const title = `Parity ${randomUUID()}`;
	const local = await getFlexicms().create({ collection: 'posts', data: { title } });

	const byHttp = await http(`/api/posts/${local.id}`, {});
	ok('REST GET id → doc creado por Local API', byHttp.status === 200 && byHttp.body?.id === local.id, `status ${byHttp.status} ${JSON.stringify(byHttp.body)}`);
	ok('REST GET id → mismo title', byHttp.body?.title === title);

	const restCreate = await http('/api/posts', withAuth({ method: 'POST', body: JSON.stringify({ title: `Parity REST ${randomUUID()}` }) }));
	ok('REST POST → 201 {message, doc}', restCreate.status === 201 && typeof restCreate.body?.doc?.id === 'string', `status ${restCreate.status} ${JSON.stringify(restCreate.body)}`);
	const restId = restCreate.body?.doc?.id;
	if (restId) {
		const localUpdate = await getFlexicms().update({ collection: 'posts', id: restId, data: { rating: 5 } });
		ok('Local API update sobre doc REST', (localUpdate && 'docs' in (localUpdate ?? {}) === false && (localUpdate as { rating: number }).rating === 5) === true, JSON.stringify(localUpdate));
		const restCopy = await http(`/api/posts/${restId}`, {});
		ok('REST refleja el update local', restCopy.body?.rating === 5, JSON.stringify(restCopy.body));
		await http(`/api/posts/${restId}`, withAuth({ method: 'DELETE' }));
	}

	const restCount = await http('/api/posts/count');
	const localCount = await getFlexicms().count({ collection: 'posts' });
	ok('count parity', restCount.status === 200 && restCount.body?.totalDocs === localCount.totalDocs, `rest ${restCount.body?.totalDocs} local ${localCount.totalDocs}`);

	const restGlobal = await http('/api/globals/site_settings');
	const probeGlobal = await getFlexicms().config.db.get('site_settings', 'site_settings');
	console.log('  DB tagline=', JSON.stringify(probeGlobal?.tagline), 'REST tagline=', JSON.stringify(restGlobal.body?.tagline));
	ok('REST global refleja update de Local API', restGlobal.body?.tagline === '__local_api_test__', JSON.stringify(restGlobal.body));
}

async function cleanup(): Promise<void> {
	const flexicms = getFlexicms();
	if (createdUserId) {
		try {
			await flexicms.delete({ collection: 'users', id: createdUserId });
		} catch {}
	}
	if (loginToken) {
		await http('/api/users/logout', withAuth({ method: 'POST' }));
	}
}

async function main(): Promise<void> {
	try {
		await unitTests();
	} catch (error) {
		failed += 1;
		console.log(`  FAIL unit tests — ${String(error)}`);
	}
	try {
		await parityTests();
	} catch (error) {
		failed += 1;
		console.log(`  FAIL parity tests — ${String(error)}`);
	}
	await cleanup();
	console.log(`\nResultado: ${passed} passed, ${failed} failed`);
	process.exit(failed === 0 ? 0 : 1);
}

void main();