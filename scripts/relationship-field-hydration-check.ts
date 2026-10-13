import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compile } from 'svelte/compiler';

const source = readFileSync('./src/components/admin/RelationshipField.svelte', 'utf8');
compile(source, { filename: 'RelationshipField.svelte', generate: 'server' });
const hydrationStart = source.indexOf('// Edit forms can intentionally request');
const pickerEffectStart = source.indexOf("$effect(() => {\n\t\tif (!modalOpen)", hydrationStart);
const hydrationBlock = source.slice(hydrationStart, pickerEffectStart);

assert.ok(source.includes("fetch('/api/admin/relationship-field/options'"), 'hidrata usando el endpoint Admin existente');
assert.ok(source.includes('selected: unresolved'), 'solicita solo las relaciones seleccionadas sin título');
assert.ok(source.includes('hydratedDocs = next'), 'guarda los docs para presentación sin mutar el draft');
assert.ok(source.includes("return hydratingRefs[key] ? 'Cargando…' : ref.id"), 'usa ID como fallback si no puede leer el documento');
assert.ok(hydrationBlock.length > 0 && !hydrationBlock.includes('oninput('), 'la hidratación visual no modifica el ID del draft');
console.log('RelationshipField selected-reference hydration checks passed.');
