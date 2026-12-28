import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { it } from 'vitest';
import { compile } from 'svelte/compiler';
import { resolveConfiguredLabel } from '@flexicms/core/flexi/labels';
import { PUT as savePreference } from '../../../packages/astro/src/pages/api/admin/preferences';

it('Admin navigation: shares localized groups and preserves default sections', () => {
	const sidebarPath = '../packages/astro/src/components/admin/Sidebar/Sidebar.svelte';
	const sidebar = readFileSync(sidebarPath, 'utf8');
	compile(sidebar, { filename: 'Sidebar.svelte', generate: 'server' });
	assert.ok(sidebar.includes('groupedSections'));
	assert.ok(sidebar.includes('buildGroupedAdminNavigation'));
	assert.ok(sidebar.includes('defaultCollections'));
	assert.ok(sidebar.includes('defaultGlobals'));
	assert.ok(sidebar.includes('col.admin?.group === undefined'));
	assert.ok(sidebar.includes('global.admin?.group === undefined'));
	assert.ok(sidebar.includes('onclick={() => toggleGroup(section)}'));
	assert.ok(sidebar.includes('aria-expanded={isGroupOpen(section)}'));
	assert.ok(sidebar.includes('data-open={isGroupOpen(section)}'));
	assert.ok(sidebar.includes('{#if isGroupOpen(section)}'));
	assert.ok(sidebar.includes('stableIDs.has(key)'), 'only stable group IDs initialize the new preference state');
	assert.ok(sidebar.includes('section.preferenceIDs'), 'group state is keyed by config identity rather than localized section label');
	assert.ok(sidebar.includes('section.legacyLabels'), 'previous label-keyed preferences are migrated');
	const navigationModel = readFileSync('../packages/astro/src/lib/admin-navigation-model.ts', 'utf8');
	assert.ok(navigationModel.includes('group === false'));
	assert.equal(resolveConfiguredLabel({ en: 'Content', es: 'Contenido' }, 'es', 'en', 'Content'), 'Contenido');
	assert.equal(resolveConfiguredLabel({ en: 'Content' }, 'fr', 'en', 'Content'), 'Content');

	const layout = readFileSync('../packages/astro/src/layouts/AdminLayout.astro', 'utf8');
	assert.ok(layout.includes('visibleGlobals(flexicmsConfig, currentUser, Astro.locals)'));
	assert.ok(layout.includes('accessibleCollections('));
});

it('Admin navigation: the mobile sidebar is an off-canvas drawer with a dismiss backdrop', () => {
	const layout = readFileSync('../packages/astro/src/layouts/AdminLayout.astro', 'utf8');
	const toggle = readFileSync('../packages/astro/src/components/admin/Sidebar/SideBarToggle.svelte', 'utf8');
	const sidebar = readFileSync('../packages/astro/src/components/admin/Sidebar/Sidebar.svelte', 'utf8');
	const shell = readFileSync('../packages/astro/src/lib/admin-nav-shell.ts', 'utf8');

	compile(toggle, { filename: 'SideBarToggle.svelte', generate: 'server' });

	assert.ok(shell.includes('syncAdminNavShell'), 'one helper keeps shell classes in sync');
	assert.ok(toggle.includes('syncAdminNavShell(navOpen)'));
	assert.ok(layout.includes('position: fixed'), 'the sidebar leaves the flow on mobile');
	assert.ok(layout.includes('translateX(-100%)'), 'the closed drawer is off-canvas');
	assert.ok(layout.includes('.admin-shell-sidebar.sidebar-nav--open'));
	assert.ok(layout.includes('transform: translateX(0)'));
	assert.ok(toggle.includes('admin-sidebar-backdrop'), 'tap outside dismisses the drawer');
	assert.ok(sidebar.includes('height: 100%;'), 'the drawer fills its fixed wrapper');
	assert.ok(!sidebar.includes('border-bottom: 1px solid var(--admin-border)'), 'no full-width stacked bar on mobile');
});

it('Admin navigation: persists per-group collapse state alongside existing preferences', async () => {
	const saved: Array<[string, string]> = [];
	const response = await savePreference({
		request: new Request('http://localhost/api/admin/preferences', {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				key: 'flexicms-admin-sidebar',
				value: { collections: false, globals: true, groups: { Content: false, open: true, ignored: 'false' } },
			}),
		}),
		cookies: { set: (key: string, value: string) => saved.push([key, value]) },
		session: undefined,
	} as any);
	assert.equal(response.status, 200);
	assert.equal(saved[0][0], 'flexicms-admin-sidebar');
	assert.deepEqual(JSON.parse(saved[0][1]), {
		collections: false,
		globals: true,
		groups: { Content: false },
	});
});

it('Admin hidden: guards direct nested routes on the server and does not serialize callbacks', () => {
	const middleware = readFileSync('../packages/astro/src/middleware.ts', 'utf8');
	const helper = readFileSync('../packages/astro/src/lib/admin-navigation.ts', 'utf8');
	const collections = readFileSync('../packages/astro/src/lib/admin-collections.ts', 'utf8');
	const collectionPage = readFileSync('../packages/astro/src/pages/admin/c/[collection].astro', 'utf8');
	assert.ok(middleware.includes('isHiddenAdminResourcePath(config, pathname, context.locals.user ?? null, context.locals)'));
	assert.ok(middleware.includes('!isCollectionListPath(pathname)'), 'the collection list is rendered by its existing not-found UI');
	assert.ok(middleware.includes("new Response('Not Found', { status: 404"));
	assert.ok(collectionPage.includes('let readDenied = Boolean(coll && isAdminResourceHidden(coll, user, Astro.locals))'));
	assert.ok(collectionPage.includes('if (coll && !readDenied)'), 'hidden collections skip the SSR data query');
	assert.ok(helper.includes('configured(user)'));
	assert.ok(helper.includes('hidden = true;'));
	assert.ok(collections.includes('isAdminResourceHidden(collection, user, requestLocals)'));
	assert.ok(!readFileSync('../packages/astro/src/layouts/AdminLayout.astro', 'utf8').includes('admin.hidden'));
});

it('Admin navigation: el sidebar se cierra automáticamente en pantallas compactas sin tocar el width', () => {
	const toggle = readFileSync('../packages/astro/src/components/admin/Sidebar/SideBarToggle.svelte', 'utf8');
	const shell = readFileSync('../packages/astro/src/lib/admin-nav-shell.ts', 'utf8');

	compile(toggle, { filename: 'SideBarToggle.svelte', generate: 'server' });

	assert.ok(shell.includes('NAV_COMPACT_BREAKPOINT_PX = 1024'));
	assert.ok(shell.includes('NAV_COMPACT_MEDIA_QUERY'));
	assert.ok(toggle.includes('NAV_COMPACT_MEDIA_QUERY'));
	assert.ok(toggle.includes('window.matchMedia'));
	assert.ok(toggle.includes('addEventListener("change"'));
	assert.ok(toggle.includes('syncAdminNavShell(false)'));
	assert.ok(toggle.includes('persist();'));
});

it('Admin navigation: the header toggle replaces the sticky wrapper on narrow screens', () => {
	const layout = readFileSync('../packages/astro/src/layouts/AdminLayout.astro', 'utf8');
	const toggle = readFileSync('../packages/astro/src/components/admin/Sidebar/SideBarToggle.svelte', 'utf8');

	compile(toggle, { filename: 'SideBarToggle.svelte', generate: 'server' });

	const header = layout.indexOf('<header class="admin-header');
	const headerToggle = layout.indexOf('variant="header"');
	const breadcrumb = layout.indexOf('class="admin-breadcrumb"');
	assert.ok(header < headerToggle && headerToggle < breadcrumb, 'header toggle must sit inside .admin-header before .admin-breadcrumb');
	assert.ok(toggle.includes('class:admin-header-nav-toggler={variant === "header"}'));
	assert.ok(toggle.includes('.admin-header-nav-toggler {\n        display: none;'), 'header toggle is hidden by default');
	assert.ok(toggle.includes('@media (max-width: 768px)'));
	assert.ok(toggle.includes('.nav-toggler-wrapper {\n            display: none;'), 'the sticky wrapper hides on narrow screens');
	assert.ok(!toggle.includes('.admin-header-nav-toggler {\n        position:'), 'header toggle has no sticky positioning');
	assert.ok(!toggle.includes('margin-right: var(--admin-space-2)'), 'header toggle has no right margin');
	assert.ok(!toggle.includes('margin: var(--admin-space-2)'), 'the toggle button has no margin');
});
