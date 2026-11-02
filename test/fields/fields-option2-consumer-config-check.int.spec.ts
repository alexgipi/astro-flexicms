import { describe, expect, it } from 'vitest';

import { sanitizeUiHtml } from '@flexicms/core/admin/ui-html';
import { toClientField } from '@flexicms/core/flexi/client-field';
import { validateConfig } from '@flexicms/core/flexi/config-helpers';

import { consumerConfig, consumerPages, consumerUiField } from './fixtures/consumer-config';

// Migrado de scripts/tests/fields-option2-consumer-config-check.ts.
// La config del consumidor vive en `fixtures/consumer-config.ts` (spec T3.1/T5.1).
describe('consumer config: campo option2 `ui` en pages', () => {
	it('valida la config del consumidor sin errores', () => {
		expect(validateConfig(consumerConfig)).toEqual([]);
	});

	it('expone la colección pages con exactamente un campo ui', () => {
		const uiFields = consumerPages.fields.filter((field) => field.type === 'ui');
		expect(uiFields).toHaveLength(1);
	});

	it('el campo ui no es un campo de datos', () => {
		expect(toClientField(consumerUiField).name).toBe('');
	});

	it('conserva el HTML del fixture salvo el rel de seguridad añadido al enlace', () => {
		const description = consumerUiField.admin?.description;
		expect(description).toBeTruthy();

		const sanitized = sanitizeUiHtml(description!);
		expect(sanitized).toBe(description!.replace('target="_blank"', 'target="_blank" rel="noopener noreferrer"'));
		expect(sanitized).toContain('<strong>slug</strong>');
		expect(sanitized).toContain('target="_blank"');
	});
});
