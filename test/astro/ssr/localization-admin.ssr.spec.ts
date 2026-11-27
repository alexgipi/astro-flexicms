import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { it } from 'vitest';
import { compile } from 'svelte/compiler';
import type { FlexiCmsConfig, LocaleConfig } from '@flexicms/core/flexi/types';
import {
	availableAdminLocales,
	configLocales,
} from '@flexicms/core/localization/resolve';
import { toNestedFieldMeta } from '@flexicms/core/admin/form-meta';
import { LOCALE_KEY } from '@flexicms/core/preferences';
import {
	getAdminLocaleClientConfig,
	resolveAdminLocale,
} from '@flexicms/astro/localization';
import { PUT as savePreference } from '../../../packages/astro/src/pages/api/admin/preferences';
import { setFlexicmsConfig as setTestConfig, flexicmsConfig as testConfig } from '../../__helpers__/flexicms-config';

const localization = {
	locales: ['en', { code: 'es', label: 'Español', rtl: false }],
	defaultLocale: 'en',
};

const makeConfig = (extra: Record<string, unknown> = {}) => ({
	name: 'Test Admin',
	collections: [],
	db: {},
	...(extra.localization !== undefined ? {} : {}),
	...extra,
}) as unknown as FlexiCmsConfig;

const localizedConfig = makeConfig({ localization }) as FlexiCmsConfig;

it('resolves the active content locale from the cookie with defaultLocale fallback', async () => {
	assert.equal(resolveAdminLocale('es', localizedConfig), 'es');
	assert.equal(resolveAdminLocale(undefined, localizedConfig), 'en');
	assert.equal(resolveAdminLocale('de', localizedConfig), 'en');
	const bare = makeConfig();
	assert.equal(resolveAdminLocale('es', bare), '');
	assert.equal(await getAdminLocaleClientConfig('es', bare, {}), null);
});

it('serializes the filtered locale list for the Admin selector (R4)', async () => {
	const filterConfig = makeConfig({
		localization: {
			...localization,
			filterAvailableLocales: ({ locales }: { locales: LocaleConfig[] }) =>
				locales.filter((locale) => locale.code === 'es'),
		},
	}) as FlexiCmsConfig;
	const req = { user: { id: 'u1' } };
	const client = await getAdminLocaleClientConfig('en', filterConfig, {}, req);
	assert.ok(client);
	assert.deepEqual(client.locales.map((locale) => locale.code), ['es']);
	assert.equal(client.activeLocale, 'en');
	assert.equal(client.defaultLocale, 'en');
	// Todos los locales sin filter (R4.3)
	const allClient = await getAdminLocaleClientConfig('es', localizedConfig, {}, req);
	assert.deepEqual(allClient?.locales.map((locale) => locale.code), ['en', 'es']);
	assert.equal(allClient?.locales[1].label, 'Español');
	// instanceId por petición
	const locals: Record<string, unknown> = {};
	const first = await getAdminLocaleClientConfig('en', localizedConfig, locals, req);
	const second = await getAdminLocaleClientConfig('en', localizedConfig, locals, req);
	assert.equal(first?.instanceId, second?.instanceId);
	const otherLocals: Record<string, unknown> = {};
	assert.notEqual(
		(await getAdminLocaleClientConfig('en', localizedConfig, otherLocals, req))?.instanceId,
		first?.instanceId,
	);
});

it('availableAdminLocales ignores foreign codes and falls back on filter errors (R4.3)', async () => {
	const throwing = makeConfig({
		localization: {
			...localization,
			filterAvailableLocales: () => {
				throw new Error('boom');
			},
		},
	}) as FlexiCmsConfig;
	assert.deepEqual(
		(await availableAdminLocales(throwing)).map((locale) => locale.code),
		['en', 'es'],
	);
	const foreign = makeConfig({
		localization: {
			...localization,
			filterAvailableLocales: () => [{ code: 'es' } as LocaleConfig, { code: 'xx' } as LocaleConfig],
		},
	}) as FlexiCmsConfig;
	assert.deepEqual(
		(await availableAdminLocales(foreign)).map((locale) => locale.code),
		['es'],
	);
	// Sin `localization` no hay locales para el selector
	assert.deepEqual(configLocales(makeConfig()), []);
});

it('persists only configured content locales in the LOCALE_KEY cookie', async () => {
	const previousConfig = testConfig;
	setTestConfig(localizedConfig);
	const cookies: Array<[string, string, Record<string, unknown>]> = [];
	const call = (value: unknown) => savePreference({
		request: new Request('http://localhost/api/admin/preferences', {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ key: LOCALE_KEY, value }),
		}),
		cookies: { set: (...args: [string, string, Record<string, unknown>]) => cookies.push(args) },
		session: undefined,
	} as any);
	try {
		const accepted = await call('es');
		assert.equal(accepted.status, 200);
		assert.deepEqual(cookies[0], [LOCALE_KEY, 'es', {
			path: '/',
			sameSite: 'lax',
			maxAge: 60 * 60 * 24 * 365,
			httpOnly: true,
		}]);
		assert.equal((await call('de')).status, 400);
		assert.equal((await call(42)).status, 400);
		assert.equal(cookies.length, 1);
	} finally {
		setTestConfig(previousConfig);
	}
});

it('forwards `localized` into the form field meta (R8.6)', async () => {
	const meta = await toNestedFieldMeta(
		{ name: 'title', type: 'text', label: 'Title', localized: true } as never,
		localizedConfig,
	);
	assert.equal(meta.localized, true);
	const plain = await toNestedFieldMeta(
		{ name: 'slug', type: 'text', label: 'Slug' } as never,
		localizedConfig,
	);
	assert.notEqual(plain.localized, true);
});

it('renders the locale selector in the admin header between actions and account (R8.1)', () => {
	const layout = readFileSync('../packages/astro/src/layouts/AdminLayout.astro', 'utf8');
	assert.ok(layout.includes('getAdminLocaleClientConfig'), 'AdminLayout must resolve the locale config server-side');
	assert.ok(layout.includes('Astro.cookies.get(LOCALE_KEY)'), 'AdminLayout must read the content locale cookie');
	const selector = layout.indexOf('<LocaleSelector');
	const actions = layout.indexOf('<HeaderActionsWrapper');
	const user = layout.indexOf('admin-header-user');
	assert.ok(actions !== -1 && selector !== -1 && user !== -1);
	assert.ok(actions < selector && selector < user, 'LocaleSelector must sit between HeaderActionsWrapper and .admin-header-user');
	assert.match(layout, /\{adminLocaleClientConfig && \(/, 'The selector must not render without localization (R1.3)');
});

it('compiles the locale selector and marks the active locale with floating-ui (R8.5)', () => {
	const selector = readFileSync('../packages/astro/src/components/admin/LocaleSelector.svelte', 'utf8');
	const compiled = compile(selector, { filename: 'LocaleSelector.svelte', generate: 'server' }).js.code;
	assert.ok(compiled.length > 0);
	assert.ok(selector.includes('@floating-ui/dom'), 'The selector must position its popup with @floating-ui/dom');
	assert.ok(selector.includes('autoUpdate') && selector.includes('computePosition'));
	assert.ok(selector.includes('flip({ padding: 8 })') && selector.includes('offset(6)') && selector.includes('shift({ padding: 8 })'));
	assert.ok(selector.includes("role='listbox'") || selector.includes('role="listbox"'));
	assert.ok(selector.includes('aria-selected={option.code === activeCode}'), 'The popup must mark the active locale');
	assert.ok(selector.includes('resolveConfiguredLabel'), 'The popup must resolve locale labels (R3.3)');
	assert.ok(selector.includes('setLocale'), 'Selecting a locale must switch the active content locale');
	assert.ok(selector.includes("dir={option.rtl ? 'rtl' : undefined}"), 'RTL locales must be marked in the popup');
});

it('shows the active locale in the label of localized fields only (R8.6)', () => {
	const wrapper = readFileSync('../packages/astro/src/components/admin/FieldWrapper.svelte', 'utf8');
	compile(wrapper, { filename: 'FieldWrapper.svelte', generate: 'server' });
	const indicators = wrapper.match(/<span class="localized">— \{adminLocale\.locale\.activeLocale\}<\/span>/g) ?? [];
	assert.equal(indicators.length, 2, 'Both inline and block label variants must show the locale indicator');
	const requiredIndex = wrapper.indexOf('<span class="fw-required">*</span>');
	const localizedIndex = wrapper.indexOf('<span class="localized">');
	assert.ok(requiredIndex !== -1 && localizedIndex !== -1 && localizedIndex > requiredIndex, 'The indicator goes right after the required marker');
	const renderer = readFileSync('../packages/astro/src/components/admin/FieldRenderer.svelte', 'utf8');
	assert.ok(renderer.includes('localized={field.localized === true}'), 'FieldRenderer must forward the localized flag');
});

it('syncs the locale across islands with the instanceId bridge and persists it (R8.2)', () => {
	const runtime = readFileSync('../packages/astro/src/svelte-locale.svelte.ts', 'utf8');
	assert.ok(runtime.includes("export const ADMIN_LOCALE_CHANGE_EVENT = 'flexicms:admin-locale-change'"));
	assert.ok(runtime.includes('detail.instanceId !== currentConfig.instanceId'));
	assert.ok(runtime.includes('document.dispatchEvent(new CustomEvent<LocaleChangeDetail>'));
	assert.ok(runtime.includes(`body: JSON.stringify({ key: LOCALE_KEY, value: nextLocale })`));
	assert.ok(runtime.includes("import { LOCALE_KEY } from '@flexicms/core/preferences'"));
});

it('DocForm edits per locale: all-locales bootstrap, per-locale save and all-locales publish (R8.2/R8.4)', () => {
	const src = readFileSync('../packages/astro/src/components/admin/DocForm.svelte', 'utf8');
	compile(src, { filename: 'DocForm.svelte', generate: 'server' });
	assert.ok(src.includes('provideLocale'), 'DocForm must initialize the locale context');
	assert.ok(src.includes("locale=${encodeURIComponent(activeLocale)}"), 'Saving must scope the write to the active locale (R7.5)');
	assert.ok(src.includes('draftsByLocale[next] ?? initDraft(next)'), 'Switching locale must swap drafts without reloading');
	assert.ok(src.includes("t('form.unsavedLocaleChanges'"), 'Switching locale with unsaved changes must warn (R8.2)');
	assert.ok(src.includes('refreshLocalizedDoc'), 'The form must reload the full locale maps (locale=all, R7.3)');
	assert.ok(src.includes('dir={activeRtl ? "rtl" : undefined}'), 'RTL locales must flip the form direction (R8.3)');
	assert.ok(src.includes('effectiveStatus'), 'Status display and actions must follow the selected locale (R8.4)');
	assert.ok(src.includes('saveStatusAllLocales'), 'The form must expose publish/unpublish-all-locales actions (R6.5)');
	assert.ok(src.includes('publish-all-locales'), 'The all-locales action must hit the REST equivalent');
});

it('GlobalView edits globals per locale with the same guarantees (R8.2/R8.4)', () => {
	const src = readFileSync('../packages/astro/src/components/admin/GlobalView.svelte', 'utf8');
	compile(src, { filename: 'GlobalView.svelte', generate: 'server' });
	assert.ok(src.includes('provideLocale'));
	assert.ok(src.includes("locale=${encodeURIComponent(activeLocale)}"));
	assert.ok(src.includes("t('form.unsavedLocaleChanges'"));
	assert.ok(src.includes('refreshLocalizedDoc'));
	assert.ok(src.includes("dir={activeRtl ? 'rtl' : undefined}"), 'RTL locales must flip the global form direction (R8.3)');
	assert.ok(src.includes('saveStatusAllLocales'));
	assert.ok(src.includes('publish-all-locales'));
});

it('admin pages pass the locale config to the collection/global forms', () => {
	for (const page of [
		'../packages/astro/src/pages/admin/c/[collection]/[id].astro',
		'../packages/astro/src/pages/admin/c/[collection]/create.astro',
		'../packages/astro/src/pages/admin/g/[global].astro',
	]) {
		const source = readFileSync(page, 'utf8');
		assert.ok(source.includes('getAdminLocaleClientConfig'), `${page} must resolve the locale config server-side`);
		assert.ok(source.includes('localeConfig={adminLocaleClientConfig}'), `${page} must pass localeConfig to its form island`);
		// `filterAvailableLocales` se evalúa con el user de la petición (R4): la
		// llamada debe ir después de declararlo o el frontmatter lanza un TDZ.
		const call = source.indexOf('await getAdminLocaleClientConfig(');
		const userDeclaration = source.indexOf('const user = Astro.locals.user ?? null');
		assert.ok(
			userDeclaration !== -1 && call !== -1 && userDeclaration < call,
			`${page} must declare \`user\` before calling getAdminLocaleClientConfig (TDZ guard)`,
		);
	}
});
