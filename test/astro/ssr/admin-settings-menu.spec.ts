import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { it } from 'vitest';
import { compile } from 'svelte/compiler';
import { discoverComponents } from '@flexicms/core/import-map/discover';

const settingsMenuPath = '../packages/astro/src/components/admin/Sidebar/SettingsMenu.svelte';
const sidebarPath = '../packages/astro/src/components/admin/Sidebar/Sidebar.svelte';

it('Admin settings menu: popup SSR-compilable, floating-ui y render ordenado de customs', () => {
	const source = readFileSync(settingsMenuPath, 'utf8');
	compile(source, { filename: 'SettingsMenu.svelte', generate: 'server' });

	assert.ok(source.includes(`from "@floating-ui/dom"`), 'SettingsMenu usa la dependencia floating-ui del proyecto');
	assert.ok(source.includes('autoUpdate(reference, floating'), 'el panel se reposiciona con autoUpdate');
	assert.ok(source.includes('computePosition(reference, floating'), 'el panel se posiciona con computePosition');
	assert.ok(source.includes('strategy: "fixed"'), 'la estrategia fixed evita el recorte del overflow del sidebar');
	assert.ok(
		source.includes('document.body.appendChild(floating)'),
		'el panel se portalea a <body> para escapar del stacking context del sidebar sticky y no quedar tras los campos del form',
	);
	assert.ok(
		source.includes('z-index: 1001'),
		'el z-index del panel supera el header sticky del DocForm (1000) y queda bajo el FormDrawer (1200)',
	);
	assert.ok(source.includes('placement: "top-start"'), 'el popup abre por encima del trigger alineado al inicio');
	assert.ok(
		source.includes('middleware: [') && source.includes('offset(6)') && source.includes('flip({ padding: 8 })') && source.includes('shift({ padding: 8 })'),
		'el panel usa offset, flip y shift como PerPageSelect',
	);
	assert.ok(
		source.includes('Array.isArray(settingsMenu)') && source.includes('[settingsMenu]'),
		'settingsMenu normaliza string y string[] a una lista ordenada',
	);
	assert.ok(
		source.includes('{#if menuComponents.length > 0}'),
		'el botón de engranaje se oculta cuando no hay componentes configurados',
	);
	assert.ok(
		source.includes('this={(importMap as Record<string, any>)[ref]}') && source.includes('{#each menuComponents as ref (ref)}'),
		'los componentes custom se resuelven por clave del import map en el orden de la configuración',
	);
	assert.ok(
		source.includes('{i18n}') && source.includes('{close}'),
		'los componentes custom reciben el contrato de props del slot: close() + i18n',
	);
	assert.ok(
		source.includes('!wrapperElement?.contains(event.target)') === false &&
			source.includes('if (wrapperElement?.contains(event.target)) return;') &&
			source.includes('if (panelElement?.contains(event.target)) return;'),
		'el popup solo se cierra por click externo: ni el trigger ni el panel portaleado cuentan como fuera',
	);
	assert.ok(
		source.includes(`event.key === "Escape"`),
		'el popup se cierra por Escape',
	);
	assert.ok(source.includes('triggerElement?.focus()'), 'al cerrar con Escape el foco vuelve al trigger');
	assert.ok(
		source.includes('aria-haspopup') && source.includes('aria-expanded={open}'),
		'el trigger expone aria-haspopup y aria-expanded',
	);
	assert.ok(
		source.includes('t("account.settingsTitle")'),
		'el aria-label del trigger usa la clave de traducción existente account.settingsTitle',
	);
});

it('Admin settings menu: wiring en Sidebar y AdminLayout', () => {
	const sidebar = readFileSync(sidebarPath, 'utf8');
	compile(sidebar, { filename: 'Sidebar.svelte', generate: 'server' });
	assert.ok(sidebar.includes('import SettingsMenu from "./SettingsMenu.svelte"'), 'el Sidebar importa el componente del menú');
	assert.ok(sidebar.includes('<SettingsMenu {settingsMenu} {i18n} />'), 'el footer del Sidebar delega el menú con sus props');
	assert.ok(!sidebar.includes('popup settings-menu-button'), 'el Sidebar ya no contiene el markup estático del engranaje');
	assert.ok(sidebar.includes('settingsMenu?: string | string[]'), 'la prop del Sidebar acepta referencia o lista ordenada');

	const layout = readFileSync('../packages/astro/src/layouts/AdminLayout.astro', 'utf8');
	assert.ok(
		layout.includes('settingsMenu={') && layout.includes('flexicmsConfig.admin?.components?.settingsMenu'),
		'AdminLayout pasa admin.components.settingsMenu al Sidebar',
	);
});

it('Admin settings menu: descubrimiento del import map cubre string y array', () => {
	const base = {
		name: 'test',
		collections: [],
		globals: [],
		db: {} as any,
	};
	const single = discoverComponents({
		...base,
		admin: { components: { settingsMenu: '/src/admin/SingleSettingsItem.svelte' } },
	} as any);
	assert.deepEqual(
		single.map((d) => d.normalizedKey),
		['/src/admin/SingleSettingsItem.svelte'],
		'una referencia única se descubre y normaliza',
	);

	const ordered = discoverComponents({
		...base,
		admin: {
			components: {
				settingsMenu: [
					'/src/admin/SettingsMenuLink.svelte',
					'/src/admin/SettingsMenuInfo.svelte',
				],
			},
		},
	} as any);
	assert.deepEqual(
		ordered.map((d) => d.normalizedKey).sort(),
		['/src/admin/SettingsMenuInfo.svelte', '/src/admin/SettingsMenuLink.svelte'],
		'una lista de referencias se descubre completa',
	);
});

it('Admin settings menu: ejemplo consumidor en templates/basic', () => {
	const config = readFileSync('../templates/basic/flexicms.config.ts', 'utf8');
	assert.ok(
		config.includes('settingsMenu: [') &&
			config.includes('"/src/admin-custom-components/SettingsMenuLink.svelte"') &&
			config.includes('"/src/admin-custom-components/SettingsMenuInfo.svelte"'),
		'la config del template declara el slot settingsMenu con los dos ejemplos',
	);
	const importMap = readFileSync('../templates/basic/importMap.js', 'utf8');
	assert.ok(
		importMap.includes("'/src/admin-custom-components/SettingsMenuLink.svelte'") &&
			importMap.includes("'/src/admin-custom-components/SettingsMenuInfo.svelte'"),
		'el import map generado registra los componentes de ejemplo',
	);
	const link = readFileSync('../templates/basic/src/admin-custom-components/SettingsMenuLink.svelte', 'utf8');
	assert.ok(link.includes('close'), 'el ejemplo de enlace demuestra el contrato close()');
	assert.ok(
		link.includes('var(--theme-elevation-100)') && !link.includes('#f3f4f6'),
		'el hover del enlace usa una variable del tema compatible con light/dark',
	);
});

it('Root components: orden de arrays y compilación SSR en cada superficie implementada', () => {
	const surfaces = [
		['../packages/astro/src/components/admin/Dashboard.svelte', 'Dashboard.svelte', 'beforeComponents'],
		['../packages/astro/src/components/admin/Dashboard.svelte', 'Dashboard.svelte', 'afterComponents'],
		['../packages/astro/src/components/admin/LoginForm.svelte', 'LoginForm.svelte', 'beforeComponents'],
		['../packages/astro/src/components/admin/LoginForm.svelte', 'LoginForm.svelte', 'afterComponents'],
		['../packages/astro/src/components/admin/Sidebar/Sidebar.svelte', 'Sidebar.svelte', 'beforeNavComponents'],
		['../packages/astro/src/components/admin/Sidebar/Sidebar.svelte', 'Sidebar.svelte', 'afterNavComponents'],
		['../packages/astro/src/components/admin/HeaderActionsWrapper.svelte', 'HeaderActionsWrapper.svelte', 'actionComponents'],
		['../packages/astro/src/components/admin/CustomHeaderWrapper.svelte', 'CustomHeaderWrapper.svelte', 'headerComponents'],
	] as const;
	const sources = new Map<string, string>();
	for (const [path, filename, list] of surfaces) {
		if (!sources.has(path)) {
			const source = readFileSync(path, 'utf8');
			compile(source, { filename, generate: 'server' });
			sources.set(path, source);
		}
		const source = sources.get(path)!;
		assert.ok(
			source.includes(`Array.isArray(`) && source.includes(`{#each ${list} as ref (ref)}`),
			`${filename} normaliza string|string[] y renderiza ${list} en el orden de la configuración`,
		);
		assert.ok(
			source.includes('(importMap as Record<string, any>)[ref]'),
			`${filename} resuelve cada referencia desde el import map`,
		);
	}
});

