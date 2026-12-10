import { describe, expect, it } from 'vitest';
import {
	defaultFieldSingular,
	formatFieldLabel,
	resolveConfiguredLabel,
} from '@flexicms/core/flexi/labels';

describe('default field labels (Payload-style)', () => {
	describe('formatFieldLabel', () => {
		it('splits camelCase boundaries with a space and uppercases the first letter', () => {
			expect(formatFieldLabel('userSurname')).toBe('User Surname');
			expect(formatFieldLabel('startDate')).toBe('Start Date');
		});

		it('keeps underscores intact, only uppercasing the first letter', () => {
			expect(formatFieldLabel('postal_code')).toBe('Postal_code');
			expect(formatFieldLabel('payment_methods')).toBe('Payment_methods');
		});

		it('leaves already formatted names untouched', () => {
			expect(formatFieldLabel('Address')).toBe('Address');
			expect(formatFieldLabel('Title')).toBe('Title');
		});

		it('returns an empty string for empty names', () => {
			expect(formatFieldLabel('')).toBe('');
		});
	});

	describe('defaultFieldSingular', () => {
		it('singularizes plural-looking names without touching underscores', () => {
			expect(defaultFieldSingular('payment_methods')).toBe('Payment_method');
			expect(defaultFieldSingular('items')).toBe('Item');
			expect(defaultFieldSingular('categories')).toBe('Category');
		});

		it('does not singularize names ending in ss/us/is or invariant plurals', () => {
			expect(defaultFieldSingular('address')).toBe('Address');
			expect(defaultFieldSingular('news')).toBe('News');
		});

		it('leaves singular names untouched', () => {
			expect(defaultFieldSingular('userSurname')).toBe('User Surname');
		});
	});

	describe('integration with resolveConfiguredLabel', () => {
		it('uses the configured label when present', () => {
			expect(resolveConfiguredLabel('Custom', 'es', 'en', formatFieldLabel('postal_code'))).toBe('Custom');
			expect(
				resolveConfiguredLabel({ en: 'Content', es: 'Contenido' }, 'es', 'en', formatFieldLabel('userSurname')),
			).toBe('Contenido');
		});

		it('falls back to the formatted field name', () => {
			expect(resolveConfiguredLabel(undefined, 'es', 'en', formatFieldLabel('userSurname'))).toBe('User Surname');
			expect(resolveConfiguredLabel(undefined, 'es', 'en', formatFieldLabel('postal_code'))).toBe('Postal_code');
		});
	});
});
