import assert from 'node:assert/strict';
import { it } from 'vitest';
import { toClientField } from '@flexicms/core/flexi/client-field';
import { validateConfig, validateFieldConfig } from '@flexicms/core/flexi/config-helpers';
import { postgresColumnType } from '@flexicms/db/postgres';
import { requiredCreateFields, type FormFieldMeta } from '@flexicms/core/admin/form-meta';
import type { Collection, FlexiCmsConfig } from '@flexicms/core/flexi/types';

it('upload field: validación de config', async () => {

const fixtureConfig: FlexiCmsConfig = {
	name: 'upload-field-config-test',
	db: {} as FlexiCmsConfig['db'],
	collections: [
		{ slug: 'posts', labels: { singular: 'Post', plural: 'Posts' }, fields: [] } as Collection,
		{ slug: 'media', labels: { singular: 'Media', plural: 'Media' }, upload: true, fields: [] } as Collection,
	],
};
const posts = fixtureConfig.collections.find((collection) => collection.slug === 'posts');
assert.ok(posts, 'posts collection exists');

const validUploadField = {
	name: 'attachments',
	type: 'upload',
	relationTo: ['media'],
	hasMany: true,
	minRows: 1,
	maxRows: 4,
	maxDepth: 2,
	filterOptions: { mimeType: { contains: 'image/' } },
	displayPreview: true,
	admin: { isSortable: false },
} as never;
const validConfig = {
	...fixtureConfig,
	collections: fixtureConfig.collections.map((collection) =>
		collection.slug === 'posts'
			? { ...collection, fields: [...collection.fields, validUploadField] }
			: collection,
	),
};
assert.deepEqual(validateConfig(validConfig as never), []);

const clientField = toClientField(validUploadField);
assert.deepEqual(clientField.relationTo, ['media']);
assert.equal(clientField.hasMany, true);
assert.equal(clientField.minRows, 1);
assert.equal(clientField.maxRows, 4);
assert.equal(clientField.maxDepth, 2);
assert.equal(clientField.displayPreview, true);
assert.deepEqual(clientField.filterOptions, { mimeType: { contains: 'image/' } });
assert.equal(clientField.admin?.isSortable, false);
assert.equal(postgresColumnType({ name: 'singleUpload', type: 'upload', relationTo: 'media' } as never), 'TEXT');
assert.equal(
	postgresColumnType({ name: 'multiUpload', type: 'upload', relationTo: 'media', hasMany: true } as never),
	'TEXT[]',
);
assert.equal(
	postgresColumnType({ name: 'polymorphicUpload', type: 'upload', relationTo: ['media'], hasMany: true } as never),
	'JSONB',
);
assert.equal(
	toClientField({ name: 'uploadDefaultDepth', type: 'upload', relationTo: 'media' } as never).maxDepth,
	0,
);
assert.equal(
	toClientField({ name: 'uploadSortable', type: 'upload', relationTo: 'media', hasMany: true } as never).admin?.isSortable,
	true,
);
const clientRelationship = toClientField({
	name: 'relatedPost',
	type: 'relationship',
	relationTo: 'posts',
} as never);
assert.equal(clientRelationship.relationTo, 'posts');
assert.equal(clientRelationship.maxDepth, undefined);
const relationshipArrayErrors: string[] = [];
validateFieldConfig(
	'posts.invalidRelationship',
	{ name: 'invalidRelationship', type: 'relationship', relationTo: ['missing'] } as never,
	relationshipArrayErrors,
	[],
	new Set(['posts']),
);
assert.ok(relationshipArrayErrors.some((error) => error.includes("'relationTo' apunta a la colección inexistente")));

const serverFilteredUpload = {
	name: 'serverFiltered',
	type: 'upload',
	relationTo: 'media',
	filterOptions: () => ({ mimeType: { contains: 'image/' } }),
} as never;
assert.equal(toClientField(serverFilteredUpload).filterOptions, undefined);
const nestedFunctionFilter = {
	name: 'nestedFunctionFilter',
	type: 'upload',
	relationTo: 'media',
	filterOptions: { mimeType: { equals: () => 'image/png' } },
} as never;
assert.equal(toClientField(nestedFunctionFilter).filterOptions, undefined);

const invalidTargetsConfig = {
	...fixtureConfig,
	collections: fixtureConfig.collections.map((collection) =>
		collection.slug === 'posts'
			? {
					...collection,
					fields: [
						...collection.fields,
						{ name: 'missingUpload', type: 'upload', relationTo: 'missing' },
						{ name: 'notUpload', type: 'upload', relationTo: 'posts' },
						{ name: 'mixedTargets', type: 'upload', relationTo: ['media', 'posts'] },
					] as never,
				}
			: collection,
	),
};
const invalidTargetErrors = validateConfig(invalidTargetsConfig as never);
assert.ok(invalidTargetErrors.some((error) => error.includes("colección inexistente 'missing'")));
assert.ok(invalidTargetErrors.some((error) => error.includes("colección con 'upload' habilitado ('posts')")));

const invalidRowsErrors: string[] = [];
validateFieldConfig(
	'posts.uploadRows',
	{ name: 'uploadRows', type: 'upload', relationTo: 'media', minRows: 2, maxRows: 1 } as never,
	invalidRowsErrors,
	[],
	new Set(),
	false,
);
assert.ok(invalidRowsErrors.some((error) => error.includes("solo son válidos con 'hasMany: true'")));
assert.ok(invalidRowsErrors.some((error) => error.includes("'minRows' no puede ser mayor que 'maxRows'")));

const invalidUniqueHasManyErrors: string[] = [];
validateFieldConfig(
	'posts.uniqueUploads',
	{ name: 'uniqueUploads', type: 'upload', relationTo: 'media', hasMany: true, unique: true } as never,
	invalidUniqueHasManyErrors,
	[],
	new Set(),
	false,
);
assert.ok(invalidUniqueHasManyErrors.some((error) => error.includes("'unique' no es compatible con 'hasMany: true'")));

const requiredFields = requiredCreateFields([
	{ name: 'alt', type: 'text', label: 'Alt', required: true, allowedCreate: true } as FormFieldMeta,
	{ name: 'caption', type: 'text', label: 'Caption', required: true, defaultValue: 'default', allowedCreate: true } as FormFieldMeta,
	{ name: 'private', type: 'text', label: 'Private', required: true, allowedCreate: false } as FormFieldMeta,
	{
		name: 'details', type: 'group', label: 'Details', required: false, allowedCreate: true,
		fields: [
			{ name: 'credit', type: 'text', label: 'Credit', required: true, allowedCreate: true } as FormFieldMeta,
			{ name: 'note', type: 'text', label: 'Note', required: false, allowedCreate: true } as FormFieldMeta,
		],
	} as FormFieldMeta,
	{
		name: '', type: 'row', label: 'Layout', required: false, allowedCreate: true,
		fields: [{ name: 'license', type: 'text', label: 'License', required: true, allowedCreate: true } as FormFieldMeta],
	} as FormFieldMeta,
]);
assert.deepEqual(requiredFields.map((item) => item.name), ['alt', 'details.credit', 'license']);
});
