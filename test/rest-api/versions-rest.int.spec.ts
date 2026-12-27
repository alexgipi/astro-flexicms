import { describe, expect, it } from 'vitest';
import assert from 'node:assert/strict';
import type { DatabaseAdapter, ListOptions, Where } from '@flexicms/db';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { setFlexicmsConfig as setCoreConfig } from '@flexicms/core/collections';
import { getFlexicms } from '@flexicms/core/local-api/instance';
import { setFlexicmsConfig } from '@flexicms/config';
import * as collectionRoute from '../../packages/astro/src/pages/api/[col].ts';
import * as collectionIdRoute from '../../packages/astro/src/pages/api/[col]/[id].ts';
import * as collectionVersionsRoute from '../../packages/astro/src/pages/api/[col]/versions.ts';
import * as collectionVersionIdRoute from '../../packages/astro/src/pages/api/[col]/versions/[id].ts';
import * as globalRoute from '../../packages/astro/src/pages/api/globals/[global].ts';
import * as globalVersionsRoute from '../../packages/astro/src/pages/api/globals/[global]/versions.ts';
import * as globalVersionIdRoute from '../../packages/astro/src/pages/api/globals/[global]/versions/[id].ts';

/**
 * versions/local-api/rest-api: E2E HTTP de Versions, Drafts y Autosave.
 * Invoca los handlers REST reales con la config inyectada (mismo patrón que
 * localization-rest.int.spec.ts) y compara la respuesta con la Local API.
 */

const tables = new Map<string, Record<string, unknown>[]>();
let tick = 0;

const matches = (doc: Record<string, unknown>, where: Where | undefined): boolean =>
	Object.entries(where ?? {}).every(([key, condition]) => {
		if (key === 'and') return (condition as Where[]).every((item) => matches(doc, item));
		if (key === 'or') return (condition as Where[]).some((item) => matches(doc, item));
		if (condition && typeof condition === 'object' && !Array.isArray(condition)) {
			const filters = condition as Record<string, unknown>;
			const value = doc[key];
			if (Object.hasOwn(filters, 'equals') && value !== filters.equals) return false;
			if (Object.hasOwn(filters, 'not_equals') && value === filters.not_equals) return false;
			if (Object.hasOwn(filters, 'exists') && (value !== undefined && value !== null) !== filters.exists) return false;
			if (Object.hasOwn(filters, 'in') && !(filters.in as unknown[]).includes(value)) return false;
			if (Object.hasOwn(filters, 'not_in') && (filters.not_in as unknown[]).includes(value)) return false;
			if (Object.hasOwn(filters, 'contains') && !Array.isArray(value)) return String(value ?? '').includes(String(filters.contains));
			return true;
		}
		return doc[key] === condition;
	});

const adapter = {
	getVersionsTableName: (slug: string, scope: 'collection' | 'global') =>
		`_${scope === 'global' ? 'global_' : ''}${slug}_versions`,
	async createTable() {},
	async ensureColumns() {},
	async ensureIndexes() {},
	async ensureVersionStore() {},
	async tableExists() { return true; },
	async list(name: string, options: ListOptions = {}) {
		let rows = (tables.get(name) ?? []).filter((row) => matches(row, options.where));
		for (const sort of [...(options.sort ?? [])].reverse()) {
			rows = [...rows].sort((a, b) => {
				const av = a[sort.field] instanceof Date ? (a[sort.field] as Date).getTime() : a[sort.field];
				const bv = b[sort.field] instanceof Date ? (b[sort.field] as Date).getTime() : b[sort.field];
				const cmp = av === bv ? 0 : av! > bv! ? 1 : -1;
				return sort.direction === 'desc' ? -cmp : cmp;
			});
		}
		const offset = options.offset ?? 0;
		return rows.slice(offset, options.limit ? offset + options.limit : undefined);
	},
	async get(name: string, id: string | number) {
		return (tables.get(name) ?? []).find((row) => row.id === id) ?? null;
	},
	async count(name: string, where?: Where) {
		return (tables.get(name) ?? []).filter((row) => matches(row, where)).length;
	},
	async create(name: string, data: Record<string, unknown>) {
		const rows = tables.get(name) ?? [];
		const date = new Date(++tick * 1000);
		const row = { id: `generated-${tick}`, ...data, createdAt: date, updatedAt: date };
		rows.push(row);
		tables.set(name, rows);
		return row;
	},
	async update(name: string, id: string | number, data: Record<string, unknown>) {
		const row = (tables.get(name) ?? []).find((doc) => doc.id === id);
		if (!row) return null;
		Object.assign(row, data, { updatedAt: new Date(++tick * 1000) });
		return row;
	},
	async delete(name: string, id: string | number) {
		const rows = tables.get(name) ?? [];
		const index = rows.findIndex((row) => row.id === id);
		return index < 0 ? null : rows.splice(index, 1)[0];
	},
} as unknown as DatabaseAdapter;

const openAccess = {
	read: () => true,
	create: () => true,
	update: () => true,
	delete: () => true,
	readVersions: () => true,
};

const config = {
	name: 'Versions REST test',
	db: adapter,
	defaultDepth: 0,
	collections: [
		{
			slug: 'articles',
			labels: { singular: 'Article', plural: 'Articles' },
			fields: [
				{ name: 'title', type: 'text' },
				{ name: 'body', type: 'text' },
			],
			versions: { maxPerDoc: 10, drafts: { autosave: { interval: 800 } } },
			access: openAccess,
		},
		{
			slug: 'strict',
			labels: { singular: 'Strict', plural: 'Strict' },
			fields: [{ name: 'title', type: 'text', required: true }],
			versions: { drafts: { validate: true, autosave: true } },
			access: openAccess,
		},
		{
			slug: 'restricted',
			labels: { singular: 'Restricted', plural: 'Restricted' },
			fields: [{ name: 'title', type: 'text' }],
			versions: { drafts: true },
			access: { ...openAccess, readVersions: () => false },
		},
		{
			slug: 'locked',
			labels: { singular: 'Locked', plural: 'Locked' },
			fields: [{ name: 'title', type: 'text' }],
			versions: { drafts: true },
			access: { ...openAccess, update: () => false },
		},
		{
			slug: 'plain',
			labels: { singular: 'Plain', plural: 'Plain' },
			fields: [{ name: 'title', type: 'text' }],
			access: openAccess,
		},
	],
	globals: [
		{
			slug: 'settings',
			label: 'Settings',
			fields: [{ name: 'tagline', type: 'text' }],
			versions: { max: 10, drafts: { autosave: true } },
			access: { read: () => true, update: () => true, readVersions: () => true },
		},
		{
			slug: 'restricted_global',
			label: 'Restricted global',
			fields: [{ name: 'tagline', type: 'text' }],
			versions: { drafts: true },
			access: { read: () => true, update: () => true, readVersions: () => false },
		},
	],
} as unknown as FlexiCmsConfig;

setFlexicmsConfig(config);
setCoreConfig(config);
const flexicms = getFlexicms({ config });

// Seed que no pasa por REST (documento bloqueado para update y una versión).
await adapter.create('locked', { id: 'locked-doc', title: 'Locked original', _status: 'published' });
await adapter.create('_locked_versions', {
	id: 'locked-version',
	parent: 'locked-doc',
	version: { id: 'locked-doc', title: 'Locked snapshot', _status: 'published' },
	autosave: false,
});
await adapter.create('_restricted_global_versions', {
	id: 'restricted-global-version',
	version: { tagline: 'Hidden global', _status: 'published' },
	autosave: false,
});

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

const postJson = (url: URL, body: Record<string, unknown>, params: Record<string, string>, headers: Record<string, string> = {}) =>
	routeContext(url, {
		method: 'POST',
		body: JSON.stringify(body),
		headers: { 'Content-Type': 'application/json', ...headers },
	}, params);

const patchJson = (url: URL, body: Record<string, unknown>, params: Record<string, string>, headers: Record<string, string> = {}) =>
	routeContext(url, {
		method: 'PATCH',
		body: JSON.stringify(body),
		headers: { 'Content-Type': 'application/json', ...headers },
	}, params);

describe('Versions/Drafts por HTTP (REST ↔ Local API)', () => {
	it('ciclo de colección: draft, publish, autosave con revisión monotónica, listado, detalle y restore', async () => {
		// POST draft crea la versión de trabajo.
		const createdResponse = await collectionRoute.POST(postJson(
			new URL('http://x/api/articles?draft=true'),
			{ title: 'Primer borrador', body: 'v1' },
			{ col: 'articles' },
		));
		expect(createdResponse.status).toBe(201);
		const created = await json(createdResponse);
		expect(created.message).toBe('Article successfully created.');
		const initial = created.doc as Record<string, unknown>;
		expect(initial._status).toBe('draft');
		const id = String(initial.id);

		// Publicar desde el draft.
		const publishedResponse = await collectionIdRoute.PATCH(patchJson(
			new URL(`http://x/api/articles/${id}?draft=true`),
			{ title: 'Publicado', _status: 'published' },
			{ col: 'articles', id },
		));
		expect(publishedResponse.status).toBe(200);
		expect((await json(publishedResponse)).doc).toMatchObject({ title: 'Publicado', _status: 'published' });

		// Una edición draft no pisa la publicación.
		const draftResponse = await collectionIdRoute.PATCH(patchJson(
			new URL(`http://x/api/articles/${id}?draft=true`),
			{ title: 'Borrador dos' },
			{ col: 'articles', id },
		));
		expect(draftResponse.status).toBe(200);
		expect(((await json(draftResponse)).doc as Record<string, unknown>).title).toBe('Borrador dos');
		const draftRead = await json(await collectionIdRoute.GET(routeContext(
			new URL(`http://x/api/articles/${id}?draft=true`),
			{},
			{ col: 'articles', id },
		)));
		expect(draftRead.title).toBe('Borrador dos');
		const publishedRead = await json(await collectionIdRoute.GET(routeContext(
			new URL(`http://x/api/articles/${id}`),
			{},
			{ col: 'articles', id },
		)));
		expect(publishedRead.title).toBe('Publicado');

		// El listado draft=true lee el snapshot activo; sin draft conserva la fila pública.
		const draftList = await json(await collectionRoute.GET(routeContext(
			new URL('http://x/api/articles?draft=true&limit=10&depth=0'),
			{},
			{ col: 'articles' },
		)));
		expect((draftList.docs as Record<string, unknown>[]).find((doc) => doc.id === id)?.title).toBe('Borrador dos');
		const publicList = await json(await collectionRoute.GET(routeContext(
			new URL('http://x/api/articles?limit=10&depth=0'),
			{},
			{ col: 'articles' },
		)));
		expect((publicList.docs as Record<string, unknown>[]).find((doc) => doc.id === id)?.title).toBe('Publicado');

		// Autosave reutiliza un único snapshot y descarta revisiones fuera de orden.
		const autosaveResponse = await collectionIdRoute.PATCH(patchJson(
			new URL(`http://x/api/articles/${id}?draft=true&autosave=true`),
			{ title: 'Autosave vigente' },
			{ col: 'articles', id },
			{ 'X-FlexiCMS-Autosave-Revision': '200' },
		));
		expect(autosaveResponse.status).toBe(200);
		expect(((await json(autosaveResponse)).doc as Record<string, unknown>).title).toBe('Autosave vigente');
		const staleResponse = await collectionIdRoute.PATCH(patchJson(
			new URL(`http://x/api/articles/${id}?draft=true&autosave=true`),
			{ title: 'Autosave obsoleto' },
			{ col: 'articles', id },
			{ 'X-FlexiCMS-Autosave-Revision': '100' },
		));
		expect(staleResponse.status).toBe(200);
		expect(((await json(staleResponse)).doc as Record<string, unknown>).title).toBe('Autosave vigente');

		// Listado HTTP de versiones con paginación y filtro where.
		const versionsResponse = await collectionVersionsRoute.GET(routeContext(
			new URL(`http://x/api/articles/versions?where[parent][equals]=${id}&limit=2&page=1&sort=-updatedAt&depth=0`),
			{},
			{ col: 'articles' },
		));
		expect(versionsResponse.status).toBe(200);
		const versions = await json(versionsResponse);
		expect(versions.limit).toBe(2);
		expect(versions.page).toBe(1);
		expect(Number(versions.totalDocs)).toBeGreaterThanOrEqual(3);
		expect((versions.docs as Record<string, unknown>[]).length).toBe(2);
		expect((versions.docs as Record<string, unknown>[]).every((doc) => doc.parent === id)).toBe(true);

		// Paridad con Local API: mismo listado y mismos IDs.
		const localVersions = await flexicms.findVersions({
			collection: 'articles',
			where: { parent: { equals: id } },
			limit: 2,
			page: 1,
			sort: [{ field: 'updatedAt', direction: 'desc' }],
			overrideAccess: false,
		});
		expect((versions.docs as Record<string, unknown>[]).map((doc) => doc.id)).toEqual(
			localVersions.docs.map((doc) => doc.id),
		);

		const allVersions = await flexicms.findVersions({
			collection: 'articles',
			where: { parent: { equals: id } },
			limit: 50,
			overrideAccess: false,
		});
		const autosaveVersions = allVersions.docs.filter((doc) => doc.autosave === true);
		expect(autosaveVersions).toHaveLength(1);
		expect((autosaveVersions[0]?.version as Record<string, unknown>).title).toBe('Autosave vigente');
		const publishedVersion = allVersions.docs.find(
			(doc) => !doc.autosave && (doc.version as Record<string, unknown>).title === 'Publicado',
		);
		assert.ok(publishedVersion, 'existe la versión publicada');

		// Detalle HTTP por ID de versión.
		const versionByIdResponse = await collectionVersionIdRoute.GET(routeContext(
			new URL(`http://x/api/articles/versions/${String(publishedVersion.id)}?depth=0`),
			{},
			{ col: 'articles', id: String(publishedVersion.id) },
		));
		expect(versionByIdResponse.status).toBe(200);
		const versionById = await json(versionByIdResponse);
		expect(versionById.id).toBe(publishedVersion.id);
		expect((versionById.version as Record<string, unknown>).title).toBe('Publicado');

		// Restore HTTP: restaura el snapshot y devuelve el documento resultante.
		const restoreResponse = await collectionVersionIdRoute.POST(routeContext(
			new URL(`http://x/api/articles/versions/${String(publishedVersion.id)}`),
			{ method: 'POST' },
			{ col: 'articles', id: String(publishedVersion.id) },
		));
		expect(restoreResponse.status).toBe(200);
		const restored = await json(restoreResponse);
		expect(restored.message).toBe('Version restored successfully.');
		expect((restored.doc as Record<string, unknown>).title).toBe('Publicado');
	});

	it('globals: draft, versiones paginadas, detalle y restore por HTTP', async () => {
		const createdResponse = await globalRoute.POST(postJson(
			new URL('http://x/api/globals/settings?draft=true'),
			{ tagline: 'Global borrador' },
			{ global: 'settings' },
		));
		expect(createdResponse.status).toBe(200);
		expect((await json(createdResponse)).tagline).toBe('Global borrador');

		const publishedResponse = await globalRoute.POST(postJson(
			new URL('http://x/api/globals/settings?draft=true'),
			{ tagline: 'Global publicado', _status: 'published' },
			{ global: 'settings' },
		));
		expect(publishedResponse.status).toBe(200);
		expect((await json(publishedResponse)).tagline).toBe('Global publicado');

		const draftResponse = await globalRoute.POST(postJson(
			new URL('http://x/api/globals/settings?draft=true'),
			{ tagline: 'Global draft dos' },
			{ global: 'settings' },
		));
		expect(draftResponse.status).toBe(200);
		const draftRead = await json(await globalRoute.GET(routeContext(
			new URL('http://x/api/globals/settings?draft=true'),
			{},
			{ global: 'settings' },
		)));
		expect(draftRead.tagline).toBe('Global draft dos');

		const versionsResponse = await globalVersionsRoute.GET(routeContext(
			new URL('http://x/api/globals/settings/versions?limit=2&page=1&depth=0'),
			{},
			{ global: 'settings' },
		));
		expect(versionsResponse.status).toBe(200);
		const versions = await json(versionsResponse);
		expect(versions.limit).toBe(2);
		expect(Number(versions.totalDocs)).toBeGreaterThanOrEqual(2);
		const docs = versions.docs as Record<string, unknown>[];
		expect(docs.length).toBe(2);
		expect(docs.every((doc) => !('parent' in doc))).toBe(true);

		const localVersions = await flexicms.findGlobalVersions({
			slug: 'settings',
			limit: 2,
			page: 1,
			depth: 0,
			overrideAccess: false,
		});
		expect(docs.map((doc) => doc.id)).toEqual(localVersions.docs.map((doc) => doc.id));

		const published = docs.find(
			(doc) => !doc.autosave && (doc.version as Record<string, unknown>).tagline === 'Global publicado',
		);
		assert.ok(published, 'existe la versión publicada del global');
		const byIdResponse = await globalVersionIdRoute.GET(routeContext(
			new URL(`http://x/api/globals/settings/versions/${String(published.id)}?depth=0`),
			{},
			{ global: 'settings', id: String(published.id) },
		));
		expect(byIdResponse.status).toBe(200);
		expect(((await json(byIdResponse)).version as Record<string, unknown>).tagline).toBe('Global publicado');

		const restoreResponse = await globalVersionIdRoute.POST(routeContext(
			new URL(`http://x/api/globals/settings/versions/${String(published.id)}`),
			{ method: 'POST' },
			{ global: 'settings', id: String(published.id) },
		));
		expect(restoreResponse.status).toBe(200);
		const restored = await json(restoreResponse);
		expect(restored.message).toBe('Version restored successfully.');
		expect((restored.doc as Record<string, unknown>).tagline).toBe('Global publicado');
	});

	it('errores HTTP: query inválida, colección/global desconocidos, sin Versions y access', async () => {
		for (const query of ['limit=0', 'page=0', 'depth=-1', 'trash=maybe']) {
			const response = await collectionVersionsRoute.GET(routeContext(
				new URL(`http://x/api/articles/versions?${query}`),
				{},
				{ col: 'articles' },
			));
			expect(response.status, query).toBe(400);
			const body = await json(response);
			expect(Array.isArray(body.errors)).toBe(true);
		}
		const globalInvalid = await globalVersionsRoute.GET(routeContext(
			new URL('http://x/api/globals/settings/versions?limit=0'),
			{},
			{ global: 'settings' },
		));
		expect(globalInvalid.status).toBe(400);

		expect((await collectionVersionsRoute.GET(routeContext(
			new URL('http://x/api/unknown/versions'),
			{},
			{ col: 'unknown' },
		))).status).toBe(404);
		expect((await globalVersionsRoute.GET(routeContext(
			new URL('http://x/api/globals/unknown/versions'),
			{},
			{ global: 'unknown' },
		))).status).toBe(404);

		const noVersions = await collectionVersionsRoute.GET(routeContext(
			new URL('http://x/api/plain/versions'),
			{},
			{ col: 'plain' },
		));
		expect(noVersions.status).toBe(400);
		expect(JSON.stringify(await json(noVersions))).toContain("Versions is not enabled for 'plain'");

		expect((await collectionVersionsRoute.GET(routeContext(
			new URL('http://x/api/restricted/versions'),
			{},
			{ col: 'restricted' },
		))).status).toBe(403);
		expect((await globalVersionsRoute.GET(routeContext(
			new URL('http://x/api/globals/restricted_global/versions'),
			{},
			{ global: 'restricted_global' },
		))).status).toBe(403);

		// Restore requiere además update: el snapshot se lee pero no se restaura.
		expect((await collectionVersionsRoute.GET(routeContext(
			new URL('http://x/api/locked/versions'),
			{},
			{ col: 'locked' },
		))).status).toBe(200);
		const forbiddenRestore = await collectionVersionIdRoute.POST(routeContext(
			new URL('http://x/api/locked/versions/locked-version'),
			{ method: 'POST' },
			{ col: 'locked', id: 'locked-version' },
		));
		expect(forbiddenRestore.status).toBe(403);
		expect((await adapter.get('locked', 'locked-doc'))?.title).toBe('Locked original');

		// Revisión de autosave mal formada o sin autosave=true → 400.
		const badHeader = await collectionIdRoute.PATCH(patchJson(
			new URL('http://x/api/articles/does-not-matter?draft=true&autosave=true'),
			{ title: 'x' },
			{ col: 'articles', id: 'does-not-matter' },
			{ 'X-FlexiCMS-Autosave-Revision': 'not-a-number' },
		));
		expect(badHeader.status).toBe(400);
		const headerWithoutAutosave = await collectionIdRoute.PATCH(patchJson(
			new URL('http://x/api/articles/does-not-matter?draft=true'),
			{ title: 'x' },
			{ col: 'articles', id: 'does-not-matter' },
			{ 'X-FlexiCMS-Autosave-Revision': '10' },
		));
		expect(headerWithoutAutosave.status).toBe(400);
	});

	it('drafts.validate aplica en guardados explícitos REST pero nunca en autosave', async () => {
		const rejected = await collectionRoute.POST(postJson(
			new URL('http://x/api/strict?draft=true'),
			{},
			{ col: 'strict' },
		));
		expect(rejected.status).toBe(400);
		const rejectedBody = await json(rejected);
		expect(Array.isArray(rejectedBody.errors)).toBe(true);

		const created = await collectionRoute.POST(postJson(
			new URL('http://x/api/strict?draft=true'),
			{ title: 'Válido' },
			{ col: 'strict' },
		));
		expect(created.status).toBe(201);
		const id = String((((await json(created)).doc) as Record<string, unknown>).id);
		const autosave = await collectionIdRoute.PATCH(patchJson(
			new URL(`http://x/api/strict/${id}?draft=true&autosave=true`),
			{ title: '' },
			{ col: 'strict', id },
		));
		expect(autosave.status).toBe(200);
		expect(((await json(autosave)).doc as Record<string, unknown>)._status).toBe('draft');
		const explicit = await collectionIdRoute.PATCH(patchJson(
			new URL(`http://x/api/strict/${id}?draft=true`),
			{ title: '' },
			{ col: 'strict', id },
		));
		expect(explicit.status).toBe(400);
	});
});
