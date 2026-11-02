import { it } from 'vitest';
/**
 * Verifica el contrato, metadata y layout de `admin.position` (spec
 * `specs/admin/field-sidebar`). Ejecutar con `pnpm test:admin-field-sidebar`.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compile } from 'svelte/compiler';

import { toNestedFieldMeta } from '@flexicms/core/admin/form-meta';
import { partitionFormFieldsByPosition } from '@flexicms/core/admin/field-form';
import { validateConfig } from '@flexicms/core/flexi/config-helpers';
import { toClientField } from '@flexicms/core/flexi/client-field';
import type { Collection, CollectionField, FlexiCmsConfig } from '@flexicms/core/flexi/types';

const slug = 'admin-sidebar-test';
const fixtureConfig: FlexiCmsConfig = {
	name: 'admin-sidebar-test',
	db: {} as FlexiCmsConfig['db'],
	collections: [],
};
const withFields = (fields: CollectionField[]): FlexiCmsConfig => ({
	...fixtureConfig,
	collections: [{ slug, label: 'Admin sidebar test', fields } as Collection],
});

const fields = [
	{ name: 'implicitMain', type: 'text' },
	{ name: 'explicitMain', type: 'text', admin: { position: 'main' } },
	{ name: 'inSidebar', type: 'text', admin: { position: 'sidebar' } },
] as CollectionField[];

assert.deepEqual(validateConfig(withFields(fields)), [], 'main omitido/expreso y sidebar son valores válidos');
assert.equal(toClientField(fields[0]).admin?.position, undefined, 'la ausencia sigue omitida en la metadata cliente');
assert.equal(toClientField(fields[1]).admin?.position, 'main');
assert.equal(toClientField(fields[2]).admin?.position, 'sidebar');

const implicitMeta = await toNestedFieldMeta(fields[0]);
const sidebarMeta = await toNestedFieldMeta(fields[2]);
assert.equal(implicitMeta.position, undefined, 'la metadata no necesita materializar main');
assert.equal(sidebarMeta.position, 'sidebar', 'toNestedFieldMeta transmite la posición');

const nestedSidebar = await toNestedFieldMeta({
	name: 'seo',
	type: 'group',
	label: 'SEO',
	fields: [{ ...fields[2], name: 'nestedSidebar' }],
} as CollectionField);
const columns = partitionFormFieldsByPosition([
	implicitMeta,
	await toNestedFieldMeta(fields[1]),
	nestedSidebar,
	sidebarMeta,
]);
assert.deepEqual(columns.mainFields.map((field) => field.name), ['implicitMain', 'explicitMain', 'seo']);
assert.deepEqual(columns.sidebarFields.map((field) => field.name), ['inSidebar']);
assert.equal(columns.mainFields[2], nestedSidebar, 'el contenedor raíz se conserva íntegro en main');
assert.equal(columns.mainFields[2]?.fields?.[0]?.position, 'sidebar', 'no se extraen descendientes al sidebar');

for (const invalidPosition of ['left', 'center', 'right', 'fill', null, 1]) {
	const invalid = {
		name: 'invalidPosition',
		type: 'text',
		admin: { position: invalidPosition },
	} as unknown as CollectionField;
	const errors = validateConfig(withFields([invalid]));
	assert.ok(
		errors.some((error) => error.includes('admin.position debe ser')),
		`validateConfig debe rechazar admin.position=${String(invalidPosition)}`,
	);
}

const docForm = readFileSync('../packages/astro/src/components/admin/DocForm.svelte', 'utf8');
compile(docForm, { filename: 'DocForm.svelte', generate: 'server' });
assert.match(docForm, /partitionFormFieldsByPosition\(fields\)/);
assert.match(docForm, /fieldColumns\.mainFields/);
assert.match(docForm, /fieldColumns\.sidebarFields/);
assert.match(docForm, /if hasRenderableSidebarFields/);
assert.match(docForm, /<aside\s+class="admin-docform-sidebar"\s+aria-label=/);
assert.match(docForm, /grid-template-columns: minmax\(0, 2fr\) minmax\(16rem, 1fr\)/);
assert.match(docForm, /@media \(max-width: 56rem\)/);
assert.match(docForm, /for \(const f of effectiveRoot\)/, 'el body sigue recorriendo todos los campos efectivos');

console.log('Admin field sidebar: config, metadata, partition and responsive CSS checks passed');

it('admin-field-sidebar-test checks', () => {});
