import { it } from 'vitest';
import assert from 'node:assert/strict';
import type { DatabaseAdapter, ListOptions, Where } from '@flexicms/db';
import { createFlexicms } from '@flexicms/core/local-api/instance';
import { isPublishedForLocale, isStatusLocalized } from '@flexicms/core/versions/status';
import { resolveLocaleContext } from '@flexicms/core/localization/resolve';
import {
	adminDocumentStatus,
	adminVersionStatusLabels,
	currentDraftVersionID,
} from '@flexicms/core/versions/admin-state';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';

/**
 * localization/spec F4 (R6) — `_status` localizado automático:
 *
 * - R6.1/R6.3: se localiza solo con `localization` + drafts + un campo
 *   `localized`; sin `localization` o sin campos localizados queda string.
 * - R6.2: `status` persiste y se devuelve como objeto por locale.
 * - R6.4: publish/unpublish acotados al locale de la operación.
 * - R6.5/R6.6: `publishAllLocales`/`unpublishAllLocales` y `locale: 'all'` +
 *   `_status` fijan todos los locales.
 * - R6.8: mismos parámetros en globals.
 * - Snapshots de versión que preservan el mapa de status por locale completo.
 * - V4.4 (regresión): el guardado draft/autosave con `_status: 'draft'` no pisa
 *   la fila base publicada del locale activo, en colecciones y globals.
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

const config = {
	name: 'Localization status test', db: adapter, defaultDepth: 0,
	localization: {
		locales: ['en', { code: 'es' }, { code: 'de' }],
		defaultLocale: 'en',
	},
	collections: [{
		// R6.1: drafts + campo localized → _status localizado automáticamente.
		slug: 'pages', labels: { singular: 'Page', plural: 'Pages' },
		fields: [{ name: 'title', type: 'text', localized: true }],
		versions: { maxPerDoc: 10, drafts: { autosave: { interval: 800 } } },
	}, {
		// R6.3: drafts sin campos localized → _status string aunque haya
		// localization en la config raíz.
		slug: 'notes', labels: { singular: 'Note', plural: 'Notes' },
		fields: [{ name: 'body', type: 'text' }],
		versions: { maxPerDoc: 10, drafts: true },
	}],
	globals: [{
		slug: 'site', label: 'Site',
		fields: [{ name: 'tagline', type: 'text', localized: true }],
		versions: { max: 10, drafts: { autosave: true } },
	}],
} as unknown as FlexiCmsConfig;
const flexicms = createFlexicms(config, true);
await adapter.create('site', { globalType: 'site', tagline: { en: 'Built with FlexiCMS' }, _status: { en: 'draft' } });

it('localization F4: _status localizado automático (R6.1–R6.3)', async () => {
	// R6.1 — detección automática, sin opción de config.
	assert.equal(isStatusLocalized(
		{ slug: 'pages', labels: { singular: 'P', plural: 'P' }, fields: [{ name: 'title', type: 'text', localized: true }], versions: { drafts: true } } as never,
		'collection', config,
	), true, 'localization + drafts + campo localized localiza el _status');
	assert.equal(isStatusLocalized(
		{ slug: 'notes', labels: { singular: 'N', plural: 'N' }, fields: [{ name: 'body', type: 'text' }], versions: { drafts: true } } as never,
		'collection', config,
	), false, 'sin campos localized el _status no se localiza (R6.3)');

	// R6.2 — create en draft persiste el status como objeto por locale.
	const created = await flexicms.create({ collection: 'pages', data: { title: 'Home' } });
	assert.equal(created._status, 'draft', 'la respuesta devuelve el status del locale activo');
	const rawCreated = await adapter.get('pages', created.id as string);
	assert.ok(rawCreated?._status && typeof rawCreated._status === 'object', 'R6.2: el status crudo es un objeto por locale');
	assert.deepEqual(rawCreated?._status, { en: 'draft' }, 'el draft inicial se guarda bajo el defaultLocale');

	// R6.3 — la colección sin campos localized guarda un string.
	const note = await flexicms.create({ collection: 'notes', data: { body: 'x' } });
	const rawNote = await adapter.get('notes', note.id as string);
	assert.equal(rawNote?._status, 'draft', 'R6.3: sin campos localized el status es un string único');
});

it('localization F4: publish/unpublish por locale (R6.4)', async () => {
	const doc = await flexicms.create({ collection: 'pages', data: { title: 'Post' } });
	const id = doc.id as string;

	// R6.4 — publicar en es no toca en/de.
	await flexicms.update({
		collection: 'pages', id, locale: 'es', draft: true,
		data: { _status: 'published' },
	});
	let raw = await adapter.get('pages', id);
	assert.deepEqual(raw?._status, { en: 'draft', es: 'published' }, 'publicar acota el status al locale de la operación');

	// La lectura devuelve el status del locale activo (R6.2 + fallback).
	assert.equal((await flexicms.findByID({ collection: 'pages', id, locale: 'es' }))?._status, 'published');
	assert.equal((await flexicms.findByID({ collection: 'pages', id, locale: 'en' }))?._status, 'draft');
	assert.equal((await flexicms.findByID({ collection: 'pages', id, locale: 'de' }))?._status, 'draft', 'de cae por fallback a en');

	// Unpublish por locale tampoco toca los demás (V4.10: sin modo draft; con
	// `draft: true`, `_status: 'draft'` es el default del borrador, no una
	// despublicación).
	await flexicms.update({
		collection: 'pages', id, locale: 'es',
		data: { _status: 'draft' },
	});
	raw = await adapter.get('pages', id);
	assert.deepEqual(raw?._status, { en: 'draft', es: 'draft' }, 'despublicar acota el status al locale de la operación');

	// R6.3 — en la colección no localizada, publish/unpublish tocan el documento completo.
	const note = await flexicms.create({ collection: 'notes', data: { body: 'y' } });
	await flexicms.update({ collection: 'notes', id: note.id as string, draft: true, data: { _status: 'published' } });
	assert.equal((await adapter.get('notes', note.id as string))?._status, 'published');
});

it('localization F4: publishAllLocales/unpublishAllLocales y locale all (R6.5, R6.6)', async () => {
	const doc = await flexicms.create({ collection: 'pages', locale: 'es', data: { title: 'All' } });
	const id = doc.id as string;

	// R6.5 — publishAllLocales fija todos los locales con independencia del activo.
	await flexicms.update({
		collection: 'pages', id, locale: 'es', draft: true, publishAllLocales: true,
		data: { _status: 'published' },
	});
	let raw = await adapter.get('pages', id);
	assert.deepEqual(raw?._status, { en: 'published', es: 'published', de: 'published' }, 'publishAllLocales fija el mapa completo');
	// La lectura `draft: true` + `locale: 'all'` (la que usa el Admin para el
	// select de status) también refleja el mapa completo publicado.
	const draftAll = await flexicms.findByID({ collection: 'pages', id, draft: true, locale: 'all' });
	assert.deepEqual(
		(draftAll as Record<string, unknown> | null)?._status,
		{ en: 'published', es: 'published', de: 'published' },
		'la lectura draft=all ve todos los locales publicados',
	);

	// unpublishAllLocales.
	await flexicms.update({
		collection: 'pages', id, locale: 'en', draft: true, unpublishAllLocales: true,
		data: { _status: 'draft' },
	});
	raw = await adapter.get('pages', id);
	assert.deepEqual(raw?._status, { en: 'draft', es: 'draft', de: 'draft' }, 'unpublishAllLocales fija el mapa completo');

	// R6.6 — `locale: 'all'` + `_status` equivale a publishAllLocales.
	await flexicms.update({
		collection: 'pages', id, locale: 'all', draft: true,
		data: { _status: 'published' },
	});
	raw = await adapter.get('pages', id);
	assert.deepEqual(raw?._status, { en: 'published', es: 'published', de: 'published' }, "locale 'all' publica todos los locales");

	await flexicms.update({
		collection: 'pages', id, locale: '*', draft: true,
		data: { _status: 'draft' },
	});
	raw = await adapter.get('pages', id);
	assert.deepEqual(raw?._status, { en: 'draft', es: 'draft', de: 'draft' }, "locale '*' despublica todos los locales");

	// R6.7 — publishAllLocales sin efecto con el _status no localizado.
	const note = await flexicms.create({ collection: 'notes', data: { body: 'z' } });
	await flexicms.update({
		collection: 'notes', id: note.id as string, draft: true, publishAllLocales: true,
		data: { _status: 'published' },
	});
	assert.equal((await adapter.get('notes', note.id as string))?._status, 'published', 'el publish normal aplica; el status sigue siendo string');
});

it('localization F4: draft/autosave no despublica el locale activo (V4.4)', async () => {
	const doc = await flexicms.create({ collection: 'pages', data: { title: 'Live' } });
	const id = doc.id as string;
	await flexicms.update({ collection: 'pages', id, locale: 'en', draft: true, data: { _status: 'published' } });
	await flexicms.update({ collection: 'pages', id, locale: 'es', draft: true, data: { _status: 'published' } });
	assert.deepEqual(
		(await adapter.get('pages', id))?._status,
		{ en: 'published', es: 'published' },
		'setup: en y es publicados',
	);

	// El autosave del Admin lleva `_status: 'draft'` (default del borrador): no
	// debe pisar la fila base publicada del locale activo (V4.4).
	await flexicms.update({
		collection: 'pages', id, locale: 'en', draft: true, autosave: true,
		data: { title: 'Live (edited)', _status: 'draft' },
	});
	let raw = await adapter.get('pages', id);
	assert.deepEqual(raw?._status, { en: 'published', es: 'published' }, 'el autosave no despublica la fila base');
	assert.deepEqual(raw?.title, { en: 'Live' }, 'la fila base conserva el contenido publicado');

	// La lectura draft refleja la edición (Changed) sin alterar la publicación.
	const draftView = await flexicms.findByID({ collection: 'pages', id, draft: true, locale: 'en' });
	assert.equal(draftView?.title, 'Live (edited)');
	assert.equal(draftView?._status, 'draft');

	// Un guardado draft manual (Save as draft) tampoco despublica.
	await flexicms.update({
		collection: 'pages', id, locale: 'es', draft: true,
		data: { title: 'Live (es edit)', _status: 'draft' },
	});
	raw = await adapter.get('pages', id);
	assert.deepEqual(raw?._status, { en: 'published', es: 'published' }, 'el guardado draft no despublica la fila base');

	// V4.4: el borrador de un documento nunca publicado sigue reflejándose en
	// la fila base para que la búsqueda lo encuentre.
	const fresh = await flexicms.create({ collection: 'pages', data: { title: 'Fresh' } });
	await flexicms.update({
		collection: 'pages', id: fresh.id as string, locale: 'en', draft: true,
		data: { title: 'Fresh (edit)', _status: 'draft' },
	});
	const rawFresh = await adapter.get('pages', fresh.id as string);
	assert.deepEqual(rawFresh?._status, { en: 'draft' }, 'el nunca publicado sigue reflejándose en la fila base');
	assert.deepEqual(rawFresh?.title, { en: 'Fresh (edit)' }, 'el reflejo del nunca publicado persiste el contenido');

	// R6.4/R6.8: globals — el autosave no despublica el locale activo.
	await flexicms.updateGlobal({ slug: 'site', locale: 'en', draft: true, data: { _status: 'published' } });
	await flexicms.updateGlobal({ slug: 'site', locale: 'es', draft: true, data: { _status: 'published' } });
	await flexicms.updateGlobal({
		slug: 'site', locale: 'en', draft: true, autosave: true,
		data: { tagline: 'Fresh tagline', _status: 'draft' },
	});
	const rawGlobal = (await adapter.list('site', { where: { globalType: { equals: 'site' } }, limit: 1 }))[0];
	assert.equal((rawGlobal?._status as Record<string, unknown>).en, 'published', 'el autosave del global no despublica en');
	assert.equal((rawGlobal?._status as Record<string, unknown>).es, 'published', 'el autosave del global no despublica es');
	assert.deepEqual(rawGlobal?.tagline, { en: 'Built with FlexiCMS' }, 'la fila principal del global conserva el contenido publicado');
});

it('localization F4: globals y snapshots de versión (R6.8, snapshots)', async () => {
	// R6.8 — el mismo ciclo por locale en globals.
	await flexicms.updateGlobal({ slug: 'site', locale: 'es', draft: true, data: { _status: 'published' } });
	let rawGlobal = (await adapter.list('site', { where: { globalType: { equals: 'site' } }, limit: 1 }))[0];
	assert.deepEqual(rawGlobal?._status, { en: 'draft', es: 'published' }, 'updateGlobal publica solo el locale de la operación');
	// R6.8 — unpublish por locale también persiste en la fila principal
	// (V4.10: sin modo draft).
	await flexicms.updateGlobal({ slug: 'site', locale: 'es', data: { _status: 'draft' } });
	rawGlobal = (await adapter.list('site', { where: { globalType: { equals: 'site' } }, limit: 1 }))[0];
	assert.deepEqual(rawGlobal?._status, { en: 'draft', es: 'draft' }, 'updateGlobal despublica solo el locale de la operación');

	// R6.5 — publishAllLocales fija todos los locales.
	await flexicms.updateGlobal({ slug: 'site', draft: true, publishAllLocales: true, data: { _status: 'published' } });
	rawGlobal = (await adapter.list('site', { where: { globalType: { equals: 'site' } }, limit: 1 }))[0];
	assert.deepEqual(rawGlobal?._status, { en: 'published', es: 'published', de: 'published' }, 'publishAllLocales en globals fija el mapa completo');

	// Snapshots: la versión conserva el objeto de status por locale completo.
	const page = await flexicms.create({ collection: 'pages', data: { title: 'Snap' } });
	await flexicms.update({
		collection: 'pages', id: page.id as string, locale: 'es', draft: true,
		data: { _status: 'published' },
	});
	const versions = await flexicms.findVersions({
		collection: 'pages', locale: 'all', sort: [{ field: 'createdAt', direction: 'desc' }],
	});
	const snapshot = versions.docs[0]?.version as Record<string, unknown>;
	assert.ok(snapshot && typeof snapshot._status === 'object', 'el snapshot preserva el mapa de status por locale');
	assert.deepEqual(
		(await flexicms.findVersions({ collection: 'pages', locale: 'es', sort: [{ field: 'createdAt', direction: 'desc' }] }))
			.docs[0]?.version?._status,
		'published',
		'findVersions presenta el status del locale pedido',
	);
	assert.deepEqual(
		(await flexicms.findVersions({ collection: 'pages', locale: 'en', sort: [{ field: 'createdAt', direction: 'desc' }] }))
			.docs[0]?.version?._status,
		'draft',
		'el mismo snapshot en en muestra el status de en',
	);
});

it('localization F4: publishAllLocales con locale all promociona el contenido (R6.5, V4.5)', async () => {
	const doc = await flexicms.create({ collection: 'pages', data: { title: 'Old' } });
	const id = doc.id as string;
	await flexicms.update({ collection: 'pages', id, locale: 'en', draft: true, data: { _status: 'published' } });

	// Ediciones draft en cada locale (como el autosave del Admin): la fila
	// publicada no se toca (V4.4).
	await flexicms.update({ collection: 'pages', id, locale: 'en', draft: true, autosave: true, data: { title: 'New en', _status: 'draft' } });
	await flexicms.update({ collection: 'pages', id, locale: 'es', draft: true, autosave: true, data: { title: 'New es', _status: 'draft' } });
	assert.deepEqual((await adapter.get('pages', id))?.title, { en: 'Old' }, 'la fila publicada conserva el contenido previo');

	// El Admin publica todos los locales con los mapas completos (locale: 'all',
	// R7.3): promociona el contenido de cada locale, no solo el `_status`.
	await flexicms.update({
		collection: 'pages', id, locale: 'all', draft: true, publishAllLocales: true,
		data: { title: { en: 'New en', es: 'New es' }, _status: 'published' },
	});
	const main = await adapter.get('pages', id);
	assert.deepEqual(main?.title, { en: 'New en', es: 'New es' }, 'la fila principal promociona el contenido editado de cada locale');
	assert.deepEqual(main?._status, { en: 'published', es: 'published', de: 'published' }, 'y fija el status de todos los locales');
	assert.equal((await flexicms.findByID({ collection: 'pages', id, locale: 'es' }))?.title, 'New es', 'la lectura sin draft refleja el contenido promocionado');
	assert.equal((await flexicms.findByID({ collection: 'pages', id, locale: 'en' }))?.title, 'New en');

	// R6.8: globals — la misma promoción de contenido con locale: 'all'.
	await flexicms.updateGlobal({
		slug: 'site', locale: 'all', draft: true, publishAllLocales: true,
		data: { tagline: { en: 'Tag en', es: 'Tag es' }, _status: 'published' },
	});
	const rawGlobal = (await adapter.list('site', { where: { globalType: { equals: 'site' } }, limit: 1 }))[0];
	assert.equal((rawGlobal?.tagline as Record<string, unknown>).en, 'Tag en', 'el global promociona el contenido de en');
	assert.equal((rawGlobal?.tagline as Record<string, unknown>).es, 'Tag es', 'el global promociona el contenido de es');
	assert.equal((rawGlobal?._status as Record<string, unknown>).en, 'published', 'el global publica en');
	assert.equal((rawGlobal?._status as Record<string, unknown>).es, 'published', 'el global publica es');
});

it('Admin con localization: publish → autosave conserva Currently Published y muestra Changed', async () => {
	const doc = await flexicms.create({ collection: 'pages', data: { title: 'Home' } });
	const id = doc.id as string;
	await flexicms.update({
		collection: 'pages', id, locale: 'all', draft: true, publishAllLocales: true,
		data: { _status: 'published' },
	});
	await flexicms.update({
		collection: 'pages', id, locale: 'en', draft: true, autosave: true,
		data: { title: 'Home (editado)', _status: 'draft' },
	});

	const raw = await adapter.get('pages', id);
	const history = await flexicms.findVersions({
		collection: 'pages', where: { parent: { equals: id } }, locale: 'all',
		sort: [{ field: 'createdAt', direction: 'desc' }],
	});
	const enResolution = resolveLocaleContext(config, { locale: 'en' });
	const published = history.docs.find((version) =>
		!version.autosave && isPublishedForLocale(version.version._status, enResolution));
	const autosave = history.docs.find((version) => version.autosave === true);
	assert.ok(published && autosave, 'setup: versión publicada + autosave posterior');
	assert.ok(published.version._status && typeof published.version._status === 'object',
		'el snapshot publicado conserva el mapa de status por locale');
	// findVersions sin `locale` presenta el status del locale por defecto como
	// string: el helper debe reconocer ambas formas.
	const presented = await flexicms.findVersions({
		collection: 'pages', where: { parent: { equals: id } },
		sort: [{ field: 'createdAt', direction: 'desc' }],
	});
	assert.equal(presented.docs.find((version) => version.id === published.id)?.version._status, 'published');

	// Las vistas Admin resuelven `_status` con el locale activo del cookie, no
	// comparando el mapa contra el string 'published'.
	for (const locale of ['en', 'es']) {
		const resolution = resolveLocaleContext(config, { locale });
		const publishedInLocale = (status: unknown) => isPublishedForLocale(status, resolution);
		assert.equal(publishedInLocale(raw?._status), true, `la fila publicada se reconoce en ${locale}`);
		assert.equal(publishedInLocale(published.version._status), true, `la versión vigente se reconoce en ${locale}`);

		const currentDraftID = currentDraftVersionID(published, autosave);
		assert.equal(currentDraftID, autosave.id, 'el autosave posterior es el draft activo');
		assert.deepEqual(
			adminVersionStatusLabels(published, currentDraftID, published.id, publishedInLocale),
			['Currently Published'],
			'una publicación vigente con cambios draft posteriores sigue siendo Currently Published',
		);
		assert.deepEqual(
			adminVersionStatusLabels(autosave, currentDraftID, published.id, publishedInLocale),
			['Autosave', 'Current Draft'],
		);
		assert.equal(adminDocumentStatus('draft', true), 'Changed', 'el badge del form pasa a Changed');
	}

	// Un locale sin publicar no debe heredar falsamente la publicación de otro.
	const mixed = { en: 'published', es: 'draft' };
	assert.equal(isPublishedForLocale(mixed, resolveLocaleContext(config, { locale: 'en' })), true);
	assert.equal(isPublishedForLocale(mixed, resolveLocaleContext(config, { locale: 'es' })), false);
	assert.equal(isPublishedForLocale('published', null), true, 'sin localization el status sigue siendo un string');
});
