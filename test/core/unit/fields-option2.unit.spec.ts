/**
 * Checks de config/UI de los campos `slug`, `ui` y de la protección de nombres
 * reservados (specs `fields/slug`, `fields/ui`, `fields/default-fields`).
 *
 * No necesita base de datos: valida la config y la capa de serialización Admin.
 * Ejecutar con `pnpm test:fields:option2`.
 */
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { readFileSync } from 'node:fs';

import { validateConfig } from '@flexicms/core/flexi/config-helpers';
import { toClientField } from '@flexicms/core/flexi/client-field';
import { applySlugAutogenerate, effectiveUnique, generateFieldName, injectGlobalSlugFields, injectSlugFields, slugAutogenDefaults, withEffectiveUnique } from '@flexicms/core/slug';
import { defaultSlugify } from '@flexicms/core/slugify';
import { effectiveFields } from '@flexicms/core/admin/field-form';
import { sanitizeUiHtml } from '@flexicms/core/admin/ui-html';
import { resolveUiFieldLink } from '@flexicms/core/admin/ui-link';
import { isSerializedFieldFunction, rehydrateFieldFunction } from '@flexicms/core/flexi/field-functions';
import type { Collection, CollectionField, FlexiCmsConfig, Global } from '@flexicms/core/flexi/types';
import { parseDocumentID, validateCustomIDValue } from '@flexicms/core/custom-id';
import type { FormFieldMeta } from '@flexicms/core/admin/form-meta';



const fixtureConfig: FlexiCmsConfig = {
	name: 'fields-option2-test',
	db: {} as FlexiCmsConfig['db'],
	collections: [],
};
const withFields = (fields: CollectionField[], slug = 'opt2'): FlexiCmsConfig => ({
	...fixtureConfig,
	collections: [
		...(fixtureConfig.collections.filter((c) => c.slug !== slug) as Collection[]),
		{ slug, labels: { singular: 'Option 2', plural: 'Option 2 items' }, fields } as Collection,
	],
});
const pagesFixtureConfig = withFields([
	{
		type: 'ui',
		label: 'Slug guidance',
		admin: {
			description: '<p>Manage the <strong>slug</strong> field. <a href="https://astro.build" target="_blank">Documentation</a></p>',
		},
	} as CollectionField,
], 'pages');

// ---------------------------------------------------------------------------
// 0 — La config ficticia mínima es válida
// ---------------------------------------------------------------------------

it('validateConfig acepta la config ficticia mínima', () => {
	assert.deepEqual(validateConfig(fixtureConfig), []);
});

it('validateConfig acepta ui + slug con options completas', () => {
	const fields = [
		{ name: 'title', type: 'text', label: 'Title', required: true },
		{ type: 'ui', label: 'Ayuda', admin: { description: '<p>Texto <strong>ok</strong></p>' } },
		{ name: 'slug', type: 'slug', label: 'Slug', useAsSlug: 'title', checkboxName: 'gen', required: true },
	] as CollectionField[];
	assert.deepEqual(validateConfig(withFields(fields)), []);
});

it('validateConfig acepta ui en cualquier posicion (row, tabs, group, array, blocks)', () => {
	const fields = [
		{
			name: 'layout',
			type: 'row',
			fields: [
				{ name: 'a', type: 'text' },
				{ type: 'ui', label: 'Dentro de un row' },
			],
		},
		{
			type: 'tabs',
			tabs: [
				{ label: 'Uno', fields: [{ type: 'ui', label: 'En tab sin name' }] },
				{ label: 'Dos', name: 'dos', fields: [{ type: 'ui', label: 'En tab con name' }] },
			],
		},
		{ name: 'grp', type: 'group', fields: [{ type: 'ui', label: 'En group' }] },
		{ name: 'arr', type: 'array', fields: [{ type: 'ui', label: 'En array' }] },
		{ name: 'blk', type: 'blocks', blocks: [{ slug: 'uno', fields: [{ type: 'ui', label: 'En blocks' }] }] },
	] as CollectionField[];
	assert.deepEqual(validateConfig(withFields(fields)), []);
});

it('validateConfig rechaza ui con required/unique/index/defaultValue/validate', () => {
	const errors = validateConfig(
		withFields([
			{ type: 'ui', name: 'a', required: true },
			{ type: 'ui', name: 'b', unique: true },
			{ type: 'ui', name: 'c', index: true },
			{ type: 'ui', name: 'd', defaultValue: 'x' },
			{ type: 'ui', name: 'e', validate: () => true },
		] as CollectionField[]),
	);
	assert.equal(errors.length, 5, `esperaba 5 errores, obtuve ${JSON.stringify(errors)}`);
	for (const error of errors) assert.match(error, /type 'ui' no soporta/);
});

// ---------------------------------------------------------------------------
// 1 — default-fields: nombres reservados y overrides (R4/R5)
// ---------------------------------------------------------------------------

it('validateConfig rechaza nombres reservados en la raiz', () => {
	for (const name of ['salt', 'hash', 'file', 'storageKey', 'storageAdapter']) {
		const errors = validateConfig(withFields([{ name, type: 'text' }] as CollectionField[]));
		assert.equal(errors.length, 1, `${name}: ${JSON.stringify(errors)}`);
		assert.match(errors[0], /nombre de campo interno reservado/);
	}
});

it('validateConfig NO rechaza nombres reservados anidados (son claves del documento)', () => {
	const fields = [
		{ name: 'seo', type: 'group', fields: [{ name: 'file', type: 'text' }] },
		{ name: 'rows', type: 'array', fields: [{ name: 'storageKey', type: 'text' }] },
		{ name: 'blk', type: 'blocks', blocks: [{ slug: 'uno', fields: [{ name: 'hash', type: 'text' }] }] },
	] as CollectionField[];
	assert.deepEqual(validateConfig(withFields(fields)), []);
});

it('validateConfig SI rechaza un reservado promovido a raiz por un layout', () => {
	const fields = [
		{ type: 'row', fields: [{ name: 'hash', type: 'text' }] },
	] as CollectionField[];
	const errors = validateConfig(withFields(fields));
	assert.equal(errors.length, 1, JSON.stringify(errors));
	assert.match(errors[0], /nombre de campo interno reservado/);
});

it('validateConfig NO reserva _verificationToken (admite override por merge)', () => {
	assert.deepEqual(
		validateConfig(
			withFields([{ name: '_verificationToken', type: 'text', admin: { hidden: true } }] as CollectionField[]),
		),
		[],
	);
});

it('validateConfig exige date en overrides de createdAt/updatedAt', () => {
	for (const name of ['createdAt', 'updatedAt']) {
		const bad = validateConfig(withFields([{ name, type: 'text' }] as CollectionField[]));
		assert.equal(bad.length, 1, `${name}: ${JSON.stringify(bad)}`);
		assert.match(bad[0], /override de '.*' debe ser de tipo 'date'/);
		const good = validateConfig(withFields([{ name, type: 'date' }] as CollectionField[]));
		assert.deepEqual(good, [], `${name} como date debe aceptarse`);
	}
});

it('validateConfig exige text o number en el override de id', () => {
	const bad = validateConfig(withFields([{ name: 'id', type: 'date' }] as CollectionField[]));
	assert.equal(bad.length, 1);
	assert.match(bad[0], /override de 'id' debe ser de tipo 'text' o 'number'/);
});

it('validateConfig exige required u hook beforeChange en el ID custom', () => {
	for (const type of ['text', 'number'] as const) {
		const bad = validateConfig(withFields([{ name: 'id', type }] as CollectionField[]));
		assert.equal(bad.length, 1, `${type}: ${JSON.stringify(bad)}`);
		assert.match(bad[0], /debe ser 'required' o tener un hook 'beforeChange'/);
		assert.deepEqual(validateConfig(withFields([{ name: 'id', type, required: true }] as CollectionField[])), []);
		assert.deepEqual(
			validateConfig(withFields([{ name: 'id', type, hooks: { beforeChange: [() => 42] } }] as CollectionField[])),
			[],
		);
	}
});

it('IDs numéricos custom solo admiten enteros (parámetro de URL y valor)', () => {
	const collection = { fields: [{ name: 'id', type: 'number', required: true }] } as Collection;
	const field = collection.fields[0] as CollectionField;
	assert.equal(parseDocumentID(collection, '42'), 42);
	assert.equal(parseDocumentID(collection, '-7'), -7);
	assert.equal(parseDocumentID(collection, '1.5'), '1.5', 'un decimal no se normaliza a BIGINT');
	assert.equal(parseDocumentID(collection, 'abc'), 'abc');
	assert.equal(validateCustomIDValue(field, 42), true);
	assert.match(String(validateCustomIDValue(field, 1.5)), /entero/);
	assert.match(String(validateCustomIDValue(field, '1.5')), /entero/);
});

it('validateConfig permite override de deletedAt solo con trash y como date', () => {
	const fields = [{ name: 'deletedAt', type: 'date' }] as CollectionField[];
	const withoutTrash = withFields(fields);
	const bad = validateConfig(withoutTrash);
	assert.equal(bad.length, 1, JSON.stringify(bad));
	assert.match(bad[0], /solo se puede declarar en colecciones con 'trash: true'/);
	const withTrash = { ...withoutTrash, collections: [{ ...withoutTrash.collections[0]!, trash: true }] };
	assert.deepEqual(validateConfig(withTrash), []);
	const wrongType = validateConfig({
		...withTrash,
		collections: [{ ...withTrash.collections[0]!, fields: [{ name: 'deletedAt', type: 'text' }] as CollectionField[] }],
	});
	assert.equal(wrongType.length, 1);
	assert.match(wrongType[0], /override de 'deletedAt' debe ser de tipo 'date'/);
});

it('los overrides de id/createdAt se aceptan tambien dentro de un layout', () => {
	const fields = [
		{ type: 'collapsible', label: 'Meta', fields: [{ name: 'createdAt', type: 'date' }] },
	] as CollectionField[];
	assert.deepEqual(validateConfig(withFields(fields)), []);
});

// ---------------------------------------------------------------------------
// 2 — slug: checkboxName, disableUnique, slugify
// ---------------------------------------------------------------------------

it('generateFieldName respeta checkboxName', () => {
	assert.equal(generateFieldName('slug'), 'slug_locked');
	assert.equal(generateFieldName('slug', 'custom'), 'custom');
});

it('injectSlugFields inyecta el flag con checkboxName custom', () => {
	const collection = {
		slug: 'c',
		label: 'C',
		fields: [
			{ name: 'title', type: 'text' },
			{ name: 'slug', type: 'slug', useAsSlug: 'title', checkboxName: 'gen' },
		],
	} as unknown as Collection;
	const names = injectSlugFields(collection).map((f) => (f as { name: string }).name);
	assert.ok(names.includes('gen'), `esperaba el flag 'gen' en ${JSON.stringify(names)}`);
	assert.ok(!names.includes('slug_locked'));
	const flag = injectSlugFields(collection).find((field) => 'name' in field && field.name === 'gen');
	assert.equal(flag?.defaultValue, false, 'el flag oculto declara false como default (desbloqueado)');
});

it('el editor de slug respeta el flag persistido y solo defaulta true si falta', () => {
	const collection = {
		slug: 'slug-editor-state',
		label: 'Slug editor state',
		fields: [
			{ name: 'title', type: 'text' },
			{ name: 'slug', type: 'slug', useAsSlug: 'title' },
		],
	} as unknown as Collection;
	assert.deepEqual(slugAutogenDefaults(collection, { slug_locked: true }), { slug: true });
	assert.deepEqual(slugAutogenDefaults(collection, { slug_locked: false }), { slug: false });
	assert.deepEqual(slugAutogenDefaults(collection, {}), { slug: false }, 'nuevo doc desbloqueado por defecto');
	assert.deepEqual(slugAutogenDefaults(collection, { slug_locked: null }), { slug: false });
	// legacy
	assert.deepEqual(slugAutogenDefaults(collection, { slug_generateSlug: true }), { slug: true });
	assert.deepEqual(slugAutogenDefaults(collection, { slug_generateSlug: false }), { slug: false });
	assert.deepEqual(slugAutogenDefaults(collection, { slug_locked: null, slug_generateSlug: true }), { slug: true });
});

it('PATCH legacy convierte el flag antiguo a locked sin regenerar automáticamente', () => {
	const collection = {
		slug: 'slug-legacy-patch',
		label: 'Slug legacy patch',
		fields: [
			{ name: 'title', type: 'text' },
			{ name: 'slug', type: 'slug', useAsSlug: 'title' },
		],
	} as unknown as Collection;
	const patch: Record<string, unknown> = { title: 'Nuevo título' };
	applySlugAutogenerate(collection, patch, { flagInBody: new Set(['title']), existing: { slug_generateSlug: true } });
	assert.equal(patch.slug_locked, true);
	assert.equal(patch.slug, undefined);
});

it('edit captura el flag raw antes del populate que elimina hidden fields', () => {
	const source = readFileSync('../packages/astro/src/pages/admin/c/[collection]/[id].astro', 'utf8');
	const stateIndex = source.indexOf('slugAutogenDefaults(coll, doc)');
	const populateIndex = source.indexOf('const [populatedDoc] = await populate(');
	assert.ok(stateIndex >= 0 && populateIndex >= 0 && stateIndex < populateIndex);
});

it('escribir en cualquier campo no invoca regeneración live de slug', () => {
	const renderer = readFileSync('../packages/astro/src/components/admin/FieldRenderer.svelte', 'utf8');
	const form = readFileSync('../packages/astro/src/components/admin/DocForm.svelte', 'utf8');
	const globalForm = readFileSync('../packages/astro/src/components/admin/GlobalView.svelte', 'utf8');
	assert.ok(!renderer.includes('onSourceSlug'));
	assert.ok(!form.includes('function onSourceInput('));
	assert.ok(form.includes('onRegenerate={f.autogenName && f.useAsSlug'));
	assert.ok(globalForm.includes('<DocForm') && globalForm.includes('generate={slugLocks}'), 'GlobalView maps the global slug locks into the shared form');
});

it('los globals inyectan y persisten el flag slug_locked sin generar al guardar', () => {
	const global = {
		slug: 'global-slug-test',
		label: 'Global slug test',
		fields: [
			{ name: 'title', type: 'text' },
			{ name: 'slug', type: 'slug', useAsSlug: 'title' },
		],
	} as unknown as Global;
	assert.ok(injectGlobalSlugFields(global).some((field) => 'name' in field && field.name === 'slug_locked'));
	const data: Record<string, unknown> = { title: 'New title', slug: 'stable-slug', slug_locked: false };
	applySlugAutogenerate(global, data, { flagInBody: new Set(['slug_locked']) });
	assert.equal(data.slug, 'stable-slug');
});

it('disableUnique anula el indice unique (BD y Admin)', () => {
	const slug = { name: 'slug', type: 'slug', unique: true } as CollectionField;
	const notUnique = { name: 'slug', type: 'slug', unique: true, disableUnique: true } as CollectionField;
	const text = { name: 'title', type: 'text', unique: true } as CollectionField;

	assert.equal(effectiveUnique(text), true);
	assert.equal(effectiveUnique(slug), true);
	assert.equal(effectiveUnique(notUnique), false);
	assert.equal(withEffectiveUnique(notUnique).unique, false);
	assert.equal(withEffectiveUnique(slug).unique, true);
	assert.equal(toClientField(notUnique).unique, undefined);
	assert.equal(toClientField(slug).unique, true);
});

it('toClientField serializa slugify y expone useAsSlug/autogenName', () => {
	const field = {
		name: 'slug',
		type: 'slug',
		useAsSlug: 'title',
		slugify: ({ valueToSlugify }: { valueToSlugify: string }) => `x-${valueToSlugify}`,
	} as unknown as CollectionField;
	const client = toClientField(field);
	assert.ok(isSerializedFieldFunction(client.slugify));
	const rehydrated = rehydrateFieldFunction<(args: { valueToSlugify: string }) => string>(client.slugify);
	assert.equal(rehydrated?.({ valueToSlugify: 'hola' }), 'x-hola');
	assert.equal(client.admin, undefined);
});

it('applySlugAutogenerate: create no regenera automáticamente desde useAsSlug', () => {
	const collection = {
		slug: 'c',
		label: 'C',
		fields: [
			{ name: 'title', type: 'text' },
			{ name: 'slug', type: 'slug', useAsSlug: 'title' },
		],
	} as unknown as Collection;
	const data: Record<string, unknown> = { title: 'Hola Mundo' };
	applySlugAutogenerate(collection, data);
	assert.equal(data.slug, undefined);
	assert.equal(data.slug_locked, false);
});

it('applySlugAutogenerate: flag ausente en PATCH hereda de existing y respeta slug manual', () => {
	const collection = {
		slug: 'c',
		label: 'C',
		fields: [
			{ name: 'title', type: 'text' },
			{ name: 'slug', type: 'slug', useAsSlug: 'title' },
		],
	} as unknown as Collection;

	const manual: Record<string, unknown> = { slug: 'mi-slug', title: 'Otro' };
	applySlugAutogenerate(collection, manual, {
		existing: { slug_locked: true, title: 'Titulo viejo' },
	});
	assert.equal(manual.slug, 'mi-slug');
	assert.equal(manual.slug_locked, true);

	const unlocked: Record<string, unknown> = { title: 'Titulo viejo', slug: 'slug-existente' };
	applySlugAutogenerate(collection, unlocked, { existing: { slug_locked: false, slug: 'slug-existente' } });
	assert.equal(unlocked.slug, 'slug-existente');
});

it('applySlugAutogenerate: flag explicito + checkboxName custom + slugify propio', () => {
	const collection = {
		slug: 'c',
		label: 'C',
		fields: [
			{ name: 'title', type: 'text' },
			{
				name: 'slug',
				type: 'slug',
				useAsSlug: 'title',
				checkboxName: 'gen',
				slugify: ({ valueToSlugify }: { valueToSlugify: string }) => valueToSlugify.toUpperCase(),
			},
		],
	} as unknown as Collection;

	const on: Record<string, unknown> = { title: 'abc', gen: false };
	applySlugAutogenerate(collection, on, { flagInBody: new Set(['gen']) });
	assert.equal(on.slug, undefined);
	assert.equal(on.gen, false);

	const off: Record<string, unknown> = { title: 'abc', gen: true, slug: 'manual' };
	applySlugAutogenerate(collection, off, { flagInBody: new Set(['gen']) });
	assert.equal(off.slug, 'manual');
	assert.equal(off.gen, true);
});

it('validateConfig rechaza checkboxName invalido o colisionado', () => {
	const bad = validateConfig(
		withFields([
			{ name: 'title', type: 'text' },
			{ name: 'slug', type: 'slug', useAsSlug: 'title', checkboxName: 'no valido' },
		] as CollectionField[]),
	);
	assert.equal(bad.length, 1);
	assert.match(bad[0], /checkboxName debe ser un string valido|checkboxName debe ser un string válido/);

	const collision = validateConfig(
		withFields([
			{ name: 'title', type: 'text' },
			{ name: 'slug_locked', type: 'checkbox' },
			{ name: 'slug', type: 'slug', useAsSlug: 'title', checkboxName: 'slug_locked' },
		] as CollectionField[]),
	);
	assert.equal(collision.length, 1);
	assert.match(collision[0], /colisiona con un campo existente/);
});

it('validateConfig rechaza useAsSlug inexistente o no-string', () => {
	const missing = validateConfig(
		withFields([{ name: 'slug', type: 'slug', useAsSlug: 'nope' }] as CollectionField[]),
	);
	assert.equal(missing.length, 1);
	assert.match(missing[0], /useAsSlug/);

	const notString = validateConfig(
		withFields([
			{ name: 'count', type: 'number' },
			{ name: 'slug', type: 'slug', useAsSlug: 'count' },
		] as CollectionField[]),
	);
	assert.equal(notString.length, 1);
	assert.match(notString[0], /debe ser un campo de tipo string/);
});

it('validateConfig rechaza useAsSlug/slugify fuera de type slug', () => {
	const errors = validateConfig(
		withFields([{ name: 'title', type: 'text', useAsSlug: 'otro', slugify: () => 'x' }] as CollectionField[]),
	);
	assert.equal(errors.length, 1);
	assert.match(errors[0], /solo son válidos con type 'slug'/);
});

// ---------------------------------------------------------------------------
// 3 — ui: sin persistencia ni valor
// ---------------------------------------------------------------------------

it('effectiveFields descarta los nodos ui en cualquier nivel', () => {
	const fields = [
		{ type: 'ui', label: 'Raiz' },
		{ name: 'a', type: 'text' },
		{ name: 'layout', type: 'row', fields: [{ type: 'ui', label: 'Row' }, { name: 'b', type: 'text' }] },
		{ name: 'grp', type: 'group', fields: [{ type: 'ui', label: 'Group' }, { name: 'c', type: 'text' }] },
	] as CollectionField[];
	const out = effectiveFields(fields);
	// Los layouts se aplanan (sus hijos pasan a la raiz); los contenedores de
	// datos se conservan. Un `ui` anidado se descarta al resolver sus hijos.
	assert.deepEqual(out.map((f) => f.name), ['a', 'b', 'grp'], JSON.stringify(out.map((f) => f.name)));
	assert.ok(!out.some((f) => f.type === 'ui'));
	const grp = out[2] as { fields: (CollectionField | FormFieldMeta)[] };
	assert.deepEqual(effectiveFields(grp.fields).map((f) => f.name), ['c']);
});

it('toClientField de ui no expone valor ni nombre obligatorio', () => {
	const client = toClientField({ type: 'ui', label: 'Ayuda', admin: { description: '<p>hola</p>', className: 'x' } } as CollectionField);
	assert.equal(client.name, '');
	assert.equal(client.label, 'Ayuda');
	assert.equal(client.required, false);
	assert.equal(client.admin?.description, '<p>hola</p>');
	assert.equal(client.admin?.className, 'x');
	assert.equal((client as { defaultValue?: unknown }).defaultValue, undefined);
});

it('admin.link de ui se serializa como metadata JSON sin código ejecutable', () => {
	const link = {
		valuePath: 'stripeID',
		hrefPrefix: 'https://dashboard.stripe.com/test/products/',
		label: 'Ver en Stripe',
	};
	const ui = { type: 'ui', admin: { link } } as CollectionField;
	assert.deepEqual(validateConfig(withFields([
		{ name: 'stripeID', type: 'text' },
		ui,
	] as CollectionField[])), []);
	assert.deepEqual(toClientField(ui).admin?.link, link);
});

it('admin.link valida protocolo HTTPS y fieldPath seguro', () => {
	for (const link of [
		{ valuePath: 'stripeID', hrefPrefix: 'javascript:alert(1)/' },
		{ valuePath: '__proto__.polluted', hrefPrefix: 'https://dashboard.stripe.com/products/' },
		{ valuePath: 'stripeID', hrefPrefix: 'https://user:pass@dashboard.stripe.com/products/' },
	]) {
		const errors = validateConfig(withFields([{ type: 'ui', admin: { link } }] as CollectionField[]));
		assert.ok(errors.some((error) => /admin.link requiere/.test(error)), JSON.stringify(errors));
	}
	const wrongType = validateConfig(withFields([
		{ name: 'url', type: 'text', admin: { link: { valuePath: 'stripeID', hrefPrefix: 'https://dashboard.stripe.com/' } } },
	] as unknown as CollectionField[]));
	assert.ok(wrongType.some((error) => /admin.link solo está soportado/.test(error)));
});

it('resolveUiFieldLink codifica ids y oculta valor ausente o paths no propios', () => {
	const options = {
		valuePath: 'stripeID',
		hrefPrefix: 'https://dashboard.stripe.com/test/products/',
		label: 'Ver en Stripe',
	};
	assert.deepEqual(resolveUiFieldLink(options, { stripeID: 'prod/abc' }), {
		href: 'https://dashboard.stripe.com/test/products/prod%2Fabc',
		label: 'Ver en Stripe',
	});
	assert.equal(resolveUiFieldLink(options, {}), null);
	assert.equal(resolveUiFieldLink({ ...options, valuePath: '__proto__.polluted' }, {}), null);
});

it('el fixture de pages contiene un campo ui no persistible', () => {
	const pages = pagesFixtureConfig.collections.find((c) => c.slug === 'pages');
	assert.ok(pages);
	const uiFields = (pages.fields as CollectionField[]).filter((f) => f.type === 'ui');
	assert.equal(uiFields.length, 1, 'se esperaba el campo ui del fixture pages');
	// `toClientField` de una ui nunca es un campo de datos con nombre.
	assert.equal(toClientField(uiFields[0]).name, '');
});

// ---------------------------------------------------------------------------
// 4 — ui: sanitizador allowlist
// ---------------------------------------------------------------------------

it('sanitizeUiHtml conserva el HTML presentacional', () => {
	assert.equal(
		sanitizeUiHtml('<p>Hola <strong>mundo</strong></p><ul><li>uno</li></ul>'),
		'<p>Hola <strong>mundo</strong></p><ul><li>uno</li></ul>',
	);
	assert.equal(sanitizeUiHtml('<a href="https://astro.build" title="t">A</a>'), '<a href="https://astro.build" title="t">A</a>');
	assert.equal(sanitizeUiHtml('<a href="/docs">A</a>'), '<a href="/docs">A</a>');
	assert.equal(sanitizeUiHtml('<a href="mailto:a@b.c">A</a>'), '<a href="mailto:a@b.c">A</a>');
	assert.equal(sanitizeUiHtml('<br/><hr>'), '<br><hr>');
});

it('sanitizeUiHtml neutraliza XSS', () => {
	assert.equal(sanitizeUiHtml('<script>alert(1)</script>'), '');
	assert.equal(sanitizeUiHtml('<img src=x onerror=alert(1)>'), '');
	assert.equal(sanitizeUiHtml('<p onclick="alert(1)">x</p>'), '<p>x</p>');
	assert.equal(sanitizeUiHtml('<a href="javascript:alert(1)">x</a>'), 'x');
	assert.equal(sanitizeUiHtml('<a href="JaVaScRiPt:alert(1)">x</a>'), 'x');
	assert.equal(sanitizeUiHtml('<a href="data:text/html,<script>alert(1)</script>">x</a>'), 'x');
	assert.equal(sanitizeUiHtml('<svg><script>alert(1)</script></svg>'), '');
	assert.equal(sanitizeUiHtml('<iframe src="https://evil.test"></iframe>'), '');
	assert.equal(sanitizeUiHtml('<style>body{display:none}</style>'), '');
	assert.equal(sanitizeUiHtml('<a href="https://ok.test" target="_blank">x</a>'), '<a href="https://ok.test" target="_blank" rel="noopener noreferrer">x</a>');
	assert.equal(sanitizeUiHtml('<a href="https://ok.test" target="_top">x</a>'), '<a href="https://ok.test">x</a>');
	assert.equal(sanitizeUiHtml('1 < 2 y 3 > 2'), '1 &lt; 2 y 3 > 2');
	assert.equal(sanitizeUiHtml('</p>cierre sin apertura'), 'cierre sin apertura');
	assert.equal(sanitizeUiHtml('<form action="/x"><input name="a"></form>'), '');
});

it('sanitizeUiHtml es idempotente', () => {
	const once = sanitizeUiHtml('<p style="color:red" onclick="x">a<script>b</script></p>');
	assert.equal(sanitizeUiHtml(once), once);
});

it('sanitizeUiHtml deja intacto el HTML del fixture de pages', () => {
	const pages = pagesFixtureConfig.collections.find((c) => c.slug === 'pages');
	const ui = (pages?.fields as CollectionField[]).find((f) => f.type === 'ui');
	const description = (ui as { admin?: { description?: string } } | undefined)?.admin?.description;
	assert.ok(description);
	const sane = sanitizeUiHtml(description);
	// El fixture es HTML presentacional válido: sobrevive íntegro salvo el
	// `rel` de seguridad que el sanitizador añade a los enlaces `target="_blank"`.
	assert.equal(sane, description.replace('target="_blank"', 'target="_blank" rel="noopener noreferrer"'));
	assert.ok(sane.includes('<strong>slug</strong>'));
	assert.ok(sane.includes('target="_blank"'));
});

// ---------------------------------------------------------------------------
