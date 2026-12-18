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
	assert.match(route, /const userID =\s*user\?\.id/);
	assert.match(route, /operation:\s*["']read["'][\s\S]*?id:\s*userID/);
	assert.match(route, /operation:\s*["']update["'][\s\S]*?id:\s*userID/);
	assert.ok(route.includes('<DocForm'));
	assert.match(route, /<AccountSettings[\s\S]*?i18n=\{adminI18nClientConfig\}[\s\S]*?initialTheme=\{initialTheme\}[\s\S]*?client:load/);
	assert.ok(!route.includes('Astro.params'));
});

it('moves the language selector out of the sidebar and wires theme selection to the cookie and document', () => {
	const sidebar = read('../packages/astro/src/components/admin/Sidebar/Sidebar.svelte');
	const settings = read('../packages/astro/src/components/admin/AccountSettings.svelte');

	assert.ok(!sidebar.includes('LanguageSelector'));
	assert.ok(sidebar.includes('<LogoutButton {i18n} />'));
	assert.ok(settings.includes('<LanguageSelector {i18n} />'));
	assert.ok(settings.includes('<RadioField'));
	assert.ok(settings.includes('bind:value={theme}'));
	assert.ok(settings.includes('oninput={handleThemeChange}'));
	assert.ok(settings.includes("document.documentElement"));
	assert.ok(settings.includes('applyThemePreference'));
	assert.ok(settings.includes('prefers-color-scheme: dark'));
	assert.ok(settings.includes("value: 'automatic'"));
	assert.ok(settings.includes("value: 'light'"));
	assert.ok(settings.includes("value: 'dark'"));
	assert.ok(settings.includes('/api/admin/preferences'));

	const compiled = compile(settings, { filename: 'AccountSettings.svelte', generate: 'server' });
	assert.ok(compiled.js.code.length > 0);
});
