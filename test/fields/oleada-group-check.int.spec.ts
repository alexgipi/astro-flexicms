import { describe, expect, it } from 'vitest';

import { collectErrors, formatDraftValue, serializeDraftValue } from '@flexicms/core/admin/field-form';
import { toNestedFieldMeta } from '@flexicms/core/admin/form-meta';
import { buildPatch, emptyValue } from '@flexicms/core/casting';
import { sanitizeFields } from '@flexicms/core/flexi/client-field';
import { validateConfig } from '@flexicms/core/flexi/config-helpers';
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

	it('conserva el tipo y los fields anidados del group', () => {
		const field = sanitizedAddress as unknown as {
			type: string;
			fields: Array<{ name: string; required?: boolean }>;
		};
		expect(field.type).toBe('group');
		expect(field.fields.map((sub) => sub.name)).toEqual(['street', 'city', 'zip']);
		expect(field.fields.find((sub) => sub.name === 'city')?.required).toBe(true);
	});

	it('serializa la meta anidada del group', async () => {
		const meta = await toNestedFieldMeta(sanitizedAddress);
		expect(meta.type).toBe('group');
		expect(meta.fields?.length).toBe(3);
	});
});

describe('oleada group: casting del server', () => {
	it('filtra _key y props extra quedándose con los campos declarados', () => {
		const patch = buildPatch(fixturePosts, {
			address: { street: 'Av 1', city: 'Madrid', zip: '28001', _key: 'k1', extra: 'zzz' },
		});
		expect(patch.address).toEqual({ street: 'Av 1', city: 'Madrid', zip: '28001' });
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
});

describe('oleada group: draft del cliente', () => {
	it('hace round-trip del group en draft y serialize', async () => {
		const meta = await toNestedFieldMeta(sanitizedAddress);
		const draft = formatDraftValue(
			meta,
			{ street: 'Av 1', city: 'Madrid', zip: '28001' },
			'edit',
			fmt,
			false,
		) as Record<string, unknown>;
		expect(draft.street).toBe('Av 1');
		expect(draft.city).toBe('Madrid');
		expect(serializeDraftValue(meta, draft)).toEqual({ street: 'Av 1', city: 'Madrid', zip: '28001' });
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
