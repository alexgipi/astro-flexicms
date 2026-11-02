import assert from 'node:assert/strict';
import { it } from 'vitest';
import type { Collection, CollectionField } from '@flexicms/core/flexi';
import type { DatabaseAdapter, Where } from '@flexicms/db';
import { buildRecord } from '@flexicms/core/casting';
import { populate } from '@flexicms/core/populate';
import { defaultValidateType, validateFieldValue } from '@flexicms/core/validation';
import { APIError, ValidationError, createFlexicms } from '@flexicms/core/local-api';
import type { FlexiCmsConfig } from '@flexicms/core/flexi';
import { requiredFieldBlockReason, serializeRequiredCreateFields, usesJsonRequiredFieldEditor } from '@flexicms/core/admin/upload-required-fields';
import type { FormFieldMeta } from '@flexicms/core/admin/form-meta';

const id = '4d6efb92-d30a-4b52-bb30-b3444aca6b34';
const mediaDoc = { id, alt: 'Test image', filename: 'test.png' };

const single = { name: 'hero', type: 'upload', relationTo: 'media', maxDepth: 1 } as CollectionField;
const poly = {
	name: 'assets',
	type: 'upload',
	relationTo: ['media', 'uploads-http-private-media'],
	hasMany: true,
	minRows: 1,
	maxRows: 2,
	maxDepth: 1,
} as CollectionField;

const cast = buildRecord(
	{ slug: 'articles', fields: [single, poly] } as unknown as Collection,
	{ hero: id, assets: [{ relationTo: 'media', value: id }] },
);
assert.equal(cast.hero, id);
assert.deepEqual(cast.assets, [{ relationTo: 'media', value: id }]);

assert.equal(defaultValidateType(single, id), true);
assert.notEqual(defaultValidateType(single, 'not-a-uuid'), true);
assert.equal(defaultValidateType(poly, [{ relationTo: 'media', value: id }]), true);
assert.notEqual(defaultValidateType(poly, []), true);
assert.notEqual(defaultValidateType(poly, [id]), true);
assert.notEqual(defaultValidateType(poly, [{ relationTo: 'other', value: id }]), true);
assert.notEqual(defaultValidateType(poly, [
	{ relationTo: 'media', value: id },
	{ relationTo: 'media', value: id },
	{ relationTo: 'media', value: id },
]), true);
assert.notEqual(
	validateFieldValue({ ...single, required: true, validate: () => true } as CollectionField, null, {
		data: {}, siblingData: {}, operation: 'create',
	}),
	true,
);

const db = {
	list: async (slug: string, options?: { where?: Record<string, unknown> }) => {
		if (slug !== 'media') return [];
		const query = options?.where ?? {};
		const and = query.and as Record<string, unknown>[] | undefined;
		const idCondition = and?.[0]?.id as { equals?: string } | string[] | undefined;
		const found = Array.isArray(idCondition)
			? idCondition.includes(id)
			: idCondition && typeof idCondition === 'object'
				? idCondition.equals === id
				: true;
		return found ? [mediaDoc] : [];
	},
} as unknown as DatabaseAdapter;

const owner = {
	slug: 'articles',
	fields: [single, poly],
} as unknown as Collection;
// `populate` resuelve las colecciones relacionadas con la config que recibe (no
// con la global del módulo): el test solo necesita que `media` exista.
const popConfig = {
	name: 'upload-field-runtime-test',
	db,
	collections: [
		{ slug: 'media', label: 'Media', upload: true, fields: [{ name: 'alt', type: 'text' }, { name: 'filename', type: 'text' }] },
		owner,
	],
} as unknown as FlexiCmsConfig;
const [populated] = await populate(owner, [{ id: 'article-1', hero: id, assets: [{ relationTo: 'media', value: id }] }], 1, {}, db, popConfig);
assert.deepEqual(populated?.hero, mediaDoc);
assert.deepEqual(populated?.assets, [{ relationTo: 'media', value: mediaDoc }]);

const [hiddenByAccess] = await populate(
	owner,
	[{ id: 'article-2', hero: id }],
	1,
	{ canRead: async () => false },
	db,
	popConfig,
);
assert.equal(hiddenByAccess?.hero, null);

const requiredStructured = [
	{ name: 'metadata', type: 'json', label: 'Metadata', required: true, allowedCreate: true } as FormFieldMeta,
	{ name: 'notes', type: 'textarea', label: 'Notes', required: true, allowedCreate: true } as FormFieldMeta,
	{ name: 'details.credit', type: 'text', label: 'Credit', required: true, allowedCreate: true } as FormFieldMeta,
	{ name: 'gallery', type: 'array', label: 'Gallery', required: true, allowedCreate: true } as FormFieldMeta,
	{ name: 'layout', type: 'blocks', label: 'Layout', required: true, allowedCreate: true } as FormFieldMeta,
	{ name: 'owner', type: 'relationship', relationTo: 'authors', label: 'Owner', required: true, allowedCreate: true } as FormFieldMeta,
	{ name: 'related', type: 'relationship', relationTo: 'authors', hasMany: true, label: 'Related', required: true, allowedCreate: true } as FormFieldMeta,
	{ name: 'downloads', type: 'upload', relationTo: ['media', 'documents'], hasMany: true, label: 'Downloads', required: true, allowedCreate: true } as FormFieldMeta,
	{ name: 'cover', type: 'upload', relationTo: 'media', label: 'Cover', required: true, allowedCreate: true } as FormFieldMeta,
	{ name: 'details', type: 'group', label: 'Details', required: true, allowedCreate: true } as FormFieldMeta,
];
for (const field of requiredStructured) {
	assert.match(
		requiredFieldBlockReason(field) ?? '',
		field.type === 'json' || field.type === 'text' || field.type === 'textarea'
			? /^$/
			: new RegExp(`«${field.label}».*${field.type}.*no se puede completar desde la subida rápida`),
		`${field.type} debe ${['json', 'text', 'textarea'].includes(field.type) ? 'usar control' : 'bloquear la subida rápida'}`,
	);
}
assert.equal(usesJsonRequiredFieldEditor(requiredStructured[0] as FormFieldMeta), true);
assert.equal(usesJsonRequiredFieldEditor(requiredStructured[1] as FormFieldMeta), false);
for (const field of requiredStructured.slice(3)) {
	assert.equal(usesJsonRequiredFieldEditor(field), false, `${field.type} no debe ofrecerse como editor JSON`);
}
const serializedRequired = serializeRequiredCreateFields(requiredStructured, {
	metadata: '{"iso":"es"}',
	notes: 'Plain text',
	details: { credit: 'Photographer' },
	gallery: '[{"caption":"cover"}]',
	layout: '[{"blockType":"quote","text":"hello"}]',
	owner: 'author-id',
	related: '["author-id","editor-id"]',
	downloads: '[{"relationTo":"media","value":"media-id"}]',
	cover: 'media-id',
});
assert.deepEqual(serializedRequired.errors, []);
assert.deepEqual(serializedRequired.data, {
	metadata: { iso: 'es' },
	notes: 'Plain text',
	details: { credit: 'Photographer' },
	gallery: '[{"caption":"cover"}]',
	layout: '[{"blockType":"quote","text":"hello"}]',
	owner: 'author-id',
	related: '["author-id","editor-id"]',
	downloads: '[{"relationTo":"media","value":"media-id"}]',
	cover: 'media-id',
});
assert.match(serializeRequiredCreateFields(requiredStructured, { metadata: '[invalid' }).errors[0] ?? '', /Metadata.*JSON válido/);
assert.deepEqual(serializeRequiredCreateFields(requiredStructured, { metadata: '[invalid' }).data, undefined);

const uploadId = 'e41250ab-c7f2-4cb0-a4c7-300000000001';
const uploadPdfId = 'e41250ab-c7f2-4cb0-a4c7-300000000002';
const privateUploadId = 'e41250ab-c7f2-4cb0-a4c7-300000000003';
const uploadFields: CollectionField[] = [
	{ name: 'heroUpload', type: 'upload', relationTo: 'media' },
	{ name: 'manyUploads', type: 'upload', relationTo: 'media', hasMany: true },
	{ name: 'polyUploads', type: 'upload', relationTo: ['media', 'documents'], hasMany: true },
	{ name: 'imageOnly', type: 'upload', relationTo: 'media', filterOptions: { mimeType: { equals: 'image/png' } } },
	{ name: 'conditionalUpload', type: 'upload', relationTo: 'media', filterOptions: ({ id: candidateId }) => candidateId === uploadId },
	{ name: 'privateUpload', type: 'upload', relationTo: 'private-media' },
];
const uploadDocs: Record<string, Record<string, unknown>[]> = {
	media: [
		{ id: uploadId, mimeType: 'image/png' },
		{ id: uploadPdfId, mimeType: 'application/pdf' },
	],
	documents: [{ id: privateUploadId, mimeType: 'application/pdf' }],
	'private-media': [{ id: 'e41250ab-c7f2-4cb0-a4c7-300000000004', mimeType: 'image/png' }],
};
const createdOwnerDocs: Record<string, unknown>[] = [];
function matchesWhere(doc: Record<string, unknown>, query: Where | undefined): boolean {
	if (!query) return true;
	return Object.entries(query).every(([key, condition]) => {
		if (key === 'and') return (condition as Where[]).every((item) => matchesWhere(doc, item));
		if (key === 'or') return (condition as Where[]).some((item) => matchesWhere(doc, item));
		if (condition && typeof condition === 'object' && !Array.isArray(condition) && 'equals' in condition) {
			return doc[key] === (condition as { equals: unknown }).equals;
		}
		return doc[key] === condition;
	});
}
const uploadDb = {
	list: async (slug: string, options?: { where?: Where }) => (uploadDocs[slug] ?? []).filter((doc) => matchesWhere(doc, options?.where)),
	create: async (_slug: string, data: Record<string, unknown>) => {
		const doc = { id: `owner-${createdOwnerDocs.length + 1}`, ...data };
		createdOwnerDocs.push(doc);
		return doc;
	},
} as unknown as DatabaseAdapter;
const uploadConfig = {
	name: 'upload-reference-test',
	db: uploadDb,
	collections: [
		{ slug: 'upload-owner', fields: uploadFields },
		{ slug: 'media', upload: true, fields: [], access: { read: () => true } },
		{ slug: 'documents', upload: true, fields: [], access: { read: () => true } },
		{ slug: 'private-media', upload: true, fields: [], access: { read: () => false } },
	],
} as unknown as FlexiCmsConfig;
const uploadApi = createFlexicms(uploadConfig, true);
await uploadApi.create({
	collection: 'upload-owner',
	data: {
		heroUpload: uploadId,
		manyUploads: [uploadId, uploadPdfId],
		polyUploads: [{ relationTo: 'media', value: uploadId }, { relationTo: 'documents', value: privateUploadId }],
		imageOnly: uploadId,
		conditionalUpload: uploadId,
	},
});
await assert.rejects(
	() => uploadApi.create({ collection: 'upload-owner', data: { imageOnly: uploadPdfId } }),
	(error: unknown) => error instanceof ValidationError,
);
await assert.rejects(
	() => uploadApi.create({ collection: 'upload-owner', data: { conditionalUpload: uploadPdfId } }),
	(error: unknown) => error instanceof ValidationError,
);
await assert.rejects(
	() => uploadApi.create({ collection: 'upload-owner', overrideAccess: false, user: { id: 'test-user' }, data: { privateUpload: 'e41250ab-c7f2-4cb0-a4c7-300000000004' } }),
	(error: unknown) => error instanceof ValidationError,
);
await assert.rejects(
	() => uploadApi.create({ collection: 'upload-owner', data: { polyUploads: [{ relationTo: 'unconfigured', value: uploadId }] } }),
	(error: unknown) => error instanceof APIError && error.status === 400,
);
assert.equal(createdOwnerDocs.length, 1);
assert.equal(createdOwnerDocs[0]?.heroUpload, uploadId);
assert.deepEqual(createdOwnerDocs[0]?.manyUploads, [uploadId, uploadPdfId]);
assert.deepEqual(createdOwnerDocs[0]?.polyUploads, [
	{ relationTo: 'media', value: uploadId },
	{ relationTo: 'documents', value: privateUploadId },
]);

console.log('Upload reference field runtime checks passed.');

it('upload field runtime checks', () => {});
