import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { it } from 'vitest';
import type { AdminI18nConfig, FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { es } from '@flexicms/translations/languages/es';
import {
	createAdminTranslator,
	getAdminI18nClientConfig,
	getAdminI18nAttributeAttributes,
	getAdminI18nConfig,
	getAdminI18nPageContext,
	getAdminI18nTextAttributes,
	getAdminI18nLanguageResources,
	resolveAdminLanguage,
	serializeAdminI18nResources,
	ADMIN_I18N_RESOURCES_ELEMENT_ID,
} from '@flexicms/astro/i18n';
import { PUT as savePreference } from '../../../packages/astro/src/pages/api/admin/preferences';
import { LANGUAGE_KEY } from '@flexicms/core/preferences';
import { setFlexicmsConfig as setTestConfig, flexicmsConfig as testConfig } from '../../__helpers__/flexicms-config';

const makeConfig = (i18n: Record<string, unknown> = {}) => ({
	name: 'Test Admin',
	admin: { i18n },
	collections: [],
	db: {},
}) as unknown as FlexiCmsConfig;

it('resolves supported SSR languages and falls back for stale cookies', () => {
	const consumerConfig: AdminI18nConfig = { supportedLanguages: { es } };
	assert.deepEqual(Object.keys(consumerConfig.supportedLanguages ?? {}), ['es']);
	const config = makeConfig({ supportedLanguages: { es } });
	assert.deepEqual(Object.keys(getAdminI18nConfig(config).supportedLanguages), ['es']);
	assert.equal(resolveAdminLanguage('es', config), 'es');
	assert.equal(resolveAdminLanguage('fr', config), 'en');
	assert.equal(resolveAdminLanguage(undefined, config), 'en');
	assert.equal(getAdminI18nPageContext('es', config).t('navigation.dashboard'), 'Panel');
	const fallbackOverride = makeConfig({ translations: { en: { admin: { notFound: 'Missing' } } } });
	assert.equal(createAdminTranslator('en', fallbackOverride)('admin.notFound'), 'Missing');
});

it('rejects invalid fallback language, resource maps and overrides', () => {
	assert.throws(
		() => getAdminI18nConfig(makeConfig({ fallbackLanguage: 'de' })),
		/fallbackLanguage "de" must have a resolvable translation dictionary/,
	);
	assert.throws(
		() => getAdminI18nConfig(makeConfig({ supportedLanguages: {} })),
		/supportedLanguages must be a non-empty object of language resources/,
	);
	assert.throws(
		() => getAdminI18nConfig(makeConfig({ supportedLanguages: { de: {} } })),
		/supportedLanguages\["de"\] must be a non-empty translation dictionary/,
	);
	assert.throws(
		() => getAdminI18nConfig(makeConfig({ translations: { es: { admin: { notFound: 42 } } } })),
		/translations for "es" must be a nested object of strings/,
	);
});

it('accepts a custom language dictionary and uses it for SSR', () => {
	const config = makeConfig({
		supportedLanguages: { de: { admin: { notFound: 'Nicht gefunden' } } },
	});
	assert.equal(createAdminTranslator('de', config)('admin.notFound'), 'Nicht gefunden');
	assert.equal(createAdminTranslator('de', config)('navigation.dashboard'), 'Dashboard');
});

it('omits i18n resources from serialized island props and serializes them once for layouts', () => {
	const config = makeConfig({ supportedLanguages: { es } });
	const clientConfig = getAdminI18nClientConfig('es', config, {});
	assert.ok(clientConfig.resources.es);
	assert.equal(Object.keys(clientConfig).includes('resources'), false);
	const props = JSON.stringify(clientConfig);
	assert.equal(props.includes('"resources"'), false);
	assert.equal(props.includes('"translation"'), false);

	const serialized = serializeAdminI18nResources(clientConfig);
	assert.ok(serialized.includes('"es"'));
	assert.equal(JSON.parse(serialized).es.admin.notFound.length > 0, true);
	assert.equal(serialized.includes('</script>'), false);
	assert.equal(serialized.includes('<'), false);

	const adminLayout = readFileSync('../packages/astro/src/layouts/AdminLayout.astro', 'utf8');
	const authLayout = readFileSync('../packages/astro/src/layouts/AuthLayout.astro', 'utf8');
	const clientI18n = readFileSync('../packages/astro/src/svelte-i18n.svelte.ts', 'utf8');
	for (const layout of [adminLayout, authLayout]) {
		assert.ok(layout.includes('serializeAdminI18nResources('));
		assert.ok(layout.includes('id={ADMIN_I18N_RESOURCES_ELEMENT_ID}'));
	}
	assert.equal(ADMIN_I18N_RESOURCES_ELEMENT_ID, 'flexicms-admin-i18n-resources');
	assert.ok(clientI18n.includes('getElementById(ADMIN_I18N_RESOURCES_ELEMENT_ID)'));
});

it('el HTML solo incrusta idioma activo y fallback; el resto se carga bajo demanda', () => {
	const de = { admin: { notFound: 'Nicht gefunden' } };
	const config = makeConfig({ supportedLanguages: { es, de } });
	const clientConfig = getAdminI18nClientConfig('es', config, {});
	const serialized = serializeAdminI18nResources(clientConfig);
	const parsed = JSON.parse(serialized) as Record<string, unknown>;
	assert.ok(parsed.es);
	assert.ok(parsed.en);
	assert.equal('de' in parsed, false);
	assert.equal(serialized.includes('Nicht gefunden'), false);
	assert.ok(getAdminI18nLanguageResources('de', config));
	assert.equal(getAdminI18nLanguageResources('fr', config), undefined);

	const clientI18n = readFileSync('../packages/astro/src/svelte-i18n.svelte.ts', 'utf8');
	assert.ok(clientI18n.includes('/api/admin/i18n/${encodeURIComponent(nextLanguage)}'));
});

it('creates request-isolated client config while keeping fallback out of the selector', () => {
	const config = makeConfig({ supportedLanguages: { es } });
	const locals = {};
	const clientConfig = getAdminI18nClientConfig('de', config, locals);
	assert.equal(clientConfig.language, 'en');
	assert.deepEqual(clientConfig.availableLanguages, ['es']);
	assert.ok(clientConfig.resources.en);
	assert.ok(clientConfig.resources.es);
	assert.equal(getAdminI18nClientConfig('es', config, locals).instanceId, clientConfig.instanceId);
	assert.notEqual(getAdminI18nClientConfig('es', config, {}).instanceId, clientConfig.instanceId);
	// La mezcla de diccionarios se memoiza por configuración (no se reconstruye por petición).
	assert.equal(getAdminI18nClientConfig('en', config, {}).resources, clientConfig.resources);
});

it('persists only enabled UI languages in an anonymous cookie', async () => {
	const previousConfig = testConfig;
	setTestConfig(makeConfig({ supportedLanguages: { es } }));
	const cookies: Array<[string, string, Record<string, unknown>]> = [];
	const call = (value: unknown) => savePreference({
		request: new Request('http://localhost/api/admin/preferences', {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ key: LANGUAGE_KEY, value }),
		}),
		cookies: { set: (...args: [string, string, Record<string, unknown>]) => cookies.push(args) },
		session: undefined,
	} as any);
	try {
		const accepted = await call('es');
		assert.equal(accepted.status, 200);
		assert.deepEqual(cookies[0], [LANGUAGE_KEY, 'es', {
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

it('serializes text and attribute markers for the client bridge without touching user values', () => {
	assert.deepEqual(getAdminI18nTextAttributes('admin.documentNotFound', { id: 'abc', collection: 'posts' }), {
		'data-flexicms-i18n-key': 'admin.documentNotFound',
		'data-flexicms-i18n-params': JSON.stringify({ id: 'abc', collection: 'posts' }),
	});
	assert.deepEqual(
		getAdminI18nAttributeAttributes({ 'aria-label': { key: 'admin.breadcrumb' } }),
		{ 'data-flexicms-i18n-attributes': JSON.stringify({ 'aria-label': { key: 'admin.breadcrumb' } }) },
	);
});

it('renders translated SSR titles and marks owned markup and document language', () => {
	const adminLayout = readFileSync('../packages/astro/src/layouts/AdminLayout.astro', 'utf8');
	const authLayout = readFileSync('../packages/astro/src/layouts/AuthLayout.astro', 'utf8');
	const dashboardPage = readFileSync('../packages/astro/src/pages/admin/index.astro', 'utf8');
	const loginPage = readFileSync('../packages/astro/src/pages/admin/login.astro', 'utf8');
	const sidebar = readFileSync('../packages/astro/src/components/admin/Sidebar/Sidebar.svelte', 'utf8');
	const accountSettings = readFileSync('../packages/astro/src/components/admin/AccountSettings.svelte', 'utf8');

	assert.match(adminLayout, /<html\s+lang=\{adminLanguage\}\s+data-flexicms-i18n-lang/);
	assert.ok(adminLayout.includes('data-flexicms-i18n-suffix'));
	assert.ok(adminLayout.includes('translationKey?: TranslationKey'));
	assert.match(authLayout, /<html\s+lang=\{adminLanguage\}\s+data-flexicms-i18n-lang/);
	assert.ok(authLayout.includes('titleKey?: TranslationKey'));
	assert.ok(loginPage.includes('<AuthLayout titleKey="auth.logInTitle">'));
	assert.ok(dashboardPage.includes('<Dashboard\n        client:load'));
	assert.ok(loginPage.includes('getAdminI18nTextAttributes("admin.authCollectionMissing")'));
	const i18nRuntime = readFileSync('../packages/astro/src/i18n.ts', 'utf8');
	assert.ok(i18nRuntime.includes("import { en } from '@flexicms/translations/languages/en'"));
	assert.ok(!i18nRuntime.includes("import { es } from '@flexicms/translations/languages/es'"));
	assert.ok(!i18nRuntime.includes("import { ca } from '@flexicms/translations/languages/ca'"));
	assert.ok(!i18nRuntime.includes("import { fr } from '@flexicms/translations/languages/fr'"));
	const clientRuntime = readFileSync('../packages/astro/src/svelte-i18n.svelte.ts', 'utf8');
	assert.ok(clientRuntime.includes('detail.instanceId !== currentConfig.instanceId'));
	assert.ok(clientRuntime.includes('return () => document.removeEventListener'));
	assert.ok(clientRuntime.includes('element.textContent ='));
	assert.ok(clientRuntime.includes('document.dispatchEvent(new CustomEvent<LanguageChangeDetail>'));
	assert.ok(clientRuntime.includes('void fetch(\'/api/admin/preferences\''));
	assert.ok(clientRuntime.includes('.catch(() => {'));
	assert.ok(!sidebar.includes('LanguageSelector'));
	assert.ok(accountSettings.includes('<LanguageSelector {i18n} />'));
	assert.ok(!authLayout.includes('<LanguageSelector client:load i18n={adminI18nClientConfig} />'));
});
