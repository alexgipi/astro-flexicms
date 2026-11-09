import { expectTypeOf, it } from 'vitest';
import { createTranslator } from '@flexicms/translations';
import { en } from '@flexicms/translations/languages/en';
import type { TranslationKey, TranslationShape, TranslationVariables } from '@flexicms/translations';

it('types translation keys and interpolation variables', () => {
	const validKey: TranslationKey = 'general.save';
	const validVariables: TranslationVariables = { count: 2, label: 'Pages' };
	const t = createTranslator({ language: 'en', fallbackLanguage: 'en', translations: { en } });
	expectTypeOf(t(validKey, validVariables)).toEqualTypeOf<string>();

	// @ts-expect-error Keys must exist in the canonical English catalog.
	const invalidKey: TranslationKey = 'general.svae';
	void invalidKey;

	// @ts-expect-error Interpolation values are limited to strings and numbers.
	const invalidVariables: TranslationVariables = { count: true };
	void invalidVariables;

	// @ts-expect-error Arbitrary keys are not accepted by the built-in translator.
	t('not.a.catalog.key');

	// @ts-expect-error Integrated locales must provide every canonical key.
	const incompleteResource = { navigation: {} } satisfies TranslationShape<typeof en>;
	void incompleteResource;

	// @ts-expect-error Catalog leaves must remain strings.
	const incompatibleResource = { ...en, general: { ...en.general, save: 42 } } satisfies TranslationShape<typeof en>;
	void incompatibleResource;
});
