import { afterEach, describe, expect, it, vi } from 'vitest';
import { validateConfig } from '@flexicms/core/flexi/config-helpers';
import type { CollectionField, FlexiCmsConfig } from '@flexicms/core/flexi/types';

/**
 * spec `specs/database/indexes/` — validación R4.2 (`validateIndexes`) y
 * warning R5.2 (anidados en `array`/`blocks`): unit de `validateConfig`.
 */

const BASE_FIELDS: CollectionField[] = [
	{ name: 'title', type: 'text' },
	{ name: 'views', type: 'number' },
];

function config(overrides?: {
	collectionIndexes?: unknown;
	globalIndexes?: unknown;
	collectionFields?: CollectionField[];
}): FlexiCmsConfig {
	return {
		name: 'indexes-config-test',
		db: {} as FlexiCmsConfig['db'],
		collections: [
			{
				slug: 'posts',
				fields: overrides?.collectionFields ?? BASE_FIELDS,
				...(overrides?.collectionIndexes === undefined ? {} : { indexes: overrides.collectionIndexes as never }),
			},
		],
		globals: [
			{
				slug: 'settings',
				label: 'Settings',
				fields: BASE_FIELDS,
				...(overrides?.globalIndexes === undefined ? {} : { indexes: overrides.globalIndexes as never }),
			},
		],
	};
}

describe('validateConfig — indexes compuestos (R4.2)', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('acepta indexes válidos en collection y global', () => {
		expect(validateConfig(config({
			collectionIndexes: [{ fields: ['title', 'views'] }],
			globalIndexes: [{ fields: ['title', 'createdAt'], unique: true }],
		}))).toEqual([]);
	});

	it('acepta los campos de sistema id/createdAt/updatedAt', () => {
		expect(validateConfig(config({
			collectionIndexes: [{ fields: ['id', 'createdAt', 'updatedAt'] }],
		}))).toEqual([]);
	});

	it('rechaza indexes vacío en collection y global', () => {
		const errors = validateConfig(config({ collectionIndexes: [], globalIndexes: [] }));
		expect(errors.some((e) => e.includes("collection 'posts'.indexes no puede estar vacio"))).toBe(true);
		expect(errors.some((e) => e.includes("global 'settings'.indexes no puede estar vacio"))).toBe(true);
	});

	it('rechaza indexes que no es array', () => {
		const errors = validateConfig(config({ collectionIndexes: { fields: ['title'] } }));
		expect(errors.some((e) => e.includes("collection 'posts'.indexes debe ser un array"))).toBe(true);
	});

	it('rechaza entrada sin fields o con fields vacío', () => {
		const errors = validateConfig(config({ collectionIndexes: [{ unique: true }, { fields: [] }] }));
		expect(errors.filter((e) => e.includes('.indexes[0].fields debe ser un array no vacio')).length).toBe(1);
		expect(errors.some((e) => e.includes('.indexes[1].fields debe ser un array no vacio'))).toBe(true);
	});

	it('rechaza strings vacíos y duplicados dentro de un índice', () => {
		const errors = validateConfig(config({
			collectionIndexes: [{ fields: ['title', ''] }, { fields: ['title', 'title'] }],
		}));
		expect(errors.some((e) => e.includes('.indexes[0].fields debe contener strings no vacios'))).toBe(true);
		expect(errors.some((e) => e.includes('.indexes[1]: campos duplicados en el indice'))).toBe(true);
	});

	it('rechaza campos inexistentes en el schema efectivo', () => {
		const errors = validateConfig(config({ collectionIndexes: [{ fields: ['nope' ] }] }));
		expect(errors.some((e) => e.includes("campo inexistente en el schema efectivo: nope"))).toBe(true);
	});

	it('rechaza nombres anidados dentro de array/blocks (no son columnas top-level)', () => {
		const errors = validateConfig(config({
			collectionFields: [
				...BASE_FIELDS,
				{ name: 'items', type: 'array', fields: [{ name: 'key', type: 'text' }] },
			],
			collectionIndexes: [{ fields: ['items', 'key'] }],
		}));
		expect(errors.some((e) => e.includes("campo inexistente en el schema efectivo: key"))).toBe(true);
	});

	it('acepta campos top-level tras aplanar group sin name (columna plana)', () => {
		const errors = validateConfig(config({
			collectionFields: [
				...BASE_FIELDS,
				{ type: 'group', fields: [{ name: 'rank', type: 'number' }] } as never as CollectionField,
			],
			collectionIndexes: [{ fields: ['title', 'rank'] }],
		}));
		expect(errors).toEqual([]);
	});

	it('rechaza unique no boolean', () => {
		const errors = validateConfig(config({ collectionIndexes: [{ fields: ['title'], unique: 'yes' }] }));
		expect(errors.some((e) => e.includes('.indexes[0].unique debe ser boolean'))).toBe(true);
	});
});

describe('validateConfig — warning R5.2 de anidados en array/blocks', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('advierte (no falla) si un campo dentro de array declara index/unique', () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const errors = validateConfig(config({
			collectionFields: [
				...BASE_FIELDS,
				{ name: 'items', type: 'array', fields: [{ name: 'key', type: 'text', unique: true }] },
			],
		}));
		expect(errors).toEqual([]);
		expect(warn).toHaveBeenCalledWith(expect.stringContaining("'unique' en el campo anidado 'key'"));
		expect(warn.mock.calls.some((c) => String(c[0]).includes('indexes/spec R5'))).toBe(true);
	});

	it('advierte para index en anidados de blocks con blocks inline', () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const errors = validateConfig(config({
			collectionFields: [
				...BASE_FIELDS,
				{
					name: 'sections',
					type: 'blocks',
					blocks: [{ slug: 'hero', fields: [{ name: 'label', type: 'text', index: true }] }],
				},
			],
		}));
		expect(errors).toEqual([]);
		expect(warn.mock.calls.some((c) => String(c[0]).includes("'index' en el campo anidado 'label'"))).toBe(true);
	});

	it('no advierte por campos top-level con index/unique', () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		validateConfig(config({
			collectionFields: [
				{ name: 'title', type: 'text', unique: true },
				{ name: 'views', type: 'number', index: true },
			],
		}));
		expect(warn).not.toHaveBeenCalled();
	});
});
