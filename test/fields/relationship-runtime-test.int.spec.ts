import assert from 'node:assert/strict';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildRecord } from '@flexicms/core/casting';
import { findInvalidRelations } from '@flexicms/core/collections';
import type { Collection, CollectionField, FlexiCmsConfig } from '@flexicms/core/flexi';
import { validateConfig } from '@flexicms/core/flexi/config-helpers';
import { toNestedFieldMeta } from '@flexicms/core/admin/form-meta';
import { APIError, ValidationError, createFlexicms } from '@flexicms/core/local-api';
import type { Flexicms } from '@flexicms/core/local-api';
import { populate } from '@flexicms/core/populate';
import type { DatabaseAdapter, Where } from '@flexicms/db';
import { postgresColumnType } from '@flexicms/db/postgres';

// `legacyTextArray` es la utilidad real del script de migración de arrays
// (`packages/db/scripts/migrate-hasmany-arrays.ts`), no una copia: el test debe
// proteger el parser que corre en producción. No está en el surface exportado
// del paquete, así que se importa por ruta.
import { legacyTextArray } from '../../packages/db/scripts/migrate-hasmany-arrays-utils';

// Migrado de scripts/tests/relationship-runtime-test.ts. La antigua config raíz
// solo aportaba los slugs de dos colecciones; aquí son slugs de la fixture.
const firstTarget = 'dest';
const secondTarget = 'other';

const simple: CollectionField = {
	name: 'featured',
	type: 'relationship',
	relationTo: 'dest',
	filterOptions: { enabled: { equals: true } },
};
const many: CollectionField = { name: 'related', type: 'relationship', relationTo: 'dest', hasMany: true };
const polymorphic: CollectionField = { name: 'resource', type: 'relationship', relationTo: ['dest', 'other'] };
const polymorphicMany: CollectionField = {
	name: 'resources',
	type: 'relationship',
	relationTo: ['dest', 'other'],
	hasMany: true,
};
let callbackArgs: Record<string, unknown> | undefined;
const callbackField: CollectionField = {
	name: 'conditional',
	type: 'relationship',
	relationTo: 'dest',
	filterOptions: (args) => {
		callbackArgs = { ...args };
		return args.id === 'allowed' ? { enabled: { equals: true } } : false;
	},
};

const destinationDocs: Record<string, Record<string, unknown>> = {
	allowed: { id: 'allowed', enabled: true },
	blocked: { id: 'blocked', enabled: false },
};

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

const created: Record<string, unknown>[] = [];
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

describe('relationship runtime: parser legacy de arrays', () => {
	it('parsea literales text[] de PostgreSQL y valores simples', () => {
		expect(
			legacyTextArray('{"0371d2d5-4f4d-416c-92c4-3d9904caf001","c6772ff4-0eca-4227-b1a9-5ba2e4c506f0"}'),
		).toEqual(['0371d2d5-4f4d-416c-92c4-3d9904caf001', 'c6772ff4-0eca-4227-b1a9-5ba2e4c506f0']);
		expect(legacyTextArray('0371d2d5-4f4d-416c-92c4-3d9904caf001')).toEqual(['0371d2d5-4f4d-416c-92c4-3d9904caf001']);
		expect(legacyTextArray('{}')).toEqual([]);
	});
});

describe('relationship runtime: config', () => {
	it('valida la config de la fixture sin errores', () => {
		expect(validateConfig(config)).toEqual([]);
	});

	it('toma `useAsTitle` del destino como relationTitleFields', async () => {
		const titleConfig = {
			...config,
			collections: [owner, { slug: 'dest', fields: [], admin: { useAsTitle: 'label' } }, { slug: 'other', fields: [] }],
		} as FlexiCmsConfig;
		expect((await toNestedFieldMeta(simple, titleConfig)).relationTitleFields).toEqual({ dest: 'label' });
	});

	it('rechaza un relationTo polimórfico con destino no configurado', () => {
		const invalidTargetConfig = {
			...config,
			collections: [
				{ ...owner, fields: [{ ...polymorphic, relationTo: ['dest', 'missing'] }] },
				{ slug: 'dest', fields: [] },
				{ slug: 'other', fields: [] },
			],
		} as FlexiCmsConfig;
		expect(validateConfig(invalidTargetConfig).some((message) => message.includes("'missing'"))).toBe(true);
	});

	it('mapea el tipo de columna de PostgreSQL y castea relaciones polimórficas', () => {
		expect(postgresColumnType(simple)).toBe('TEXT');
		expect(postgresColumnType(many)).toBe('TEXT[]');
		expect(postgresColumnType(polymorphic)).toBe('JSONB');
		expect(postgresColumnType(polymorphicMany)).toBe('JSONB');

		const cast = buildRecord({ slug: 'owner', fields: [polymorphic] } as Collection, {
			resource: { relationTo: 'other', value: 'allowed' },
		});
		expect(cast.resource).toEqual({ relationTo: 'other', value: 'allowed' });
	});
});

describe('relationship runtime: create', () => {
	let flexicms: Flexicms;

	beforeAll(() => {
		flexicms = createFlexicms(config, true);
	});

	it('crea un documento con relaciones simples, hasMany y polimórficas', async () => {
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
		expect(initial.resource).toEqual({ relationTo: 'other', value: 'allowed' });
		expect(initial.resources).toEqual([{ relationTo: 'dest', value: 'allowed' }]);
	});

	it('informa al filterOptions por función el contexto de la operación', () => {
		expect(callbackArgs?.relationTo).toBe('dest');
		expect(callbackArgs?.id).toBe('allowed');
		expect(callbackArgs?.operation).toBe('create');
		expect(callbackArgs?.path).toBe('conditional');
	});

	it('rechaza un valor escalar en un campo hasMany', async () => {
		await assert.rejects(
			() => flexicms.create({ collection: 'owner', data: { related: 'allowed' } }),
			(error: unknown) => error instanceof APIError && error.status === 400,
		);
	});

	it('rechaza un relationTo no configurado', async () => {
		await assert.rejects(
			() => flexicms.create({ collection: 'owner', data: { resource: { relationTo: 'unconfigured', value: 'allowed' } } }),
			(error: unknown) => error instanceof APIError && error.status === 400,
		);
	});

	it('rechaza una relación que no cumple el filterOptions estático', async () => {
		await assert.rejects(
			() => flexicms.create({ collection: 'owner', data: { featured: 'blocked' } }),
			(error: unknown) => error instanceof ValidationError,
		);
	});

	it('rechaza una relación que no cumple el filterOptions por función', async () => {
		await assert.rejects(
			() => flexicms.create({ collection: 'owner', data: { conditional: 'blocked' } }),
			(error: unknown) => error instanceof ValidationError,
		);
	});

	it('detecta relaciones inexistentes, también anidadas en un group', async () => {
		const missing = await findInvalidRelations(
			owner,
			{ resource: { relationTo: 'dest', value: 'missing' } },
			db,
		);
		expect(missing.some((problem) => problem.invalidIds.includes('missing'))).toBe(true);

		const nestedMissing = await findInvalidRelations(
			{
				slug: 'nested-owner',
				fields: [{ name: 'details', type: 'group', fields: [simple] } as unknown as CollectionField],
			},
			{ details: { featured: 'missing' } },
			db,
		);
		expect(nestedMissing.some((problem) => problem.field === 'details.featured')).toBe(true);
	});
});

describe('relationship runtime: populate', () => {
	const populateOwner = {
		slug: 'relationship-owner',
		fields: [
			{ name: 'simpleRef', type: 'relationship', relationTo: firstTarget, maxDepth: 1 },
			{ name: 'polyRef', type: 'relationship', relationTo: [firstTarget, secondTarget], maxDepth: 1 },
		],
	} as unknown as Collection;
	const popDb = {
		list: async (slug: string, options?: { where?: Where }) => {
			const doc = { id: 'relationship-target', title: 'Readable' };
			return slug === firstTarget && matchesWhere(doc, options?.where) ? [doc] : [];
		},
	} as unknown as DatabaseAdapter;
	const popConfig = {
		name: 'relationship-populate-test',
		db: popDb,
		collections: [populateOwner, { slug: firstTarget, fields: [{ name: 'title', type: 'text' }] }, { slug: secondTarget, fields: [] }],
	} as unknown as FlexiCmsConfig;
	const refs = [
		{
			id: 'owner-1',
			simpleRef: 'relationship-target',
			polyRef: { relationTo: firstTarget, value: 'relationship-target' },
		},
	];

	it('popula relaciones simples y polimórficas legibles', async () => {
		const [readable] = await populate(populateOwner, refs, 1, {}, popDb, popConfig);
		expect(readable?.simpleRef).toEqual({ id: 'relationship-target', title: 'Readable' });
		expect(readable?.polyRef).toEqual({
			relationTo: firstTarget,
			value: { id: 'relationship-target', title: 'Readable' },
		});
	});

	it('deja null las relaciones que el usuario no puede leer', async () => {
		const [privateDoc] = await populate(populateOwner, refs, 1, { canRead: async () => false }, popDb, popConfig);
		expect(privateDoc?.simpleRef).toBeNull();
		expect(privateDoc?.polyRef).toBeNull();
	});
});
