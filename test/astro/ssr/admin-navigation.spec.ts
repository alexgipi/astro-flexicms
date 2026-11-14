import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { it } from 'vitest';
import { compile } from 'svelte/compiler';
import { resolveConfiguredLabel } from '@flexicms/core/flexi/labels';
import { PUT as savePreference } from '../../../packages/astro/src/pages/api/admin/preferences';

it('Admin navigation: shares localized groups and preserves default sections', () => {
	const sidebarPath = '../packages/astro/src/components/admin/Sidebar.svelte';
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
	assert.ok(layout.includes('accessibleCollections(flexicmsConfig, currentUser, Astro.locals)'));
});

it('Admin navigation: persists per-group collapse state alongside existing preferences', async () => {
	const saved: Array<[string, string]> = [];
	const response = await savePreference({
		request: new Request('http://localhost/api/admin/preferences', {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				key: 'flexicms-admin-sidebar',
				value: { collections: false, globals: true, groups: { Content: false, open: true, ignored: 'false' }, navOpen: false },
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
		navOpen: false,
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
