import { describe, expect, it } from 'vitest';

import { collectErrors, formatDraftValue, serializeDraftValue } from '@flexicms/core/admin/field-form';
import { toNestedFieldMeta } from '@flexicms/core/admin/form-meta';
import { buildPatch } from '@flexicms/core/casting';
import { sanitizeFields } from '@flexicms/core/flexi/client-field';
import { validateConfig } from '@flexicms/core/flexi/config-helpers';
import { flattenContainerFields } from '@flexicms/core/layout';
import { defaultValidateType, validateFieldsData } from '@flexicms/core/validation';

import { fieldsAppConfig, fixturePosts } from './fixtures/app-config';

// Migrado de scripts/tests/oleada-array-check.ts.
const sanitized = sanitizeFields(fixturePosts.fields);
const gallery = flattenContainerFields(fixturePosts.fields).find((field) => field.name === 'gallery') as never;
const sanitizedGallery = flattenContainerFields(sanitizeFields(fixturePosts.fields)).find(
	(field) => field.name === 'gallery',
) as never;

const fmt = {
	stringify: (value: unknown) => (value === null || value === undefined ? '' : String(value)),
	resolveDefault: (value: unknown) => (value === null || value === undefined ? '' : String(value)),
};

describe('oleada array: config y meta del cliente', () => {
	it('valida la config del fixture con el array', () => {
		expect(validateConfig(fieldsAppConfig)).toEqual([]);
	});

	it('conserva el tipo, labels, límites y fields del array', () => {
		const field = sanitizedGallery as unknown as {
			type: string;
			labels: unknown;
			minRows: number;
			maxRows: number;
			fields: Array<{ name: string; required?: boolean }>;
		};
		expect(field.type).toBe('array');
		expect(field.labels).toEqual({ singular: 'Imagen', plural: 'Imágenes' });
		expect(field.minRows).toBe(1);
		expect(field.maxRows).toBe(5);
		expect(field.fields.map((sub) => sub.name)).toEqual(['url', 'alt', 'caption']);
		expect(field.fields.find((sub) => sub.name === 'url')?.required).toBe(true);
	});

	it('serializa la meta anidada del array para el Admin', async () => {
		const meta = await toNestedFieldMeta(sanitizedGallery);
		expect(meta.type).toBe('array');
		expect(meta.minRows).toBe(1);
		expect(meta.isSortable).toBe(true);
		expect(meta.addRowLabel).toBe('Añadir imagen');
		expect(meta.rowLabel).toBe('alt');
		expect(meta.fields?.length).toBe(3);
	});
});

describe('oleada array: casting del server', () => {
	it('filtra _key y props extra quedándose con los campos declarados', () => {
		const patch = buildPatch(fixturePosts, {
			gallery: [{ url: '/a.jpg', alt: 'A', _key: 'k1', extra: 'zzz' }],
		});
		expect(patch.gallery).toEqual([{ url: '/a.jpg', alt: 'A' }]);
	});

	it('acepta un array vacío', () => {
		expect(buildPatch(fixturePosts, { gallery: [] }).gallery).toEqual([]);
	});
});

describe('oleada array: validación', () => {
	it('aplica minRows y maxRows', () => {
		expect(defaultValidateType(gallery, [])).toBe('El campo Galería debe tener al menos 1 filas');
		expect(defaultValidateType(gallery, [{ url: 'x' }])).toBe(true);

		const six = Array.from({ length: 6 }, (_, index) => ({ url: String(index) }));
		expect(defaultValidateType({ ...(gallery as object), minRows: undefined, maxRows: 5 } as never, six)).toBe(
			'El campo Galería no puede superar 5 filas',
		);
	});

	it('valida la fila por path: url requerida en gallery.0', () => {
		const errors = validateFieldsData(
			sanitized,
			{ title: 'T', slug: 't', gallery: [{ url: '' }] },
			{ data: {}, operation: 'create' },
		);
		const rowUrl = errors.find(
			(error) => String(error.field).startsWith('gallery') && String(error.field).includes('url'),
		);
		expect(rowUrl).toBeDefined();
	});
});

describe('oleada array: draft del cliente', () => {
	it('añade _key estable al draft y la elimina al serializar', async () => {
		const meta = await toNestedFieldMeta(sanitizedGallery);
		const draft = formatDraftValue(meta, [{ url: '/a.jpg', alt: 'A', _key: 'pre' }], 'edit', fmt, false) as Array<
			Record<string, unknown>
		>;
		expect(draft.length).toBe(1);
		expect(typeof draft[0]._key).toBe('string');
		expect(typeof draft[0].id).toBe('string');
		expect(draft[0].url).toBe('/a.jpg');

		const serialized = serializeDraftValue(meta, draft) as Array<Record<string, unknown>>;
		expect('_key' in serialized[0]).toBe(false);
		expect(serialized[0]).toEqual({ id: draft[0].id, url: '/a.jpg', alt: 'A', caption: '' });
	});

	it('conserva el id de fila existente al formatear y serializar', async () => {
		const meta = await toNestedFieldMeta(sanitizedGallery);
		const draft = formatDraftValue(meta, [{ id: 'row-fixed', url: '/a.jpg', alt: 'A' }], 'edit', fmt, false) as Array<
			Record<string, unknown>
		>;
		expect(draft[0].id).toBe('row-fixed');
		const serialized = serializeDraftValue(meta, draft) as Array<Record<string, unknown>>;
		expect(serialized[0].id).toBe('row-fixed');
	});

	it('reporta errores de cliente por path (gallery.0.url)', async () => {
		const meta = await toNestedFieldMeta(sanitizedGallery);
		const badDraft = formatDraftValue(meta, [{ url: '', alt: 'ok', _key: 'p' }], 'edit', fmt, false) as Array<
			Record<string, unknown>
		>;
		const clientErrors = collectErrors([meta], { gallery: badDraft }, { mode: 'edit', root: { gallery: badDraft }, event: 'submit' });
		expect(clientErrors['gallery.0.url']).toBeTruthy();
		expect(clientErrors['gallery.0.alt']).toBeUndefined();
	});

	it('reporta minRows por path en el propio array', async () => {
		const meta = await toNestedFieldMeta(sanitizedGallery);
		const clientErrors = collectErrors(
			[{ ...meta, minRows: 1 }],
			{ gallery: [] },
			{ mode: 'edit', root: { gallery: [] }, event: 'submit' },
		);
		expect(clientErrors['gallery']).toBeTruthy();
	});
});
