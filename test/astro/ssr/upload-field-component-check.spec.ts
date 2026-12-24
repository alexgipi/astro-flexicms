import { it } from 'vitest';
/**
 * Checks estáticos del admin del field `upload`: los componentes se compilan con
 * `svelte/compiler` (sin navegador) y se verifica el contrato del picker:
 * Create New / editar abren el FormDrawer de la colección destino, Choose from
 * existing abre el drawer reutilizando CollectionView y el drop abre el create
 * con el archivo preseleccionado.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { compile } from 'svelte/compiler';

it('Upload field: componentes Admin', async () => {

const adminDir = resolve('../packages/astro/src/components/admin');
const referenceFieldPath = resolve(adminDir, 'UploadReferenceField.svelte');
const pickerDrawerPath = resolve(adminDir, 'UploadPickerDrawer.svelte');
const bulkUploadPath = resolve(adminDir, 'BulkUploadForm.svelte');

async function compileComponent(path: string, name: string): Promise<{ source: string; code: string }> {
	const source = await readFile(path, 'utf8');
	const { js, warnings } = compile(source, { filename: path, name, generate: 'client' });
	const messages = warnings.filter((warning) => warning.code !== 'a11y_no_noninteractive_element_interactions');
	assert.deepEqual(messages, [], `${name} debe compilar sin warnings`);
	assert.ok(js.code.length > 0, `${name} debe generar código`);
	return { source, code: js.code };
}

const referenceField = await compileComponent(referenceFieldPath, 'UploadReferenceField');
await compileComponent(pickerDrawerPath, 'UploadPickerDrawer');
await compileComponent(bulkUploadPath, 'BulkUploadForm');

// Create New y Edit abren el FormDrawer con `fieldType: 'upload'`.
assert.match(referenceField.source, /fieldType: 'upload'/);
assert.match(referenceField.source, /action: 'create'/);
assert.match(referenceField.source, /action: 'edit'/);
assert.match(referenceField.source, /initialFile/);
assert.match(referenceField.source, /bulkUpload: hasMany/);
assert.match(referenceField.source, /onCreatedMany/);
assert.match(referenceField.source, /onunpick/);
// El body de options incluye el draft: debe serializarse fuera de tracking
// para que escribir en cualquier campo no dispare un refetch por tecla.
assert.match(referenceField.source, /untrack\(\(\) => JSON\.stringify\(body\)\)/);

// Choose from existing usa el drawer que reutiliza la tabla/grid de la colección.
assert.match(referenceField.source, /<UploadPickerDrawer/);
assert.match(referenceField.source, /t\('upload\.selectExisting'\)/);
assert.match(referenceField.source, /t\('collections\.createNew'\)/);
assert.match(referenceField.source, /multiple=\{hasMany\}/);
assert.match(referenceField.source, /onunpickmany=\{unselectPickedDocs\}/);

// Bulk upload (hasMany): Add files + gestor con sidebar, errores por archivo y Edit all.
assert.match(referenceField.source, /bulkUpload: hasMany/);
const bulkUploadSource = await readFile(bulkUploadPath, 'utf8');
assert.match(bulkUploadSource, /t\('upload\.addFilesTitle'\)/);
assert.match(bulkUploadSource, /t\('upload\.filesToUpload'/);
assert.match(bulkUploadSource, /t\('upload\.errorsCount'/);
assert.match(bulkUploadSource, /t\('upload\.editAll'\)/);
assert.match(bulkUploadSource, /<UploadCropDrawer/);

// La subida rápida antigua (modal propio con createFields) ya no vive en el campo.
assert.ok(!referenceField.source.includes('serializeRequiredCreateFields'));
assert.ok(!referenceField.source.includes('requiredFieldBlockReason'));
});
