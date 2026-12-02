import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { it } from 'vitest';
import { compile } from 'svelte/compiler';
import { buildGroupedAdminNavigation } from '../../../packages/astro/src/lib/admin-navigation-model';

it('Dashboard: compila cards por tipo y cards de grupos localizados mixtos', () => {
	const source = readFileSync('../packages/astro/src/components/admin/Dashboard.svelte', 'utf8');
	compile(source, { filename: 'Dashboard.svelte', generate: 'server' });
	assert.ok(source.includes('buildGroupedAdminNavigation'));
	assert.ok(source.includes('defaultCollections'));
	assert.ok(source.includes('defaultGlobals'));
	assert.ok(source.includes('{#each groupedSections as section (section.label)}'));
	assert.ok(source.includes('{#each section.entries as entry (`${entry.kind}:${entry.slug}`)}'));

	const sections = buildGroupedAdminNavigation(
		[
			{ slug: 'posts', labels: { plural: { en: 'Posts', es: 'Artículos' } }, admin: { group: { en: 'Content', es: 'Contenido' } } },
			{ slug: 'pages', labels: { plural: 'Pages' } },
		],
		[
			{ slug: 'settings', label: 'Settings', admin: { group: { en: 'Content', es: 'Contenido' } } },
			{ slug: 'footer', label: 'Footer' },
		],
		'es',
		'en',
	);
	assert.equal(sections.length, 1);
	assert.equal(sections[0].label, 'Contenido');
	assert.deepEqual(sections[0].entries.map(({ kind, slug }) => `${kind}:${slug}`), [
		'collection:posts',
		'global:settings',
	]);
	assert.equal(sections[0].entries[0].label, 'Artículos');
});

it('Dashboard: el index conserva group para agrupar y excluye group false', () => {
	const page = readFileSync('../packages/astro/src/pages/admin/index.astro', 'utf8');
	assert.match(page, /accessible\.filter\(\s*\(collection\) => collection\.admin\?\.group !== false,?\s*\)/);
	assert.match(page, /visible\.filter\(\s*\(global\) => global\.admin\?\.group !== false,?\s*\)/);
	assert.ok(page.includes('collections={dashboardCollections}'));
	assert.ok(page.includes('globals={dashboardGlobals}'));
});
