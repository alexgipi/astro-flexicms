import { describe, expect, it } from 'vitest';

import {
	countErrorsInFields,
	countErrorsUnderPrefix,
	countGroupErrors,
	countRowErrors,
	countTabErrors,
	describeFieldErrors,
} from '@flexicms/core/admin/field-errors';
import type { FormFieldMeta } from '@flexicms/core/admin/form-meta';

function field(overrides: Partial<FormFieldMeta> & Pick<FormFieldMeta, 'name' | 'type' | 'label'>): FormFieldMeta {
	return {
		required: false,
		allowedCreate: true,
		allowedUpdate: true,
		allowedRead: true,
		...overrides,
	};
}

describe('field-errors: conteo por contenedor', () => {
	const seoTitle = field({ name: 'seo_title', type: 'text', label: 'Título SEO', required: true });
	const propId = field({ name: 'prop_id', type: 'text', label: 'Propiedad ID' });
	const city = field({ name: 'city', type: 'text', label: 'Ciudad', required: true });
	const street = field({ name: 'street', type: 'text', label: 'Calle' });
	const address = field({
		name: 'address',
		type: 'group',
		label: 'Dirección',
		fields: [street, city],
	});
	const directory = field({
		name: '',
		type: 'group',
		label: 'Dirección',
		fields: [street, city],
	});
	const url = field({ name: 'url', type: 'text', label: 'URL', required: true });
	const caption = field({ name: 'caption', type: 'textarea', label: 'Caption' });
	const gallery = field({
		name: 'gallery',
		type: 'array',
		label: 'Galería',
		fields: [url, caption],
	});
	const tabs = field({
		name: '',
		type: 'tabs',
		label: 'Organización',
		tabs: [
			{ name: 'seo', label: 'SEO', fields: [seoTitle] },
			{ label: 'Propiedades', fields: [propId] },
		],
	});
	const fields = [tabs, directory, gallery];

	it('cuenta los errores de una tab con name y otra sin name', () => {
		const errors = { 'seo.seo_title': 'Required', prop_id: 'Required' };
		const visibleTabs = tabs.tabs ?? [];
		expect(countTabErrors(visibleTabs[0], '', errors)).toBe(1);
		expect(countTabErrors(visibleTabs[1], '', errors)).toBe(1);

		expect(countTabErrors(visibleTabs[0], '', { prop_id: 'Required' })).toBe(0);
		expect(countTabErrors(visibleTabs[1], '', { 'seo.seo_title': 'Required' })).toBe(0);
	});

	it('cuenta presentacional (hijos en el padre) y con name (prefijo del group)', () => {
		expect(countGroupErrors(directory, '', '', { city: 'Required' })).toBe(1);
		expect(countGroupErrors(address, 'address', 'address', { 'address.city': 'Required' })).toBe(1);
		expect(countGroupErrors(address, 'address', 'address', { 'address.city': 'A', 'address.street': 'B' })).toBe(2);
		expect(countErrorsUnderPrefix({ gallery: 'Min rows', 'gallery.0.url': 'Required' }, 'gallery')).toBe(2);
	});

	it('cuenta errores de array y de cada fila (`0`, `1`, …)', () => {
		const errors = {
			'gallery.0.url': 'Required',
			'gallery.0.caption': 'Too long',
			'gallery.1.url': 'Required',
		};
		expect(countErrorsUnderPrefix(errors, 'gallery')).toBe(3);
		expect(countRowErrors(errors, 'gallery', 0)).toBe(2);
		expect(countRowErrors(errors, 'gallery', 1)).toBe(1);
		expect(countRowErrors(errors, 'gallery', 2)).toBe(0);
	});

	it('incluye los errores de contenedores anidados al contar un subtree', () => {
		expect(countErrorsInFields(fields, '', { 'seo.seo_title': 'A', city: 'B', 'gallery.0.url': 'C' })).toBe(3);
	});
});

describe('field-errors: descripción jerárquica para el toast', () => {
	const label = field({ name: 'label', type: 'text', label: 'Label', required: true });
	const linkGroup = field({
		name: 'link',
		type: 'group',
		label: 'Link',
		fields: [label],
	});
	const linkArray = field({
		name: 'links',
		type: 'array',
		label: 'Links',
		fields: [linkGroup],
	});
	const type = field({ name: 'type', type: 'text', label: 'Type', required: true });
	const hero = field({
		name: 'hero',
		type: 'group',
		label: 'Hero',
		fields: [type, linkArray],
	});
	const seoTitle = field({ name: 'seo_title', type: 'text', label: 'Título SEO', required: true });
	const tabs = field({
		name: '',
		type: 'tabs',
		label: 'Organización',
		tabs: [{ name: 'seo', label: 'SEO', fields: [seoTitle] }],
	});
	const city = field({ name: 'city', type: 'text', label: 'Ciudad', required: true });
	const directory = field({ name: '', type: 'group', label: 'Dirección', fields: [city] });
	const url = field({ name: 'url', type: 'text', label: 'URL', required: true });
	const gallery = field({ name: 'gallery', type: 'array', label: 'Galería', fields: [url] });
	const fields = [hero, tabs, directory, gallery];

	it('usa labels configurados y concatena tab, array (Label N) y group', () => {
		const entries = describeFieldErrors(
			fields,
			{
				'hero.links.0.link.label': 'Required',
				'seo.seo_title': 'Required',
				city: 'Required',
				'gallery.0.url': 'Required',
			},
			{ language: 'es', fallbackLanguage: 'en' },
		);
		expect(entries.map((entry) => entry.chain.join(' → '))).toEqual([
			'Hero → Links 01 → Link → Label',
			'SEO → Título SEO',
			'Dirección → Ciudad',
			'Galería 01 → URL',
		]);
	});

	it('añade errores no resueltos al final sin duplicar', () => {
		const entries = describeFieldErrors(fields, { 'gallery.0.url': 'Required', unknown_field: 'X' }, { language: 'en' });
		expect(entries.map((entry) => entry.chain.join(' → '))).toEqual([
			'Galería 01 → URL',
			'unknown_field',
		]);
	});
});
