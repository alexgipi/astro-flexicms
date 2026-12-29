import { describe, expect, it } from 'vitest';
import { globalSchemaFields } from '@flexicms/core/collections';
import type { FlexiCmsConfig, Global } from '@flexicms/core/flexi/types';

/**
 * Identidad de globals (parity Payload): cada global tiene su tabla/colección
 * con un `id` normal generado por el adapter y un `globalType` con el slug.
 * El esquema efectivo NO debe declarar un `id` custom de texto como el que
 * tenían los globals legacy (`id = slug`).
 */

const global: Global = {
	slug: 'site_settings',
	label: 'Site Settings',
	fields: [{ name: 'company_name', type: 'text' }],
};

const config = { name: 'global-identity-test', db: {} as FlexiCmsConfig['db'], collections: [] } as FlexiCmsConfig;

describe('globalSchemaFields — identidad del global', () => {
	it('declara globalType (slug) y deja el id al adapter', () => {
		const fields = globalSchemaFields(global, config);

		expect(fields.find((field) => field.name === 'globalType')).toMatchObject({
			name: 'globalType',
			type: 'text',
			required: true,
		});
		expect(fields.find((field) => field.name === 'id')).toBeUndefined();
		expect(global.fields.map((field) => (field as any).name)).toEqual(['company_name']);
	});

	it('respeta un globalType declarado por el usuario', () => {
		const ownType: Global = {
			...global,
			fields: [{ name: 'globalType', type: 'text' } as Global['fields'][number], { name: 'tagline', type: 'text' }],
		};
		const fields = globalSchemaFields(ownType, config);
		expect(fields.filter((field) => field.name === 'globalType')).toHaveLength(1);
	});
});
