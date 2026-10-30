import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compile } from 'svelte/compiler';

const component = readFileSync('./packages/astro/src/components/admin/VariantOptionsField.svelte', 'utf8');
const renderer = readFileSync('./packages/astro/src/components/admin/FieldRenderer.svelte', 'utf8');
const form = readFileSync('./packages/astro/src/components/admin/DocForm.svelte', 'utf8');
const editPage = readFileSync('./packages/astro/src/pages/admin/c/[collection]/[id].astro', 'utf8');
const createPage = readFileSync('./packages/astro/src/pages/admin/c/[collection]/create.astro', 'utf8');
compile(component, { filename: 'VariantOptionsField.svelte', generate: 'server' });
compile(renderer, { filename: 'FieldRenderer.svelte', generate: 'server' });
compile(form, { filename: 'DocForm.svelte', generate: 'server' });

assert.ok(component.includes("fetch('/api/admin/variant-options'"), 'el selector carga los tipos/opciones desde el endpoint Admin');
assert.ok(component.includes('{#each groups as group'), 'renderiza un selector por tipo');
assert.ok(component.includes('oninput(path, nextIDs)'), 'persiste IDs de opciones, no campos dinámicos');
assert.ok(component.includes('composeVariantTitle(productTitle, groups, nextIDs)'), 'recalcula el title al cambiar una opción');
assert.ok(renderer.includes("onTitleChange={(title) =>"), 'propaga el title calculado al draft del formulario');
assert.ok(renderer.includes("ownerCollection === 'variants' && field.name === 'options'"), 'solo reemplaza el control de variants.options');
assert.ok(renderer.includes('initialVariantOptions={variantOptionsInitial}'), 'mapea el bootstrap SSR al prop que consume el field especializado');
assert.ok(component.includes('initialVariantOptions?.productID === requestedProductID'), 'usa el bootstrap SSR y evita el fetch inicial del cliente');
assert.ok(form.includes('{variantOptionsInitial}'), 'DocForm transmite el bootstrap solo como estado de formulario');
assert.ok(editPage.includes('safeDoc.product = variantProductInitial'), 'el edit form SSR muestra la etiqueta sin alterar el draft/API');
assert.ok(editPage.includes('safeDoc.title = variantTitleInitial'), 'el edit form SSR deriva el title de producto y opciones seleccionadas');
assert.ok(editPage.includes('loadVariantOptionGroups'), 'el edit form precarga las opciones server-side');
assert.ok(createPage.includes('loadVariantOptionGroups'), 'el create contextual precarga las opciones server-side');
assert.ok(createPage.includes('variantOptionsInitial={variantOptionsInitial}'), 'el create form pasa las opciones SSR como prop efímera');
assert.ok(createPage.includes('initial = {'), 'create contextual prepara el título inicial server-side');
console.log('Variant options Admin component compiles with SSR bootstrap and client fallback.');
