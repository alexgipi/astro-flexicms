import { it } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compile } from 'svelte/compiler';
import { buildSortableOptions } from '@flexicms/core/admin/sortable';

const source = readFileSync('../packages/astro/src/components/admin/RelationshipField.svelte', 'utf8');
compile(source, { filename: 'RelationshipField.svelte', generate: 'server' });
const defaultListOptions = buildSortableOptions({ handle: '.rf-tag' }, () => undefined);
assert.equal('draggable' in defaultListOptions, false, 'omite draggable undefined para conservar el selector predeterminado de SortableJS');
assert.equal(defaultListOptions.handle, '.rf-tag');
const filteredListOptions = buildSortableOptions(
	{ handle: '.rf-tag', filter: 'button', preventOnFilter: false },
	() => undefined,
);
assert.equal(filteredListOptions.filter, 'button');
assert.equal(filteredListOptions.preventOnFilter, false);
const hydrationStart = source.indexOf('// Edit forms can intentionally request');
const pickerEffectStart = source.indexOf("$effect(() => {\n\t\tif (!dropdownOpen)", hydrationStart);
const hydrationBlock = source.slice(hydrationStart, pickerEffectStart);

assert.ok(source.includes("fetch('/api/admin/relationship-field/options'"), 'hidrata usando el endpoint Admin existente');
assert.ok(source.includes('selected: unresolved'), 'solicita referencias seleccionadas sin título o metadata de edición');
assert.ok(source.includes('hydratedDocs = next'), 'guarda los docs para presentación sin mutar el draft');
assert.ok(source.includes("return hydratingRefs[key] ? 'Cargando…' : ref.id"), 'usa ID como fallback si no puede leer el documento');
assert.ok(hydrationBlock.length > 0 && !hydrationBlock.includes('oninput('), 'la hidratación visual no modifica el ID del draft');
assert.ok(source.includes('class="rf-dropdown"') && source.includes('rf-caret'), 'usa un dropdown flotante abierto con caret');
assert.ok(source.includes('class="rf-input-trigger"') && source.includes('onclick={togglePicker}'), 'el área de entrada también abre el dropdown');
assert.ok(source.includes('!isSelected({ relationTo: target, id: docId })'), 'oculta del dropdown los documentos ya seleccionados');
assert.ok(source.includes('use:sortableList={{') && source.includes("handle: '.rf-tag'") && source.includes("filter: 'button'") && source.includes('function onSortableEnd'), 'permite reordenar tags animados con SortableJS sin bloquear sus botones');
assert.ok(source.includes('targetCollection: targetSlug') && source.includes("action: 'create'"), 'el botón + abre create de la colección activa en el drawer');
assert.ok(source.includes('class="rf-create"') && source.includes('onclick={openCreate}'), 'el botón + se conecta al formulario embebido');
assert.ok(source.includes("action: 'edit'") && source.includes('onclick={(event) => openEdit(ref, event, index)}'), 'el icono Edit abre el target seleccionado en el drawer');
assert.ok(source.includes('selectedDocsEditable') && source.includes('item.canEdit === true'), 'la UI refleja el permiso de edición autorizado por servidor');
assert.ok(!source.includes('target="_blank"') && !source.includes('/admin/c/${encodeURIComponent(target)}/create'), 'relationship ya no navega a otra pestaña para editar/crear');
assert.ok(!source.includes('<dialog') && !source.includes('Cambiar selección') && !source.includes('Mover hacia arriba'), 'no conserva el modal ni las flechas de orden');
console.log('RelationshipField hydration and picker checks passed.');

it('relationship-field-hydration-check checks', () => {});
