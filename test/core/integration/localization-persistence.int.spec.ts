import { it } from 'vitest';
import assert from 'node:assert/strict';
import type { DatabaseAdapter, ListOptions, Where } from '@flexicms/db';
import { createFlexicms } from '@flexicms/core/local-api/instance';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';

/**
 * localization/spec F2 — persistencia `localized` (R5): round-trip por locale
 * sobre la capa de operaciones con adapter en memoria. Cubre escrituras por
 * locale sin pisar los demás (R7.5), lectura con fallback (R3.2), `locale:
 * 'all'` (R7.3), contenedores localizados y subcampos localizados (R5.4),
 * globals y snapshots de versión que preservan el objeto por locale completo.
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
	name: 'Localization persistence test', db: adapter, defaultDepth: 0,
	localization: {
		locales: ['en', { code: 'es' }, { code: 'de', fallbackLocale: 'es' }],
		defaultLocale: 'en',
	},
	collections: [{
		slug: 'posts',
		labels: { singular: 'Post', plural: 'Posts' },
		fields: [
			{ name: 'title', type: 'text', localized: true },
			{ name: 'body', type: 'textarea' },
			{ name: 'tags', type: 'array', fields: [{ name: 'label', type: 'text', localized: true }] },
			{ name: 'sections', type: 'blocks', localized: true, blocks: [{ slug: 'copy', fields: [{ name: 'content', type: 'text' }] }] },
			{ name: 'meta', type: 'group', localized: true, fields: [{ name: 'seo', type: 'text' }] },
		],
		versions: { maxPerDoc: 10 },
	}],
	globals: [{
		slug: 'site', label: 'Site',
		fields: [{ name: 'tagline', type: 'text', localized: true }],
		versions: { max: 5 },
	}],
} as unknown as FlexiCmsConfig;
const flexicms = createFlexicms(config, true);
await adapter.create('site', { globalType: 'site', tagline: { en: 'Built with FlexiCMS' } });

let firstPostId = '';

it('localization F2: persistencia localized y round-trip por locale', async () => {

	// R7.5 — escritura por locale: create con locale es no toca en.
	const created = await flexicms.create({
		collection: 'posts', locale: 'es',
		data: { title: 'Hola', body: 'cuerpo', tags: [{ label: 'etiqueta' }], sections: [{ blockType: 'copy', content: 'contenido' }], meta: { seo: 'busca' } },
	});
	firstPostId = created.id as string;
	assert.equal(created.title, 'Hola', 'la respuesta se devuelve al locale activo');
	assert.equal(created.body, 'cuerpo', 'los campos no localizados se escriben igual');
	assert.equal((created.meta as any)?.seo, 'busca', 'el group localizado se devuelve al locale activo');
	const rawCreated = await adapter.get('posts', created.id as string);
	assert.deepEqual(rawCreated?.title, { es: 'Hola' }, 'R5.3: el campo localized persiste como objeto por locale');
	assert.equal(rawCreated?.body, 'cuerpo');
	const createdTags = rawCreated?.tags as Array<Record<string, unknown>>;
	assert.ok(typeof createdTags[0]?.id === 'string');
	assert.deepEqual(createdTags, [{ id: createdTags[0].id, label: { es: 'etiqueta' } }], 'R5.4: subcampo localized dentro de array no localizado persiste por locale');
	const createdSections = rawCreated?.sections as { es: Array<Record<string, unknown>> };
	assert.ok(typeof createdSections.es[0]?.id === 'string');
	assert.deepEqual(createdSections, { es: [{ id: createdSections.es[0].id, blockType: 'copy', content: 'contenido' }] }, 'R5.4: el contenedor blocks localizado persiste el set completo por locale');
	assert.deepEqual(rawCreated?.meta, { es: { seo: 'busca' } }, 'R5.4: el group localizado persiste por locale');

	// R7.5 — update en es preserva el valor de en; update en en preserva es.
	await flexicms.update({ collection: 'posts', id: created.id as string, locale: 'en', data: { title: 'Hello' } });
	let raw = await adapter.get('posts', created.id as string);
	assert.deepEqual(raw?.title, { es: 'Hola', en: 'Hello' }, 'escribir un locale no pisa el otro');

	await flexicms.update({ collection: 'posts', id: created.id as string, locale: 'es', data: { title: 'Hola editado' } });
	raw = await adapter.get('posts', created.id as string);
	assert.deepEqual(raw?.title, { es: 'Hola editado', en: 'Hello' }, 'la segunda escritura solo cambia su locale');

	// R7.1/R3.2 — lectura con fallback y deshabilitación de fallback.
	assert.equal((await flexicms.findByID({ collection: 'posts', id: created.id as string, locale: 'es' }))?.title, 'Hola editado');
	assert.equal((await flexicms.findByID({ collection: 'posts', id: created.id as string }))?.title, 'Hello', 'sin locale se usa el defaultLocale');
	const deRead = await flexicms.findByID({ collection: 'posts', id: created.id as string, locale: 'de' });
	assert.equal(deRead?.title, 'Hola editado', 'de recurre a su fallbackLocale declarado (es)');
	const deNoFallback = await flexicms.findByID({ collection: 'posts', id: created.id as string, locale: 'de', fallbackLocale: false });
	assert.equal(deNoFallback?.title, undefined, 'fallbackLocale: false no rellena');
	const deExplicit = await flexicms.findByID({ collection: 'posts', id: created.id as string, locale: 'de', fallbackLocale: 'en' });
	assert.equal(deExplicit?.title, 'Hello', 'fallbackLocale explícito gana sobre el declarado del locale');

	// R7.3 — locale 'all' devuelve el objeto por locale completo.
	const allRead = await flexicms.findByID({ collection: 'posts', id: created.id as string, locale: 'all' });
	assert.deepEqual(allRead?.title, { es: 'Hola editado', en: 'Hello' });
	const starRead = await flexicms.findByID({ collection: 'posts', id: created.id as string, locale: '*' });
	const sectionEsRow = createdSections.es[0];
	assert.deepEqual(starRead?.sections, { es: [{ id: sectionEsRow.id, blockType: 'copy', content: 'contenido' }] }, "'*' equivale a 'all'");

	// Escritura de mapa completo (semántica de locale 'all' / restore de versión).
	await flexicms.update({
		collection: 'posts', id: created.id as string, locale: 'all',
		data: { title: { en: 'Hello all', es: 'Hola all' } },
	});
	raw = await adapter.get('posts', created.id as string);
	assert.deepEqual(raw?.title, { en: 'Hello all', es: 'Hola all' }, 'un objeto por locale en el body se persiste completo');

	// R5.4 — subcampos localized de contenedores no localizados: merge posicional por fila.
	await flexicms.update({
		collection: 'posts', id: created.id as string, locale: 'en',
		data: { tags: [{ label: 'tag one' }] },
	});
	raw = await adapter.get('posts', created.id as string);
	const updatedTags = raw?.tags as Array<Record<string, unknown>>;
	assert.ok(typeof updatedTags[0]?.id === 'string');
	assert.deepEqual(updatedTags, [{ id: updatedTags[0].id, label: { es: 'etiqueta', en: 'tag one' } }], 'el subcampo conserva el locale anterior de la fila en la misma posición');

	// Contenedor localizado: escribir otro locale crea una entrada nueva del mapa.
	await flexicms.update({
		collection: 'posts', id: created.id as string, locale: 'en',
		data: { sections: [{ blockType: 'copy', content: 'content' }], meta: { seo: 'search' } },
	});
	raw = await adapter.get('posts', created.id as string);
	const updatedSections = raw?.sections as { es: Array<Record<string, unknown>>; en: Array<Record<string, unknown>> };
	assert.ok(typeof updatedSections.es[0]?.id === 'string');
	assert.ok(typeof updatedSections.en[0]?.id === 'string');
	assert.deepEqual(updatedSections, {
		es: [{ id: updatedSections.es[0].id, blockType: 'copy', content: 'contenido' }],
		en: [{ id: updatedSections.en[0].id, blockType: 'copy', content: 'content' }],
	}, 'el set localizado de en no pisa el de es');
	assert.deepEqual(raw?.meta, { es: { seo: 'busca' }, en: { seo: 'search' } });

	// find con locale + fallback sobre listados.
	const listed = await flexicms.find({ collection: 'posts', locale: 'de' });
	assert.equal(listed.docs[0]?.title, 'Hola all', 'find aplica la misma resolución que findByID');

	// Globals: mismo ciclo por locale.
	const globalEsFirst = await flexicms.findGlobal({ slug: 'site', locale: 'es' });
	assert.equal(globalEsFirst.tagline, 'Built with FlexiCMS', 'es cae por fallback al valor de en (defaultLocale)');
	const globalEn = await flexicms.updateGlobal({ slug: 'site', locale: 'en', data: { tagline: 'FlexiCMS rocks' } });
	assert.equal(globalEn.tagline, 'FlexiCMS rocks');
	await flexicms.updateGlobal({ slug: 'site', locale: 'es', data: { tagline: 'FlexiCMS mola' } });
	const rawGlobal = await (await adapter.list('site', { where: { globalType: { equals: 'site' } }, limit: 1 }))[0];
	assert.deepEqual(rawGlobal?.tagline, { en: 'FlexiCMS rocks', es: 'FlexiCMS mola' }, 'updateGlobal por locale sin pisar el resto');
	assert.equal((await flexicms.findGlobal({ slug: 'site', locale: 'de' })).tagline, 'FlexiCMS mola', 'findGlobal aplica fallback declarado (de→es)');

	// Versiones: el snapshot preserva el objeto por locale completo (F4 lo necesita).
	const versions = await flexicms.findVersions({ collection: 'posts', locale: 'all', sort: [{ field: 'createdAt', direction: 'desc' }] });
	assert.ok(versions.docs.length >= 1, 'create guardó snapshot de versión');
	const snapshot = versions.docs[0]?.version as Record<string, unknown>;
	assert.deepEqual(snapshot.title, { en: 'Hello all', es: 'Hola all' }, 'el snapshot contiene todos los locales');
	assert.deepEqual((await flexicms.findVersions({ collection: 'posts', locale: 'es', sort: [{ field: 'createdAt', direction: 'desc' }] })).docs[0]?.version?.title, 'Hola all', 'findVersions resuelve al locale pedido');

	// R5.4 en versiones: contenedores localizados presentes en el snapshot.
	assert.deepEqual(snapshot.sections, {
		es: [{ id: updatedSections.es[0].id, blockType: 'copy', content: 'contenido' }],
		en: [{ id: updatedSections.en[0].id, blockType: 'copy', content: 'content' }],
	}, 'el snapshot preserva los sets localizados completos');

	// duplicate copia todos los locales del origen.
	const duplicated = await flexicms.duplicate({ collection: 'posts', id: created.id as string, locale: 'es' });
	const rawDuplicate = await adapter.get('posts', duplicated.id as string);
	assert.deepEqual(rawDuplicate?.title, { en: 'Hello all', es: 'Hola all' }, 'duplicate preserva los mapas por locale');
	assert.equal(duplicated.title, 'Hola all', 'duplicate devuelve el doc al locale pedido');
});

it('localization F2: restore de versión y R7.4 sin localization', async () => {
	// restoreVersion escribe el snapshot crudo: el mapa completo pasa tal cual.
	const postId = firstPostId;
	const versions = await flexicms.findVersions({ collection: 'posts', sort: [{ field: 'createdAt', direction: 'asc' }] });
	const oldest = versions.docs[0];
	assert.ok(oldest, 'hay historial de versiones');
	// El snapshot crudo vive en la fila de versión; `findVersions` lo presenta
	// resuelto al locale activo (por eso se lee directo del adapter).
	const rawSnapshot = (await adapter.get('_posts_versions', oldest.id as string))?.version as Record<string, unknown>;
	assert.ok(rawSnapshot.title && typeof rawSnapshot.title === 'object', 'el snapshot crudo conserva el mapa por locale');
	const restored = await flexicms.restoreVersion({ collection: 'posts', id: oldest.id as string, locale: 'es' });
	assert.deepEqual((await adapter.get('posts', postId))?.title, rawSnapshot.title, 'el restore escribe el mapa por locale del snapshot sin envolverlo de nuevo');

	// R7.4 — sin localization, locale/fallbackLocale son error de opciones (400).
	const noL10n = createFlexicms({
		name: 'No localization', db: adapter, defaultDepth: 0,
		collections: [{ slug: 'plain', labels: { singular: 'Plain', plural: 'Plain' }, fields: [{ name: 'title', type: 'text' }] }],
	} as unknown as FlexiCmsConfig, true);
	const plain = await noL10n.create({ collection: 'plain', data: { title: 'x' } });
	await assert.rejects(
		() => noL10n.findByID({ collection: 'plain', id: plain.id as string, locale: 'es' }),
		/requieren 'localization'/,
		'R7.4: locale sin localization es error explícito',
	);
	await assert.rejects(
		() => noL10n.find({ collection: 'plain', fallbackLocale: 'es' }),
		/requieren 'localization'/,
		'R7.4: fallbackLocale sin localization es error explícito',
	);
});
