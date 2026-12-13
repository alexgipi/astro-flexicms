import { it } from 'vitest';
import assert from 'node:assert/strict';
import type { DatabaseAdapter, ListOptions, Where } from '@flexicms/db';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { setFlexicmsConfig as setCoreConfig } from '@flexicms/core/collections';
import { getFlexicms } from '@flexicms/core/local-api/instance';
import { localeParamsFromSearchParams } from '@flexicms/core/localization/rest';
import { setFlexicmsConfig } from '@flexicms/config';
import * as collectionRoute from '../../packages/astro/src/pages/api/[col].ts';
import * as collectionIdRoute from '../../packages/astro/src/pages/api/[col]/[id].ts';
import * as globalRoute from '../../packages/astro/src/pages/api/globals/[global].ts';
import * as versionsRoute from '../../packages/astro/src/pages/api/[col]/versions.ts';

/**
 * localization/spec F3 (R7.2, cierra rest-api R17/R18): `?locale=` y
 * `?fallback-locale=` en los endpoints REST de colecciones, globals y versions,
 * invocando los handlers directamente con la config inyectada (mismo alias
 * `@flexicms/config` que usa la app consumidora). La validación de códigos y el
 * error R7.4 viven en la Local API, así que REST y Local comparten semántica.
 */

const tables = new Map<string, Record<string, unknown>[]>();
let tick = 0;
const matches = (doc: Record<string, unknown>, where: Where | undefined): boolean =>
	Object.entries(where ?? {}).every(([key, condition]) => {
		if (key === 'and') return (condition as Where[]).every((item) => matches(doc, item));
		if (key === 'or') return (condition as Where[]).some((item) => matches(doc, item));
		if (condition && typeof condition === 'object' && !Array.isArray(condition)) {
			const filters = condition as Record<string, unknown>;
			if (Object.hasOwn(filters, 'equals') && doc[key] !== filters.equals) return false;
			if (Object.hasOwn(filters, 'exists') && (doc[key] !== undefined && doc[key] !== null) !== filters.exists) return false;
			return true;
		}
		return doc[key] === condition;
	});
const adapter = {
	getVersionsTableName: (slug: string, scope: 'collection' | 'global') => `_${scope === 'global' ? 'global_' : ''}${slug}_versions`,
	async createTable() {}, async ensureColumns() {}, async ensureIndexes() {}, async ensureVersionStore() {},
	async tableExists() { return true; },
	async list(name: string, options: ListOptions = {}) {
		let rows = (tables.get(name) ?? []).filter((row) => matches(row, options.where));
		for (const sort of [...(options.sort ?? [])].reverse()) rows = [...rows].sort((a, b) => {
			const av = a[sort.field] instanceof Date ? (a[sort.field] as Date).getTime() : a[sort.field];
			const bv = b[sort.field] instanceof Date ? (b[sort.field] as Date).getTime() : b[sort.field];
			const cmp = av === bv ? 0 : av! > bv! ? 1 : -1;
			return sort.direction === 'desc' ? -cmp : cmp;
		});
		const offset = options.offset ?? 0;
		return rows.slice(offset, options.limit ? offset + options.limit : undefined);
	},
	async get(name: string, id: string | number) { return (tables.get(name) ?? []).find((row) => row.id === id) ?? null; },
	async count(name: string, where?: Where) { return (tables.get(name) ?? []).filter((row) => matches(row, where)).length; },
	async create(name: string, data: Record<string, unknown>) {
		const rows = tables.get(name) ?? [];
		const date = new Date(++tick * 1000);
		const row = { id: `generated-${tick}`, ...data, createdAt: date, updatedAt: date };
		rows.push(row); tables.set(name, rows); return row;
	},
	async update(name: string, id: string | number, data: Record<string, unknown>) {
		const row = (tables.get(name) ?? []).find((doc) => doc.id === id);
		if (!row) return null;
		Object.assign(row, data, { updatedAt: new Date(++tick * 1000) }); return row;
	},
	async delete(name: string, id: string | number) {
		const rows = tables.get(name) ?? []; const index = rows.findIndex((row) => row.id === id);
		return index < 0 ? null : rows.splice(index, 1)[0];
	},
} as unknown as DatabaseAdapter;

const localization = {
	locales: ['en', { code: 'es' }, { code: 'de', fallbackLocale: 'es' }],
	defaultLocale: 'en',
};
const config = {
	name: 'Localization REST test', db: adapter, defaultDepth: 0,
	localization,
	collections: [{
		slug: 'posts',
		labels: { singular: 'Post', plural: 'Posts' },
		fields: [{ name: 'title', type: 'text', localized: true }, { name: 'body', type: 'text' }],
		versions: { maxPerDoc: 10 },
		// REST corre con `overrideAccess: false` y usuario anónimo en el test.
		access: { read: () => true, create: () => true, update: () => true, delete: () => true, readVersions: () => true },
	}],
	globals: [{
		slug: 'site', label: 'Site',
		fields: [{ name: 'tagline', type: 'text', localized: true }],
		versions: { max: 5 },
		access: { read: () => true, update: () => true },
	}],
} as unknown as FlexiCmsConfig;

// La config que ven los handlers: la del alias `@flexicms/config` (helpers) y la
// del singleton del core (`getFlexicms()`/`getCollection`) deben coincidir.
setFlexicmsConfig(config);
setCoreConfig(config);
const flexicms = getFlexicms({ config });
await adapter.create('site', { globalType: 'site', tagline: { en: 'Built with FlexiCMS' } });

const json = async (response: Response): Promise<Record<string, unknown>> =>
	(await response.json()) as Record<string, unknown>;

const routeContext = (url: URL, init: RequestInit = {}, routeParams: Record<string, string> = {}) =>
	({
		params: routeParams,
		url,
		request: new Request(url, init),
		locals: { user: null },
		cookies: { get: () => undefined },
	}) as never;

it('localization REST: ?locale= y ?fallback-locale= en colecciones, globals y versions', async () => {

	// El helper compartido lee ambos params y la Local API valida los códigos.
	assert.deepEqual(localeParamsFromSearchParams(new URLSearchParams('locale=es&fallback-locale=none')), {
		locale: 'es',
		fallbackLocale: 'none',
	});
	assert.deepEqual(localeParamsFromSearchParams(new URLSearchParams('')), {});

	// POST /api/posts?locale=es — crea solo el locale es.
	const created = await json(await collectionRoute.POST(routeContext(
		new URL('http://x/api/posts?locale=es'),
		{ method: 'POST', body: JSON.stringify({ title: 'Hola REST', body: 'cuerpo' }), headers: { 'Content-Type': 'application/json' } },
		{ col: 'posts' },
	)));
	assert.equal(created.message, 'Post successfully created.');
	assert.equal((created.doc as Record<string, unknown>).title, 'Hola REST', 'la respuesta REST llega al locale pedido');
	const postId = String((created.doc as Record<string, unknown>).id);
	assert.deepEqual((await adapter.get('posts', postId))?.title, { es: 'Hola REST' }, 'persiste el mapa por locale');

	// PATCH /api/posts/{id}?locale=en — añade en sin pisar es.
	const patched = await json(await collectionIdRoute.PATCH(routeContext(
		new URL(`http://x/api/posts/${postId}?locale=en`),
		{ method: 'PATCH', body: JSON.stringify({ title: 'Hello REST' }), headers: { 'Content-Type': 'application/json' } },
		{ col: 'posts', id: postId },
	)));
	assert.equal((patched.doc as Record<string, unknown>).title, 'Hello REST');
	assert.deepEqual((await adapter.get('posts', postId))?.title, { en: 'Hello REST', es: 'Hola REST' });

	// GET /api/posts?locale=de — fallback declarado (de→es) sobre listados.
	const listed = await json(await collectionRoute.GET(routeContext(new URL('http://x/api/posts?locale=de'), {}, { col: 'posts' })));
	assert.equal(((listed.docs as Record<string, unknown>[])[0])?.title, 'Hola REST');
	// GET con fallback-locale=none — sin relleno.
	const listedNone = await json(await collectionRoute.GET(routeContext(
		new URL('http://x/api/posts?locale=de&fallback-locale=none'), {}, { col: 'posts' },
	)));
	assert.equal(((listedNone.docs as Record<string, unknown>[])[0])?.title, undefined, 'fallback-locale=none deshabilita el relleno');

	// GET /api/posts/{id}?locale=all — objeto por locale completo (R7.3).
	const byIdAll = await json(await collectionIdRoute.GET(routeContext(
		new URL(`http://x/api/posts/${postId}?locale=*`), {}, { col: 'posts', id: postId },
	)));
	assert.deepEqual(byIdAll.title, { en: 'Hello REST', es: 'Hola REST' }, "'*' equivale a 'all'");

	// Locale inválido → 400 desde la Local API (misma semántica que Local).
	const invalid = await collectionIdRoute.GET(routeContext(
		new URL(`http://x/api/posts/${postId}?locale=fr`), {}, { col: 'posts', id: postId },
	));
	assert.equal(invalid.status, 400, 'locale desconocido responde 400');

	// GET /api/globals/site?locale=es&fallback-locale=none — globals con fallback deshabilitado.
	const globalEs = await json(await globalRoute.GET(routeContext(
		new URL('http://x/api/globals/site?locale=es&fallback-locale=none'), {}, { global: 'site' },
	)));
	assert.equal(globalEs.tagline, undefined, 'es sin valor y sin fallback → vacío');
	const globalDe = await json(await globalRoute.GET(routeContext(
		new URL('http://x/api/globals/site?locale=de'), {}, { global: 'site' },
	)));
	assert.equal(globalDe.tagline, 'Built with FlexiCMS', 'de→es→en... cae al defaultLocale cuando es no tiene valor');
	// POST /api/globals/site?locale=es — escribe el locale es.
	const globalPosted = await json(await globalRoute.POST(routeContext(
		new URL('http://x/api/globals/site?locale=es'),
		{ method: 'POST', body: JSON.stringify({ tagline: 'Hecho con FlexiCMS' }), headers: { 'Content-Type': 'application/json' } },
		{ global: 'site' },
	)));
	assert.equal(globalPosted.tagline, 'Hecho con FlexiCMS');
	assert.deepEqual((await adapter.list('site', { where: { globalType: { equals: 'site' } }, limit: 1 }))[0]?.tagline, { en: 'Built with FlexiCMS', es: 'Hecho con FlexiCMS' });

	// Versions: los snapshots se presentan al locale pedido (R7.2 incluye versions).
	const versions = await json(await versionsRoute.GET(routeContext(
		new URL('http://x/api/posts/versions?locale=es&limit=10'), {}, { col: 'posts' },
	)));
	const versionDocs = versions.docs as Record<string, unknown>[];
	assert.ok(versionDocs.length >= 1, 'create guardó snapshot de versión vía REST');
	assert.equal((versionDocs[0]?.version as Record<string, unknown>)?.title, 'Hola REST', 'el snapshot (en+es) se resuelve al locale pedido');
});

it('localization REST: R7.4 — locale sin localization responde 400', async () => {
	const noL10n = {
		name: 'No localization REST', db: adapter, defaultDepth: 0,
		collections: [{ slug: 'plain', labels: { singular: 'Plain', plural: 'Plain' }, fields: [{ name: 'title', type: 'text' }] }],
	} as unknown as FlexiCmsConfig;
	setFlexicmsConfig(noL10n);
	setCoreConfig(noL10n);
	getFlexicms({ config: noL10n });
	await adapter.create('plain', { id: 'p1', title: 'x' });

	const response = await collectionRoute.GET(routeContext(new URL('http://x/api/plain?locale=es'), {}, { col: 'plain' }));
	assert.equal(response.status, 400, 'R7.4: no se ignora en silencio');
	const body = await json(response);
	const messages = (Array.isArray(body.errors) ? body.errors : [])
		.map((item) => String((item as { message?: string }).message ?? ''));
	assert.ok(
		messages.some((message) => message.includes('localization')),
		'el error identifica la opción que falta',
	);
});
