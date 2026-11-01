import assert from 'node:assert/strict';
import type { Collection, CollectionField, FlexiCmsConfig } from '@flexicms/core/flexi';
import type { DatabaseAdapter, Where } from '@flexicms/db';
import { buildRecord } from '@flexicms/core/casting';
import { findInvalidRelations } from '@flexicms/core/collections';
import { postgresColumnType } from '@flexicms/db/postgres';
import { populate } from '@flexicms/core/populate';
import { validateConfig } from '@flexicms/core/flexi/config-helpers';
import { toNestedFieldMeta } from '@flexicms/core/admin/form-meta';
import { legacyTextArray } from './migrate-hasmany-arrays-utils';

import { APIError, ValidationError, createFlexicms } from '@flexicms/core/local-api';
import projectConfig from '../../flexicms.config';

const firstTarget = projectConfig.collections[0]?.slug;
const secondTarget = projectConfig.collections[1]?.slug;
assert.ok(firstTarget && secondTarget, 'test project requires at least two configured collections');
assert.deepEqual(legacyTextArray('{"0371d2d5-4f4d-416c-92c4-3d9904caf001","c6772ff4-0eca-4227-b1a9-5ba2e4c506f0"}'), [
	'0371d2d5-4f4d-416c-92c4-3d9904caf001',
	'c6772ff4-0eca-4227-b1a9-5ba2e4c506f0',
]);
assert.deepEqual(legacyTextArray('0371d2d5-4f4d-416c-92c4-3d9904caf001'), ['0371d2d5-4f4d-416c-92c4-3d9904caf001']);
assert.deepEqual(legacyTextArray('{}'), []);

const simple: CollectionField = {
	name: 'featured', type: 'relationship', relationTo: 'dest',
	filterOptions: { enabled: { equals: true } },
};
const many: CollectionField = { name: 'related', type: 'relationship', relationTo: 'dest', hasMany: true };
const polymorphic: CollectionField = { name: 'resource', type: 'relationship', relationTo: ['dest', 'other'] };
const polymorphicMany: CollectionField = {
	name: 'resources', type: 'relationship', relationTo: ['dest', 'other'], hasMany: true,
};
let callbackArgs: Record<string, unknown> | undefined;
const callbackField: CollectionField = {
	name: 'conditional', type: 'relationship', relationTo: 'dest',
	filterOptions: (args) => {
		callbackArgs = { ...args };
		return args.id === 'allowed' ? { enabled: { equals: true } } : false;
	},
};
const destinationDocs: Record<string, Record<string, unknown>> = {
	allowed: { id: 'allowed', enabled: true },
	blocked: { id: 'blocked', enabled: false },
};
const created: Record<string, unknown>[] = [];
const matchesWhere = (doc: Record<string, unknown>, where: Where | undefined): boolean => {
	if (!where) return true;
	for (const [key, condition] of Object.entries(where)) {
		if (key === 'and') {
			if (!(condition as Where[]).every((sub) => matchesWhere(doc, sub))) return false;
			continue;
		}
		if (key === 'or') {
			if (!(condition as Where[]).some((sub) => matchesWhere(doc, sub))) return false;
			continue;
		}
		if (Array.isArray(condition)) {
			if (!condition.includes(doc[key] as never)) return false;
		} else if (condition && typeof condition === 'object' && 'equals' in condition) {
			if (doc[key] !== (condition as { equals: unknown }).equals) return false;
		} else if (doc[key] !== condition) return false;
	}
	return true;
};
const db = {
	list: async (slug: string, options?: { where?: Where }) => {
		const docs = slug === 'dest' || slug === 'other' ? Object.values(destinationDocs) : [];
		return docs.filter((doc) => matchesWhere(doc, options?.where));
	},
	create: async (_slug: string, data: Record<string, unknown>) => {
		created.push(data);
		return data;
	},
} as unknown as DatabaseAdapter;

const owner: Collection = {
	slug: 'owner',
	fields: [simple, many, polymorphic, polymorphicMany, callbackField],
} as Collection;
const config = {
	name: 'relationship-test',
	db,
	collections: [owner, { slug: 'dest', fields: [] }, { slug: 'other', fields: [] }],
} as FlexiCmsConfig;
const flexicms = createFlexicms(config, true);
assert.deepEqual(validateConfig(config), []);
const titleConfig = {
	...config,
	collections: [owner, { slug: 'dest', fields: [], admin: { useAsTitle: 'label' } }, { slug: 'other', fields: [] }],
} as FlexiCmsConfig;
assert.deepEqual((await toNestedFieldMeta(simple, titleConfig)).relationTitleFields, { dest: 'label' });
const invalidTargetConfig = {
	...config,
	collections: [
		{ ...owner, fields: [{ ...polymorphic, relationTo: ['dest', 'missing'] }] },
		{ slug: 'dest', fields: [] },
		{ slug: 'other', fields: [] },
	],
} as FlexiCmsConfig;
assert.equal(validateConfig(invalidTargetConfig).some((message) => message.includes("'missing'")), true);

assert.equal(postgresColumnType(simple), 'TEXT');
assert.equal(postgresColumnType(many), 'TEXT[]');
assert.equal(postgresColumnType(polymorphic), 'JSONB');
assert.equal(postgresColumnType(polymorphicMany), 'JSONB');
const cast = buildRecord({ slug: 'owner', fields: [polymorphic] } as Collection, {
	resource: { relationTo: 'other', value: 'allowed' },
});
assert.deepEqual(cast.resource, { relationTo: 'other', value: 'allowed' });

const initial = await flexicms.create({
	collection: 'owner',
	data: {
		featured: 'allowed',
		related: ['allowed'],
		resource: { relationTo: 'other', value: 'allowed' },
		resources: [{ relationTo: 'dest', value: 'allowed' }],
		conditional: 'allowed',
	},
});
assert.deepEqual(initial.resource, { relationTo: 'other', value: 'allowed' });
assert.deepEqual(initial.resources, [{ relationTo: 'dest', value: 'allowed' }]);
assert.equal(callbackArgs?.relationTo, 'dest');
assert.equal(callbackArgs?.id, 'allowed');
assert.equal(callbackArgs?.operation, 'create');
assert.equal(callbackArgs?.path, 'conditional');

await assert.rejects(
	() => flexicms.create({ collection: 'owner', data: { related: 'allowed' } }),
	(error: unknown) => error instanceof APIError && error.status === 400,
);
await assert.rejects(
	() => flexicms.create({ collection: 'owner', data: { resource: { relationTo: 'unconfigured', value: 'allowed' } } }),
	(error: unknown) => error instanceof APIError && error.status === 400,
);
await assert.rejects(
	() => flexicms.create({ collection: 'owner', data: { featured: 'blocked' } }),
	(error: unknown) => error instanceof ValidationError,
);
await assert.rejects(
	() => flexicms.create({ collection: 'owner', data: { conditional: 'blocked' } }),
	(error: unknown) => error instanceof ValidationError,
);
const missing = await findInvalidRelations(owner, {
	resource: { relationTo: 'dest', value: 'missing' },
}, db);
assert.equal(missing.some((problem) => problem.invalidIds.includes('missing')), true);
const nestedMissing = await findInvalidRelations({
	slug: 'nested-owner',
	fields: [{ name: 'details', type: 'group', fields: [simple] } as unknown as CollectionField],
}, { details: { featured: 'missing' } }, db);
assert.equal(nestedMissing.some((problem) => problem.field === 'details.featured'), true);

const popDb = {
	list: async (slug: string, options?: { where?: Where }) => {
		const doc = { id: 'relationship-target', title: 'Readable' };
		return slug === firstTarget && matchesWhere(doc, options?.where) ? [doc] : [];
	},
} as unknown as DatabaseAdapter;
const populateOwner = {
	slug: 'relationship-owner',
	fields: [
		{ name: 'simpleRef', type: 'relationship', relationTo: firstTarget, maxDepth: 1 },
		{ name: 'polyRef', type: 'relationship', relationTo: [firstTarget, secondTarget], maxDepth: 1 },
	],
} as unknown as Collection;
const popConfig = {
	name: 'relationship-populate-test',
	db: popDb,
	collections: [
		populateOwner,
		{ slug: firstTarget, fields: [{ name: 'title', type: 'text' }] },
		{ slug: secondTarget, fields: [] },
	],
} as unknown as FlexiCmsConfig;
const refs = [
	{ id: 'owner-1', simpleRef: 'relationship-target', polyRef: { relationTo: firstTarget, value: 'relationship-target' } },
];
const [readable] = await populate(populateOwner, refs, 1, {}, popDb, popConfig);
assert.deepEqual(readable?.simpleRef, { id: 'relationship-target', title: 'Readable' });
assert.deepEqual(readable?.polyRef, { relationTo: firstTarget, value: { id: 'relationship-target', title: 'Readable' } });
const [privateDoc] = await populate(populateOwner, refs, 1, { canRead: async () => false }, popDb, popConfig);
assert.equal(privateDoc?.simpleRef, null);
assert.equal(privateDoc?.polyRef, null);

console.log('Relationship runtime/config checks passed.');
