import { describe, expect, it } from 'vitest';
import { translations as allTranslations } from '@flexicms/translations/all';
import { ca } from '@flexicms/translations/languages/ca';
import { en } from '@flexicms/translations/languages/en';
import { es } from '@flexicms/translations/languages/es';
import { fr } from '@flexicms/translations/languages/fr';
import { createTranslator, getLanguageName } from '@flexicms/translations';
import { mergeTranslations } from '@flexicms/translations/utilities';

describe('@flexicms/translations', () => {
	it('exposes the four integrated resources with a consistent catalog', () => {
		expect(Object.keys(allTranslations)).toEqual(['en', 'es', 'ca', 'fr']);
		for (const resource of [es, ca, fr]) {
			expect(Object.keys(resource)).toEqual(Object.keys(en));
			expect(Object.keys(resource.general)).toEqual(Object.keys(en.general));
			expect(Object.keys(resource.general.selectedCount)).toEqual(['one', 'other']);
		}
	});

	it('resolves the active language and falls back for missing keys', () => {
		const t = createTranslator({
			language: 'es',
			fallbackLanguage: 'en',
			translations: { en, es: { general: { save: 'Guardar' } } },
			overrides: { es: { general: { save: 'Guardar ahora' } } },
		});

		expect(t('general.save')).toBe('Guardar ahora');
		expect(t('general.cancel')).toBe('Cancel');
	});

	it('returns a missing dot-path instead of undefined or throwing', () => {
		const t = createTranslator({
			language: 'it',
			fallbackLanguage: 'en',
			translations: { en },
		});

		expect(t('general.save')).toBe('Save');
		expect(t('general.customMissing' as 'general.save')).toBe('general.customMissing');
	});

	it('deeply merges overrides without deleting sibling keys or mutating resources', () => {
		const override = {
			general: { save: 'Guardar' },
			custom: { welcome: 'Hola {{site}}' },
		} as const;
		const merged = mergeTranslations(en, override);

		expect(merged.general.save).toBe('Guardar');
		expect(merged.general.cancel).toBe('Cancel');
		expect((merged as Record<string, unknown>).custom).toEqual({ welcome: 'Hola {{site}}' });
		expect(en.general.save).toBe('Save');
	});

	it('interpolates strings and preserves placeholders with no value', () => {
		const t = createTranslator({
			language: 'en',
			fallbackLanguage: 'en',
			translations: { en },
		});

		expect(t('general.searchPlaceholder', { label: 'Pages' })).toBe('Search Pages…');
		expect(t('general.pageSummary', { start: 1, end: 10 })).toBe('1–10 of {{total}}');
	});

	it('uses Intl.PluralRules for the active language and interpolates count', () => {
		const t = createTranslator({
			language: 'en',
			fallbackLanguage: 'en',
			translations: { en },
		});

		expect(t('general.selectedCount', { count: 1 })).toBe('1 item selected');
		expect(t('general.selectedCount', { count: 3 })).toBe('3 items selected');

		const french = createTranslator({ language: 'fr', translations: { en, fr } });
		expect(french('general.selectedCount', { count: 0 })).toBe('0 élément sélectionné');
	});

	it('returns native language names and safely falls back for unknown codes', () => {
		expect(getLanguageName('es')).toBe('español');
		expect(getLanguageName('x-unknown')).toBe('x-unknown');
	});
});
