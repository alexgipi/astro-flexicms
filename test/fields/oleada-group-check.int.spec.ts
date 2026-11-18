import { describe, expect, it } from 'vitest';

import { collectErrors, formatDraftValue, serializeDraftValue } from '@flexicms/core/admin/field-form';
import { toNestedFieldMeta } from '@flexicms/core/admin/form-meta';
import { buildPatch, emptyValue } from '@flexicms/core/casting';
import { filterFieldsByAccess, stripFieldAccess } from '@flexicms/core/access/fields';
import { sanitizeFields } from '@flexicms/core/flexi/client-field';
import { validateConfig } from '@flexicms/core/flexi/config-helpers';
import type { Collection, CollectionField } from '@flexicms/core/flexi/types';
import { flattenContainerFields } from '@flexicms/core/layout';
import { defaultValidateType, validateFieldsData } from '@flexicms/core/validation';

import { fieldsAppConfig, fixturePosts } from './fixtures/app-config';

// Migrado de scripts/tests/oleada-group-check.ts.
const sanitized = sanitizeFields(fixturePosts.fields);
const address = flattenContainerFields(fixturePosts.fields).find((field) => field.name === 'address') as never;
const sanitizedAddress = flattenContainerFields(sanitizeFields(fixturePosts.fields)).find(
	(field) => field.name === 'address',
) as never;

const fmt = {
	stringify: (value: unknown) => (value === null || value === undefined ? '' : String(value)),
	resolveDefault: (value: unknown) => (value === null || value === undefined ? '' : String(value)),
};

describe('oleada group: config y meta del cliente', () => {
	it('valida la config del fixture con el group', () => {
		expect(validateConfig(fieldsAppConfig)).toEqual([]);
	});

	it('permite groups sin name y aplana sus fields en el documento raíz', async () => {
		const visualGroup: CollectionField = {
			type: 'group',
			fields: [{ name: 'visual_title', type: 'text', label: 'Título visual' }],
		};
		const collection = { ...fixturePosts, fields: [...fixturePosts.fields, visualGroup] };
		const config = {
			...fieldsAppConfig,
			collections: fieldsAppConfig.collections.map((item) =>
				item.slug === fixturePosts.slug ? collection : item,
			),
		};

		expect(validateConfig(config)).toEqual([]);
		expect(flattenContainerFields([visualGroup]).map((field) => field.name)).toEqual(['visual_title']);
		expect(buildPatch(collection, { visual_title: 'Visible' })).toEqual({ visual_title: 'Visible' });
		const visualMeta = await toNestedFieldMeta(visualGroup);
		expect(formatDraftValue(visualMeta, undefined, 'create', fmt)).toBeUndefined();
		expect(serializeDraftValue(visualMeta, { visual_title: 'Visible' })).toBeUndefined();
	});

	it('conserva el tipo y los fields anidados del group', () => {
		const field = sanitizedAddress as unknown as {
			type: string;
			fields: Array<{ name: string; required?: boolean; fields?: Array<{ name: string }> }>;
		};
		expect(field.type).toBe('group');
		expect(field.fields.map((sub) => sub.name)).toEqual(['street', 'city', 'zip', undefined]);
		expect(field.fields.find((sub) => sub.name === 'city')?.required).toBe(true);
		expect(field.fields[3].fields?.map((sub) => sub.name)).toEqual(['nested_field']);
		expect(flattenContainerFields(field.fields as never).map((sub) => sub.name)).toEqual([
			'street', 'city', 'zip', 'nested_field',
		]);
	});

	it('serializa la meta anidada del group', async () => {
		const meta = await toNestedFieldMeta(sanitizedAddress);
		expect(meta.type).toBe('group');
		expect(meta.fields?.length).toBe(4);
		expect(meta.fields?.[3].name).toBe('');
	});
});

describe('oleada group: casting del server', () => {
	it('filtra _key y props extra quedándose con los campos declarados', () => {
		const patch = buildPatch(fixturePosts, {
			address: {
				street: 'Av 1', city: 'Madrid', zip: '28001', nested_field: 'portal',
				nested_group: { nested_field: 'incorrecto' }, _key: 'k1', extra: 'zzz',
			},
		});
		expect(patch.address).toEqual({ street: 'Av 1', city: 'Madrid', zip: '28001', nested_field: 'portal' });
	});

	it('trata null como null y un objeto vacío como objeto vacío', () => {
		expect(buildPatch(fixturePosts, { address: null }).address).toBeNull();
		expect(buildPatch(fixturePosts, { address: {} }).address).toEqual({});
		expect(emptyValue(address)).toEqual({});
	});
});

describe('oleada group: validación', () => {
	it('acepta un group opcional ausente y exige el requerido', () => {
		expect(defaultValidateType(address, undefined)).toBe(true);
		expect(defaultValidateType({ ...(address as object), required: true } as never, undefined)).toBe(
			'El campo Dirección es obligatorio',
		);
		expect(defaultValidateType({ ...(address as object), required: true } as never, {})).toBe(true);
		expect(defaultValidateType(address, 'no es objeto')).toBe('El campo Dirección debe ser un objeto');
	});

	it('valida city requerida por path address.city', () => {
		const errors = validateFieldsData(
			sanitized,
			{ title: 'T', slug: 't', address: { street: 'Av 1', city: '', zip: '1' } },
			{ data: {}, operation: 'create' },
		);
		const cityError = errors.find((error) => String(error.field) === 'address.city');
		expect(cityError).toBeDefined();
		expect(String(cityError?.message)).toMatch(/Ciudad/);
	});

	it('valida campos del group presentacional en el path estructural del padre', () => {
		const errors = validateFieldsData(
			sanitized,
			{ title: 'T', slug: 't', address: { street: 'Av 1', city: 'Madrid', zip: '1', nested_field: '' } },
			{ data: {}, operation: 'create' },
		);
		const nestedError = errors.find((error) => String(error.field) === 'address.nested_field');
		expect(nestedError).toBeDefined();
		expect(String(nestedError?.message)).toMatch(/Nested field/);
	});
});

describe('oleada group: draft del cliente', () => {
	it('hace round-trip del group en draft y serialize', async () => {
		const meta = await toNestedFieldMeta(sanitizedAddress);
		const draft = formatDraftValue(
			meta,
		{ street: 'Av 1', city: 'Madrid', zip: '28001', nested_field: 'portal' },
			'edit',
			fmt,
			false,
		) as Record<string, unknown>;
		expect(draft.street).toBe('Av 1');
		expect(draft.city).toBe('Madrid');
		expect(serializeDraftValue(meta, draft)).toEqual({ street: 'Av 1', city: 'Madrid', zip: '28001', nested_field: 'portal' });
	});

	it('reporta errores de cliente por path (address.city)', async () => {
		const meta = await toNestedFieldMeta(sanitizedAddress);
		const badDraft = formatDraftValue(meta, { street: 'ok', city: '', zip: '' }, 'edit', fmt, false) as Record<
			string,
			unknown
		>;
		const clientErrors = collectErrors([meta], { address: badDraft }, { mode: 'edit', root: { address: badDraft }, event: 'submit' });
		expect(clientErrors['address.city']).toBeTruthy();
		expect(clientErrors['address.street']).toBeUndefined();
	});
});

describe('oleada group: access en groups presentacionales', () => {
	it('deniega los fields visuales bajo el grupo estructural sin inventar una clave', async () => {
		const owner = {
			...fixturePosts,
			fields: fixturePosts.fields.map((field) =>
				field.type === 'group' && field.name === 'address'
					? {
							...field,
							fields: [
								...field.fields.filter((nested) => nested.type !== 'group'),
								{
									type: 'group',
									access: { create: () => false, read: () => false },
									fields: [{ name: 'nested_field', type: 'text', label: 'Nested field' }],
								} as CollectionField,
							],
						}
					: field,
			),
		} as Collection;
		const req = { user: null, collection: owner, config: fieldsAppConfig };
		const input = { address: { street: 'Av 1', nested_field: 'secreto' } };

		const filtered = await filterFieldsByAccess({ owner, operation: 'create', req, body: input });
		expect(filtered).toEqual({ address: { street: 'Av 1' } });

		const [readDoc] = await stripFieldAccess({
			owner,
			req,
			docs: [{ address: { street: 'Av 1', nested_field: 'secreto' } }],
		});
		expect(readDoc.address).toEqual({ street: 'Av 1' });
	});
});
