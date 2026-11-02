import { it } from 'vitest';
/**
 * Checks estáticos del admin del field `upload`: los componentes se compilan con
 * `svelte/compiler` (sin navegador) y se verifica el contrato de la subida rápida:
 * controles escalares, editor JSON solo para `json` y bloqueo de los tipos
 * requeridos complejos con el mensaje que dirige a crear el documento destino.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { compile } from 'svelte/compiler';
import { requiredFieldBlockReason } from '@flexicms/core/admin/upload-required-fields';
import type { FormFieldMeta } from '@flexicms/core/admin/form-meta';

const adminDir = resolve('../packages/astro/src/components/admin');
const requiredFieldPath = resolve(adminDir, 'UploadRequiredField.svelte');
const referenceFieldPath = resolve(adminDir, 'UploadReferenceField.svelte');

async function compileComponent(path: string, name: string): Promise<{ source: string; code: string }> {
	const source = await readFile(path, 'utf8');
	const { js, warnings } = compile(source, { filename: path, name, generate: 'client' });
	const messages = warnings.filter((warning) => warning.code !== 'a11y_no_noninteractive_element_interactions');
	assert.deepEqual(messages, [], `${name} debe compilar sin warnings`);
	assert.ok(js.code.length > 0, `${name} debe generar código`);
	return { source, code: js.code };
}

const requiredField = await compileComponent(requiredFieldPath, 'UploadRequiredField');
const referenceField = await compileComponent(referenceFieldPath, 'UploadReferenceField');
console.log('[component] UploadRequiredField y UploadReferenceField compilan sin warnings');

// El campo requerido se resuelve con la misma regla que usa el componente.
assert.ok(requiredField.code.includes('requiredFieldBlockReason'));
assert.ok(referenceField.code.includes('requiredFieldBlockReason'));
assert.ok(referenceField.code.includes('serializeRequiredCreateFields'));

// El aviso de bloqueo se pinta en el DOM con rol de alerta y sin control editable.
assert.match(requiredField.source, /<p class="urf-blocked" role="alert">\{blockReason\}<\/p>/);
assert.match(requiredField.source, /\{:else if blockReason\}\s+<p class="urf-blocked"/);

// La rama del editor JSON solo se alcanza si no hay bloqueo.
assert.match(requiredField.source, /useJsonEditor = \$derived\(!blockReason && usesJsonRequiredFieldEditor\(field\)\)/);

// El submit y la selección de archivo quedan deshabilitados cuando hay bloqueo.
assert.match(referenceField.source, /disabled=\{!selectedFile \|\| uploading \|\| loading \|\| !createFieldsReady \|\| !canCreate \|\| createBlocked/);
assert.match(referenceField.source, /disabled=\{uploading \|\| loading \|\| !canCreate \|\| createBlocked\}/);
assert.match(referenceField.source, /if \(blockedCreateFields\.length > 0\)/);

// El modal envía `_payload` con los campos serializados al create del destino.
assert.match(referenceField.source, /formData\.set\('_payload', JSON\.stringify\(serialized\.data\)\)/);
assert.match(referenceField.source, /`\/api\/\$\{encodeURIComponent\(activeTarget\)\}`/);

const blockedTypes = ['array', 'blocks', 'group', 'relationship', 'upload'];
for (const type of blockedTypes) {
	const reason = requiredFieldBlockReason({ name: `field_${type}`, type, label: `Field ${type}` } as FormFieldMeta);
	assert.match(reason ?? '', new RegExp(`Field ${type}.*no se puede completar desde la subida rápida`));
}
for (const type of ['text', 'textarea', 'select', 'json', 'point', 'number', 'date', 'checkbox', 'radio', 'slug', 'email', 'code']) {
	assert.equal(
		requiredFieldBlockReason({ name: `field_${type}`, type, label: `Field ${type}` } as FormFieldMeta),
		undefined,
		`${type} debe seguir teniendo control en la subida rápida`,
	);
}

console.log('Upload field admin component checks passed.');

it('upload-field-component-check checks', () => {});
