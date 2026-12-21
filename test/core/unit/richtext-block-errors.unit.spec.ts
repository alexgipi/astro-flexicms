import { describe, expect, it } from 'vitest';

import { countErrorsInFields, countErrorsUnderPrefix, describeFieldErrors } from '@flexicms/core/admin/field-errors';
import { collectErrors } from '@flexicms/core/admin/field-form';
import type { FormFieldMeta } from '@flexicms/core/admin/form-meta';

const richBody: FormFieldMeta = {
	name: 'richBody',
	type: 'richText',
	label: 'Rich body',
	required: false,
	allowedCreate: true,
	allowedUpdate: true,
	allowedRead: true,
	blocks: [
		{
			slug: 'quote',
			label: 'Contenido enriquecido',
			fields: [
				{
					name: 'text',
					type: 'text',
					label: 'Contenido',
					required: true,
					allowedCreate: true,
					allowedUpdate: true,
					allowedRead: true,
				},
			],
		},
	],
};

const EMPTY_QUOTE = { type: 'flexiBlock', attrs: { blockType: 'quote', blockName: '', text: '' } };

describe('richText: errores de campos de bloques embebidos', () => {
	it('collectErrors valida required de los campos del flexiBlock', () => {
		const doc = {
			type: 'doc',
			content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hola' }] }, EMPTY_QUOTE],
		};
		const errors = collectErrors(
			[richBody],
			{ richBody: doc },
			{ mode: 'edit', root: { richBody: doc }, event: 'submit' },
		);
		expect(Object.keys(errors)).toEqual(['richBody.block.1.text']);
		expect(errors['richBody.block.1.text']).toContain('obligatorio');
	});

	it('el índice es el número de nodo del richText (todos los nodos, también anidados)', () => {
		const doc = {
			type: 'doc',
			content: [
				{ type: 'paragraph' },
				{
					type: 'blockquote',
					content: [EMPTY_QUOTE],
				},
				EMPTY_QUOTE,
			],
		};
		const errors = collectErrors(
			[richBody],
			{ richBody: doc },
			{ mode: 'edit', root: { richBody: doc }, event: 'submit' },
		);
		expect(Object.keys(errors).sort()).toEqual([
			'richBody.block.1.0.text',
			'richBody.block.2.text',
		]);
	});

	it('describeFieldErrors sigue el patrón de blocks: campo + número de nodo y luego el campo', () => {
		const doc = {
			type: 'doc',
			content: [
				{ type: 'paragraph' },
				{ type: 'flexiBlock', attrs: { blockType: 'quote', blockName: '', text: '' } },
			],
		};
		const entries = describeFieldErrors(
			[richBody],
			{ 'richBody.block.1.text': 'El campo Contenido es obligatorio' },
			{ language: 'es', fallbackLanguage: 'en', data: { richBody: doc } },
		);
		expect(entries.map((entry) => entry.chain.join(' → '))).toEqual([
			'Rich body 02 → Contenido',
		]);
	});

	it('los contadores por contenedor incluyen los errores de bloques del richText', () => {
		const errors = { 'richBody.block.1.text': 'Required' };
		expect(countErrorsInFields([richBody], '', errors)).toBe(1);
		expect(countErrorsUnderPrefix(errors, 'richBody')).toBe(1);
	});
});
