import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { it } from 'vitest';
import {
	ADMIN_THEME_KEY,
	DEFAULT_ADMIN_THEME_PREFERENCE,
	isAdminThemePreference,
	normalizeAdminThemePreference,
} from '@flexicms/core/preferences';
import {
	resolveAdminTheme,
	resolveAdminThemeFromRequest,
} from '../../../packages/astro/src/lib/admin-theme';
import { PUT as savePreference } from '../../../packages/astro/src/pages/api/admin/preferences';

const read = (path: string) => readFileSync(path, 'utf8');

it('resolves explicit and automatic themes like Payload', () => {
	assert.equal(DEFAULT_ADMIN_THEME_PREFERENCE, 'automatic');
	assert.equal(normalizeAdminThemePreference(undefined), 'automatic');
	assert.equal(normalizeAdminThemePreference('stale'), 'automatic');
	assert.equal(isAdminThemePreference('dark'), true);
	assert.equal(isAdminThemePreference('auto'), false);

	assert.deepEqual(resolveAdminTheme({ cookie: 'light' }), {
		preference: 'light',
		theme: 'light',
	});
	assert.deepEqual(resolveAdminTheme({ cookie: 'dark', prefersColorScheme: 'light' }), {
		preference: 'dark',
		theme: 'dark',
	});
	assert.deepEqual(
		resolveAdminTheme({ cookie: 'automatic', prefersColorScheme: 'dark' }),
		{ preference: 'automatic', theme: 'dark' },
	);
	assert.deepEqual(resolveAdminTheme({ prefersColorScheme: 'dark' }), {
		preference: 'automatic',
		theme: 'dark',
	});
	assert.deepEqual(resolveAdminTheme({ cookie: 'automatic' }), {
		preference: 'automatic',
		theme: 'light',
	});
});

it('reads the theme preference cookie and Sec-CH-Prefers-Color-Scheme header', () => {
	const cookies = {
		get(name: string) {
			return name === ADMIN_THEME_KEY ? { value: 'automatic' } : undefined;
		},
	};
	assert.deepEqual(
		resolveAdminThemeFromRequest(cookies, new Headers({ 'Sec-CH-Prefers-Color-Scheme': 'dark' })),
		{ preference: 'automatic', theme: 'dark' },
	);
	assert.deepEqual(
		resolveAdminThemeFromRequest(
			{ get: () => ({ value: 'light' }) },
			new Headers({ 'Sec-CH-Prefers-Color-Scheme': 'dark' }),
		),
		{ preference: 'light', theme: 'light' },
	);
});

it('persists only valid admin theme preferences in the cookie', async () => {
	const cookies: Array<[string, string, Record<string, unknown>]> = [];
	const call = (value: unknown) =>
		savePreference({
			request: new Request('http://localhost/api/admin/preferences', {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ key: ADMIN_THEME_KEY, value }),
			}),
			cookies: { set: (...args: [string, string, Record<string, unknown>]) => cookies.push(args) },
			session: undefined,
		} as any);

	const accepted = await call('dark');
	assert.equal(accepted.status, 200);
	assert.deepEqual(cookies[0], [
		ADMIN_THEME_KEY,
		'dark',
		{ path: '/', sameSite: 'lax', maxAge: 60 * 60 * 24 * 365, httpOnly: true },
	]);
	assert.equal((await call('auto')).status, 400);
	assert.equal((await call(42)).status, 400);
});

it('renders theme attributes and bootstrap on admin layouts', () => {
	const adminLayout = read('../packages/astro/src/layouts/AdminLayout.astro');
	const authLayout = read('../packages/astro/src/layouts/AuthLayout.astro');
	const unauthorized = read('../packages/astro/src/pages/admin/unauthorized.astro');
	const init = read('../packages/astro/src/components/admin/AdminThemeInit.astro');

	for (const source of [adminLayout, authLayout, unauthorized]) {
		assert.ok(source.includes('resolveAdminThemeFromRequest'));
		assert.ok(source.includes('data-theme={adminTheme.theme}'));
		assert.ok(source.includes('data-theme-preference={adminTheme.preference}'));
		assert.ok(source.includes('<AdminThemeInit />'));
	}
	assert.ok(init.includes('data-theme-preference'));
	assert.ok(init.includes('prefers-color-scheme: dark'));
});

it('defines Payload light and dark theme variables in admin.css', () => {
	const css = read('../packages/astro/src/styles/admin.css');
	assert.ok(css.includes('--diff-delete-pill-bg: var(--theme-error-200);'));
	assert.ok(css.includes('--diff-create-link-color: var(--theme-success-600);'));
	assert.ok(css.includes('html[data-theme="dark"]'));
	assert.ok(css.includes('--color-base-900'));
	assert.ok(css.includes('--theme-elevation-0: var(--color-base-900);'));
	assert.ok(css.includes('--theme-elevation-1000: var(--color-base-0);'));
	assert.ok(css.includes('--theme-bg: var(--theme-elevation-0);'));
	assert.ok(css.includes('--theme-text: var(--theme-elevation-1000);'));
	assert.ok(css.includes('--theme-input-bg: var(--theme-elevation-50);'));
	assert.ok(css.includes('--theme-overlay: #050505bf;'));
	assert.ok(css.includes('color-scheme: dark;'));
	assert.ok(css.includes('--theme-success-50: var(--color-success-950);'));
	assert.ok(css.includes('--theme-warning-50: var(--color-warning-950);'));
	assert.ok(css.includes('--theme-error-50: var(--color-error-950);'));
	assert.ok(css.includes('--diff-delete-pill-color: var(--theme-error-650);'));
	// Payload no invierte el shade 500 en dark mode.
	const darkBlock = css.slice(css.indexOf('html[data-theme="dark"]', css.indexOf('@layer flexicms-default')));
	const darkThemeBlock = darkBlock.slice(darkBlock.indexOf('--theme-border-color'));
	assert.ok(!darkThemeBlock.includes('--theme-elevation-500:'));
	assert.ok(!darkThemeBlock.includes('--theme-success-500:'));
});
