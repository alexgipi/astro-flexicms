import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { it } from 'vitest';
import { compile } from 'svelte/compiler';

const read = (path: string) => readFileSync(path, 'utf8');

it('renders the authenticated user profile and appends CMS preferences', () => {
	const route = read('../packages/astro/src/pages/admin/account.astro');
	const injector = read('../packages/astro/src/injector/admin.ts');

	assert.ok(injector.includes("r('/admin/account', '../pages/admin/account.astro')"));
	assert.ok(route.includes('getAdminUserCollection(flexicmsConfig)'));
	assert.ok(route.includes('const user = Astro.locals.user ?? null'));
	assert.ok(route.includes('const userID = user?.id'));
	assert.ok(route.includes("operation: 'read', req, id: userID"));
	assert.ok(route.includes("operation: 'update', req, id: userID"));
	assert.ok(route.includes('<DocForm'));
	assert.ok(route.includes('<AccountSettings i18n={adminI18nClientConfig} initialTheme={initialTheme} client:load />'));
	assert.ok(!route.includes('Astro.params'));
});

it('moves the language selector out of the sidebar and shows theme radio options on account', () => {
	const sidebar = read('../packages/astro/src/components/admin/Sidebar/Sidebar.svelte');
	const settings = read('../packages/astro/src/components/admin/AccountSettings.svelte');

	assert.ok(!sidebar.includes('LanguageSelector'));
	assert.ok(sidebar.includes('<LogoutButton i18n={i18n} />'));
	assert.ok(settings.includes('<LanguageSelector {i18n} />'));
	assert.ok(settings.includes('<RadioField options={themeOptions} bind:value={theme}'));
	assert.ok(settings.includes("let theme = $state(initialTheme)"));
	assert.ok(settings.includes("value: 'automatic'"));
	assert.ok(settings.includes("value: 'light'"));
	assert.ok(settings.includes("value: 'dark'"));
	assert.ok(settings.includes("/api/admin/preferences"));

	const compiled = compile(settings, { filename: 'AccountSettings.svelte', generate: 'server' });
	assert.ok(compiled.js.code.length > 0);
});
