import { it } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

it('Admin: colecciones sin access.read desaparecen del sidebar y del Dashboard', () => {
	const layout = readFileSync('../packages/astro/src/layouts/AdminLayout.astro', 'utf8');
	const dashboard = readFileSync('../packages/astro/src/pages/admin/index.astro', 'utf8');
	const helper = readFileSync('../packages/astro/src/lib/admin-collections.ts', 'utf8');

	assert.ok(layout.includes('accessibleCollections'), 'AdminLayout debe usar el helper de colecciones accesibles');
	assert.ok(dashboard.includes('accessibleCollections'), 'Dashboard debe usar el helper de colecciones accesibles');
	assert.ok(helper.includes('resolveAccess({ owner: collection, operation: "read", req })'), 'El helper debe evaluar access.read');
	assert.ok(helper.includes('if (read === false) return null;'), 'Las colecciones con read:false deben filtrarse');
});

it('Admin: lectura denegada muestra pantalla localizada de Not found', () => {
	const page = readFileSync('../packages/astro/src/pages/admin/c/[collection].astro', 'utf8');

	assert.ok(page.includes('t("admin.nothingFound")'), 'Debe usar la clave nothingFound');
	assert.ok(page.includes('t("admin.nothingFoundDescription")'), 'Debe usar la clave nothingFoundDescription');
	assert.ok(page.includes('t("admin.backToDashboardButton")'), 'Debe usar la clave backToDashboardButton');
	assert.ok(page.includes('titleKey={readDenied || !title ? "admin.notFound" : undefined}'), 'El titleKey debe ser notFound cuando readDenied');
	assert.ok(page.includes('t("admin.notFound")'), 'El breadcrumb debe usar notFound');
});

it('Translations: claves de not-found presentes en los 4 idiomas', () => {
	for (const lang of ['en', 'es', 'ca', 'fr']) {
		const source = readFileSync(`../packages/translations/src/languages/${lang}.ts`, 'utf8');
		assert.ok(source.includes('nothingFound:'), `${lang} debe tener nothingFound`);
		assert.ok(source.includes('nothingFoundDescription:'), `${lang} debe tener nothingFoundDescription`);
		assert.ok(source.includes('backToDashboardButton:'), `${lang} debe tener backToDashboardButton`);
	}
});