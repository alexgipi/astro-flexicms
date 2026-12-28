import { describe, expect, it } from 'vitest';
import {
	overlaySharedDraftFields,
	sharedFieldNames,
} from '@flexicms/core/admin/localized-draft';
import type { FormFieldMeta } from '@flexicms/core/admin/form-meta';

const meta = (field: Record<string, unknown>): FormFieldMeta =>
	field as unknown as FormFieldMeta;

const fields: FormFieldMeta[] = [
	meta({ name: 'title', type: 'text', localized: true }),
	meta({ name: 'body', type: 'textarea' }),
	meta({
		type: 'row',
		fields: [
			meta({ name: 'compact', type: 'checkbox' }),
			meta({ name: 'aux_note', type: 'textarea', localized: true }),
		],
	}),
	meta({
		type: 'group',
		name: 'sharedGroup',
		fields: [meta({ name: 'note', type: 'text' })],
	}),
];

describe('localized-draft: campos no localizados compartidos entre locales', () => {
	it('identifica solo los campos raíz no localizados, aplanando contenedores de layout', () => {
		expect(sharedFieldNames(fields)).toEqual(['body', 'compact', 'sharedGroup']);
	});

	it('hereda los campos no localizados vivos y conserva los localized del destino', () => {
		const previousEn = {
			title: 'Fibonacci',
			body: 'The Fibonacci sequence is a list of numbers…',
			compact: true,
			aux_note: 'English note',
			sharedGroup: { note: 'new shared note' },
			_status: 'published',
		};
		const cachedEs = {
			title: 'La sucesión de Fibonacci',
			body: 'La sucesión de Fibonacci consiste en una lista…',
			compact: false,
			aux_note: 'Nota antigua en español',
			sharedGroup: { note: 'nota antigua' },
			_status: 'draft',
		};

		const next = overlaySharedDraftFields(cachedEs, previousEn, fields);

		expect(next.title).toBe('La sucesión de Fibonacci');
		expect(next.aux_note).toBe('Nota antigua en español');
		expect(next.body).toBe(previousEn.body);
		expect(next.compact).toBe(true);
		expect(next.sharedGroup).toEqual({ note: 'new shared note' });
		// El borrador original no se muta.
		expect(cachedEs.body).toBe('La sucesión de Fibonacci consiste en una lista…');
	});

	it('no borra campos compartidos ausentes en el origen', () => {
		const next = overlaySharedDraftFields(
			{ title: 'Título', body: 'Cuerpo', compact: true },
			{ title: 'Title', body: undefined },
			fields,
		);
		expect(next.body).toBeUndefined();
		expect(next.compact).toBe(true);
		expect(next.title).toBe('Título');
	});
});
