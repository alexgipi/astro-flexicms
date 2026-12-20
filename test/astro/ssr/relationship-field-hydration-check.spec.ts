import { it } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compile } from 'svelte/compiler';
import { buildSortableOptions } from '@flexicms/core/admin/sortable';

it('RelationshipField: hidratación y picker', async () => {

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
assert.ok(source.includes("return hydratingRefs[key] ? t('fields.loading') : ref.id"), 'usa ID como fallback si no puede leer el documento');
assert.ok(hydrationBlock.length > 0 && !hydrationBlock.includes('oninput('), 'la hidratación visual no modifica el ID del draft');
assert.ok(source.includes('class="rf-dropdown"') && source.includes('rf-caret'), 'usa un dropdown flotante abierto con caret');
assert.ok(source.includes('class="rf-placeholder"') && source.includes('onclick={togglePicker}'), 'el placeholder abre el dropdown cuando no hay selección');
assert.ok(!source.includes('rf-input-trigger'), 'no conserva el botón espaciador que rompía el layout de los tags');
assert.ok(source.includes('rf-tag-ancestors') && source.includes('rf-tag-leaf') && source.includes('.join(\' → \')'), 'los tags jerárquicos muestran la ruta raíz → actual');
assert.ok(source.includes('const availableDocs = $derived(docs.filter((doc) => idFrom(doc.id) !== undefined));'), 'todas las opciones permanecen visibles, también la seleccionada');
assert.ok(source.includes('aria-selected={optionSelected(doc)}') && source.includes('rf-option-checkbox'), 'todas las opciones muestran su checkbox con el estado');
assert.ok(source.includes('if (!hasMany) {\n\t\t\tdropdownOpen = false;'), 'seleccionar en hasMany no cierra el dropdown');
assert.ok(source.includes('// En single, volver a pulsar la seleccionada la mantiene'), 'single conserva la selección al volver a pulsarla');
assert.ok(source.includes('const requestSelected = untrack(() => selected.map('), 'marcar/desmarcar no refetcha las opciones ni pierde foco');
assert.ok(source.includes('use:sortableList={{') && source.includes("handle: '.rf-tag'") && source.includes("filter: 'button'") && source.includes('function onSortableEnd'), 'permite reordenar tags animados con SortableJS sin bloquear sus botones');
assert.ok(source.includes('targetCollection: targetSlug') && source.includes("action: 'create'"), 'el botón + abre create de la colección activa en el drawer');
assert.ok(source.includes('class="rf-create"') && source.includes('onclick={openCreate}'), 'el botón + se conecta al formulario embebido');
assert.ok(source.includes("action: 'edit'") && source.includes('onclick={(event) => openEdit(ref, event, index)}'), 'el icono Edit abre el target seleccionado en el drawer');
assert.ok(source.includes('selectedDocsEditable') && source.includes('item.canEdit === true'), 'la UI refleja el permiso de edición autorizado por servidor');
assert.ok(!source.includes('target="_blank"') && !source.includes('/admin/c/${encodeURIComponent(target)}/create'), 'relationship ya no navega a otra pestaña para editar/crear');
assert.ok(!source.includes('<dialog') && !source.includes('Cambiar selección') && !source.includes('Mover hacia arriba'), 'no conserva el modal ni las flechas de orden');
});

it('RelationshipField: cache de opciones y picker sin parpadeos', () => {
const source = readFileSync('../packages/astro/src/components/admin/RelationshipField.svelte', 'utf8');
compile(source, { filename: 'RelationshipField.svelte', generate: 'server' });

assert.ok(source.includes('optionsCache') && source.includes('cacheVersion'), 'cachea las opciones por target/búsqueda');
assert.ok(source.includes('if (cached) {\n\t\t\tdocs = cached.docs;'), 'reabrir el dropdown renderiza el cache sin fetch');
assert.ok(source.includes('REVALIDATE_AFTER_MS'), 'el cache caducado se revalida en silencio');
assert.ok(source.includes('if (!dropdownOpen) {\n\t\t\t// Cerrado solo se piden los targets una vez'), 'cerrado solo se piden los targets una vez');
assert.ok(source.includes('const body = untrack(() => JSON.stringify({'), 'data/sibling no participan en el tracking del fetch de opciones');
assert.ok(source.includes('void loadOptions({ includeDocs: true, relationTo: requestTarget, search: requestSearch })'), 'el fetch de opciones se centraliza en loadOptions');
assert.ok(source.includes('loading && docs.length === 0'), 'no muestra loading encima de una lista ya renderizada');
assert.ok(source.includes('invalidateOptions();'), 'crear/borrar desde el drawer invalida el cache de opciones');
assert.ok(
    !source.includes("|| selectedDocsEditable[refKey(ref)] === undefined"),
    'marcar/desmarcar un checkbox no dispara hidratación extra: solo se hidratan refs sin título',
);
assert.ok(source.includes('function onControlClick') && source.includes("closest('button, input, select, .rf-tag')"), 'click en cualquier zona libre del selector abre el dropdown');
assert.ok(source.indexOf('class="rf-option-indent"') < source.indexOf('class="rf-option-checkbox"'), 'la indentación del árbol va antes del checkbox');
assert.ok(source.includes('TREE_LEVEL_MARKER'), 'reutiliza el marcador de niveles de collection-tree');
});
