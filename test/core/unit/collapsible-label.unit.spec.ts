import { describe, expect, it } from 'vitest';
import type { CollectionField, FieldLabelFunction, FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { validateConfig } from '@flexicms/core/flexi/config-helpers';
import { sanitizeFields, toClientField } from '@flexicms/core/flexi/client-field';
import { toNestedFieldMeta } from '@flexicms/core/admin/form-meta';
import { collapsibleContentData } from '@flexicms/core/admin/field-form';
import { resolveFieldLabel } from '@flexicms/core/flexi/labels';
import { describeFieldErrors } from '@flexicms/core/admin/field-errors';

// Debe compilar tal cual el ejemplo de la doc de Payload (data: Record<string, any>).
const dynamicLabel: FieldLabelFunction = ({ data }) => data?.title || 'Untitled';

describe('collapsible label dinámico', () => {
	it('validateConfig acepta label función solo en collapsible', () => {
		const config: FlexiCmsConfig = {
			name: 'collapsible-label-test',
			db: {} as FlexiCmsConfig['db'],
			collections: [
				{
					slug: 'pages',
					fields: [
						{
							type: 'collapsible',
							label: dynamicLabel,
							fields: [{ name: 'title', type: 'text' }],
						},
					],
				},
			],
		};
		expect(validateConfig(config)).toEqual([]);

		const invalid: FlexiCmsConfig = {
			name: 'collapsible-label-invalid',
			db: {} as FlexiCmsConfig['db'],
			collections: [
				{
					slug: 'pages',
					fields: [
						{
							name: 'title',
							type: 'text',
							label: dynamicLabel as unknown as string,
						},
					],
				},
			],
		};
		expect(validateConfig(invalid).some((error) => error.includes("'label'"))).toBe(true);
	});

	it('collapsible sigue exigiendo label', () => {
		const config: FlexiCmsConfig = {
			name: 'collapsible-missing-label',
			db: {} as FlexiCmsConfig['db'],
			collections: [
				{
					slug: 'pages',
					fields: [
						{
							type: 'collapsible',
							fields: [{ name: 'title', type: 'text' }],
						} as unknown as CollectionField,
					],
				},
			],
		};
		expect(validateConfig(config).some((error) => error.includes('collapsible'))).toBe(true);
	});

	it('serializa la función en labelFunction sin perder la meta', async () => {
		const field = {
			type: 'collapsible',
			label: dynamicLabel,
			fields: [{ name: 'title', type: 'text' }],
		} as unknown as CollectionField;

		const sanitized = sanitizeFields([field]);
		expect(typeof sanitized[0].label).toBe('function');

		const client = toClientField(field);
		expect(typeof client.label).toBe('string');
		expect(client.label).toBe('');
		expect(client.labelFunction?.__flexicmsFn).toContain('Untitled');
		const json = JSON.stringify(client);
		expect(json).toContain('"__flexicmsFn"');
		expect(json).not.toContain('label":function');

		const meta = await toNestedFieldMeta(field);
		expect(meta.labelFunction?.__flexicmsFn).toContain('Untitled');
		expect(meta.fields?.[0]?.name).toBe('title');
	});

	it('propaga labelFunction en collapsible anidado', async () => {
		const field = {
			name: 'seo',
			type: 'group',
			fields: [
				{
					type: 'collapsible',
					label: ({ data }: { data?: Record<string, unknown> }) => data?.title || 'SEO',
					fields: [{ name: 'title', type: 'text' }],
				},
			],
		} as unknown as CollectionField;

		const meta = await toNestedFieldMeta(field);
		const nested = meta.fields?.[0];
		expect(nested?.type).toBe('collapsible');
		expect(nested?.labelFunction?.__flexicmsFn).toContain('SEO');
	});

	it('resolveFieldLabel evalúa con data y path, resuelve mapas localizados y hace fallback', async () => {
		const field = {
			type: 'collapsible',
			label: dynamicLabel,
			fields: [{ name: 'title', type: 'text' }],
		} as unknown as CollectionField;
		const meta = await toNestedFieldMeta(field);

		expect(
			resolveFieldLabel({
				label: meta.label,
				labelFunction: meta.labelFunction,
				data: { title: 'Mi página' },
				path: 'seo',
				language: 'es',
				fallbackLanguage: 'en',
				fallback: '',
			}),
		).toBe('Mi página');

		expect(
			resolveFieldLabel({
				label: meta.label,
				labelFunction: meta.labelFunction,
				data: {},
				path: 'seo',
				language: 'es',
				fallbackLanguage: 'en',
				fallback: '',
			}),
		).toBe('Untitled');

		const pathFn = { __flexicmsFn: "({ path }) => `Path:${path}`" };
		expect(
			resolveFieldLabel({
				label: '',
				labelFunction: pathFn,
				data: {},
				path: 'gallery.0',
				language: 'es',
				fallbackLanguage: 'en',
				fallback: '',
			}),
		).toBe('Path:gallery.0');

		const localizedFn = { __flexicmsFn: "({ data }) => data?.title || { en: 'Untitled', es: 'Sin título' }" };
		expect(
			resolveFieldLabel({
				label: '',
				labelFunction: localizedFn,
				data: {},
				path: '',
				language: 'es',
				fallbackLanguage: 'en',
				fallback: '',
			}),
		).toBe('Sin título');

		const throwingFn = { __flexicmsFn: '() => { throw new Error("boom") }' };
		expect(
			resolveFieldLabel({
				label: 'Estático',
				labelFunction: throwingFn,
				data: {},
				path: '',
				language: 'es',
				fallbackLanguage: 'en',
				fallback: 'Fallback',
			}),
		).toBe('Estático');
	});

	it('collapsibleContentData limita data a los campos del collapsible (no todo el documento)', async () => {
		const meta = await toNestedFieldMeta({
			type: 'collapsible',
			label: dynamicLabel,
			fields: [
				{ name: 'title', type: 'text' },
				{ type: 'row', fields: [{ name: 'subtitle', type: 'text' }] },
				{ type: 'group', name: 'seo', fields: [{ name: 'description', type: 'text' }] },
			],
		} as unknown as CollectionField);

		const holder = {
			id: 'doc-1',
			title: 'Portada',
			subtitle: 'Sub',
			seo: { description: 'Desc' },
			unrelated: 'fuera',
		};
		expect(collapsibleContentData(meta.fields, holder)).toEqual({
			title: 'Portada',
			subtitle: 'Sub',
			seo: { description: 'Desc' },
		});
	});

	it('describeFieldErrors usa el label dinámico con solo el contenido del collapsible', async () => {
		const fields = await Promise.all([
			toNestedFieldMeta({
				type: 'collapsible',
				label: ({ data }: { data: Record<string, unknown> }) => Object.keys(data).sort().join(',') || 'Vacío',
				fields: [{ name: 'title', type: 'text' }],
			} as unknown as CollectionField),
		]);

		const entries = describeFieldErrors(
			fields,
			{ title: 'Requerido' },
			{
				language: 'es',
				fallbackLanguage: 'en',
				data: { title: 'Portada', otherField: 'fuera', id: 'doc-1' },
			},
		);
		expect(entries).toHaveLength(1);
		expect(entries[0].chain).toEqual(['title', 'Title']);
	});
});
