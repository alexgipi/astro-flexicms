import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compile } from 'svelte/compiler';

const source = readFileSync('./src/components/admin/RelationshipField.svelte', 'utf8');
compile(source, { filename: 'RelationshipField.svelte', generate: 'server' });
const hydrationStart = source.indexOf('// Edit forms can intentionally request');
const pickerEffectStart = source.indexOf("$effect(() => {\n\t\tif (!dropdownOpen)", hydrationStart);
const hydrationBlock = source.slice(hydrationStart, pickerEffectStart);

assert.ok(source.includes("fetch('/api/admin/relationship-field/options'"), 'hidrata usando el endpoint Admin existente');
assert.ok(source.includes('selected: unresolved'), 'solicita solo las relaciones seleccionadas sin título');
assert.ok(source.includes('hydratedDocs = next'), 'guarda los docs para presentación sin mutar el draft');
assert.ok(source.includes("return hydratingRefs[key] ? 'Cargando…' : ref.id"), 'usa ID como fallback si no puede leer el documento');
assert.ok(hydrationBlock.length > 0 && !hydrationBlock.includes('oninput('), 'la hidratación visual no modifica el ID del draft');
assert.ok(source.includes('class="rf-dropdown"') && source.includes('rf-caret'), 'usa un dropdown flotante abierto con caret');
assert.ok(source.includes('class="rf-input-trigger"') && source.includes('onclick={togglePicker}'), 'el área de entrada también abre el dropdown');
assert.ok(source.includes('!isSelected({ relationTo: target, id: docId })'), 'oculta del dropdown los documentos ya seleccionados');
assert.ok(source.includes('draggable={hasMany && sortable && !disabled}') && source.includes('ondrop={(event) => onDrop(event, index)}'), 'permite reordenar tags con drag and drop');
assert.ok(source.includes('`/admin/c/${encodeURIComponent(target)}/create`'), 'el botón + crea en la colección activa');
assert.ok(source.includes('target="_blank"') && source.includes('aria-label={`Editar ${title} en una pestaña nueva`}'), 'el icono de editar abre el documento en otra pestaña');
assert.ok(!source.includes('<dialog') && !source.includes('Cambiar selección') && !source.includes('Mover hacia arriba'), 'no conserva el modal ni las flechas de orden');
console.log('RelationshipField hydration and picker checks passed.');
