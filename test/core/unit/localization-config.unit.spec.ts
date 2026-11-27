import { describe, expect, it } from 'vitest';
import { validateConfig } from '@flexicms/core/flexi/config-helpers';
import { postgresColumnType } from '@flexicms/db/postgres';
import {
	configLocales,
	isAllLocalesToken,
	localeCodes,
	normalizeLocales,
	resolveLocaleContext,
	resolveLocalizedValue,
} from '@flexicms/core/localization/resolve';
import type { CollectionField, FlexiCmsConfig, LocalizationConfig } from '@flexicms/core/flexi/types';

const localization: LocalizationConfig = {
	locales: [
		'en',
		{ code: 'es', label: 'Español' },
		{ code: 'de', fallbackLocale: 'en' },
		{ code: 'ar', rtl: true },
	],
	defaultLocale: 'en',
};

function config(overrides?: {
	localization?: LocalizationConfig;
	fields?: CollectionField[];
	globals?: FlexiCmsConfig['globals'];
}): FlexiCmsConfig {
	return {
		name: 'localization-config-test',
		db: {} as FlexiCmsConfig['db'],
		localization: overrides?.localization,
		collections: [
			{ slug: 'articles', fields: overrides?.fields ?? [{ name: 'title', type: 'text' }] },
		],
		globals: overrides?.globals,
	};
}

describe('Localization config (F1: R1–R3)', () => {
	it('accepts string and object locales with labels, rtl and fallbackLocale', () => {
		expect(validateConfig(config({ localization }))).toEqual([]);
	});

	it('normalizes string locales to { code } and exposes codes and labels', () => {
		const locales = configLocales(config({ localization }));
		expect(locales.map((l) => l.code)).toEqual(['en', 'es', 'de', 'ar']);
		expect(locales[0]).toEqual({ code: 'en' });
		expect(normalizeLocales(['en', { code: 'es' }])).toEqual([{ code: 'en' }, { code: 'es' }]);
		expect(localeCodes(config({ localization }))).toEqual(new Set(['en', 'es', 'de', 'ar']));
	});

	it('rejects empty locales and a defaultLocale outside the codes', () => {
		expect(validateConfig(config({ localization: { locales: [], defaultLocale: 'en' } })))
			.toEqual(expect.arrayContaining([expect.stringMatching(/localization\.locales debe ser un array no vacío/)]));
		expect(validateConfig(config({
			localization: { locales: ['en'], defaultLocale: 'es' },
		}))).toEqual(expect.arrayContaining([
			expect.stringMatching(/localization\.defaultLocale debe coincidir con uno de los códigos/),
		]));
	});

	it('rejects duplicate codes and missing code in object locales', () => {
		const errors = validateConfig(config({
			localization: {
				locales: ['en', { code: 'en' }, { label: 'Sin código' } as unknown as LocalizationConfig['locales'][number]],
				defaultLocale: 'en',
			},
		}));
		expect(errors).toEqual(expect.arrayContaining([
			expect.stringMatching(/código de locale duplicado 'en'/),
			expect.stringMatching(/'code' es obligatorio/),
		]));
	});

	it('rejects fallbackLocale referencing unknown codes, invalid rtl/label/fallback and non-function filterAvailableLocales', () => {
		const errors = validateConfig(config({
			localization: {
				locales: [
					'en',
					{ code: 'es', fallbackLocale: 'fr' },
					{ code: 'de', rtl: 'yes' as unknown as boolean, label: '' },
					{ code: 'ca', fallbackLocale: [true] as unknown as string[] },
				],
				defaultLocale: 'en',
				fallback: 'no' as unknown as boolean,
				filterAvailableLocales: 'x' as unknown as LocalizationConfig['filterAvailableLocales'],
			},
		}));
		expect(errors).toEqual(expect.arrayContaining([
			expect.stringMatching(/\(es\): 'fallbackLocale' referencia el código inexistente 'fr'/),
			expect.stringMatching(/\(de\): 'rtl' debe ser boolean/),
			expect.stringMatching(/\(de\): 'label' debe ser un string no vacío/),
			expect.stringMatching(/\(ca\): 'fallbackLocale' referencia el código inexistente 'true'/),
			expect.stringMatching(/localization\.fallback debe ser boolean/),
			expect.stringMatching(/localization\.filterAvailableLocales debe ser una función/),
		]));
	});

	it('accepts localized on data fields and rejects it on presentation-only types or without root localization', () => {
		expect(validateConfig(config({
			localization,
			fields: [
				{ name: 'title', type: 'text', localized: true },
				{ name: 'sections', type: 'blocks', localized: true, blocks: [{ slug: 'copy', fields: [] }] },
				{ name: 'meta', type: 'group', localized: true, fields: [{ name: 'seo', type: 'text' }] },
				{ name: 'items', type: 'array', fields: [{ name: 'label', type: 'text', localized: true }] },
			],
		}))).toEqual([]);

		expect(validateConfig(config({
			localization,
			fields: [
				{ name: 'nav', type: 'tabs', tabs: [{ label: 'Main', fields: [{ name: 'x', type: 'text' }] }], localized: true } as unknown as CollectionField,
				{ name: 'note', type: 'ui', localized: true } as unknown as CollectionField,
				{ type: 'group', localized: true, fields: [{ name: 'y', type: 'text' }] } as unknown as CollectionField,
			],
		}))).toEqual(expect.arrayContaining([
			expect.stringMatching(/'localized' no está soportado en type 'tabs'/),
			expect.stringMatching(/'localized' no está soportado en type 'ui'/),
			expect.stringMatching(/'localized' requiere un 'group' con 'name'/),
		]));

		// localized: true sin localization en la config raíz (R1.3): error, no silencio.
		expect(validateConfig(config({ fields: [{ name: 'title', type: 'text', localized: true }] })))
			.toEqual(expect.arrayContaining([
				expect.stringMatching(/requiere 'localization' en la config raíz/),
			]));
		expect(validateConfig(config({
			globals: [{ slug: 'settings', label: 'Settings', fields: [{ name: 'tagline', type: 'text', localized: true }] }],
		}))).toEqual(expect.arrayContaining([
			expect.stringMatching(/global 'settings'.*requiere 'localization' en la config raíz/),
		]));
	});

	it('maps localized fields to JSONB columns in PostgreSQL regardless of type', () => {
		expect(postgresColumnType({ name: 'title', type: 'text', localized: true })).toBe('JSONB');
		expect(postgresColumnType({ name: 'title', type: 'text' })).toBe('TEXT');
		expect(postgresColumnType({ name: 'views', type: 'number', localized: true })).toBe('JSONB');
	});
});

describe('resolveLocaleContext (F1: R3.2, R7.4)', () => {
	it('returns null without localization when no locale was requested (R1.3 fast path)', () => {
		expect(resolveLocaleContext(config(), {})).toBeNull();
	});

	it('throws 400 when locale options are passed without localization config (R7.4)', () => {
		expect(() => resolveLocaleContext(config(), { locale: 'es' })).toThrowError(/requieren 'localization'/);
		expect(() => resolveLocaleContext(config(), { fallbackLocale: 'es' })).toThrowError(/requieren 'localization'/);
	});

	it('defaults to defaultLocale and applies locale-declared fallback chains (R3.2)', () => {
		const base = config({ localization });
		expect(resolveLocaleContext(base, {})).toEqual({
			activeLocale: 'en',
			fallbackChain: [],
			returnAllLocales: false,
			codes: new Set(['en', 'es', 'de', 'ar']),
		});
		// es no declara fallback → cadena: defaultLocale (ya activa no entra).
		expect(resolveLocaleContext(base, { locale: 'es' })).toEqual({
			activeLocale: 'es',
			fallbackChain: ['en'],
			returnAllLocales: false,
			codes: new Set(['en', 'es', 'de', 'ar']),
		});
		// de declara fallbackLocale: en → en ya es el default; sin duplicados.
		expect(resolveLocaleContext(base, { locale: 'de' })).toEqual({
			activeLocale: 'de',
			fallbackChain: ['en'],
			returnAllLocales: false,
			codes: new Set(['en', 'es', 'de', 'ar']),
		});
	});

	it('resolves explicit fallbackLocale (string and array) ahead of the declared chain', () => {
		const base = config({ localization });
		expect(resolveLocaleContext(base, { locale: 'es', fallbackLocale: 'de' })).toEqual({
			activeLocale: 'es',
			fallbackChain: ['de', 'en'],
			returnAllLocales: false,
			codes: new Set(['en', 'es', 'de', 'ar']),
		});
		expect(resolveLocaleContext(base, { locale: 'ar', fallbackLocale: ['de', 'es'] })).toEqual({
			activeLocale: 'ar',
			fallbackChain: ['de', 'es', 'en'],
			returnAllLocales: false,
			codes: new Set(['en', 'es', 'de', 'ar']),
		});
	});

	it('disables fallback with false, null and the none/false/null tokens (R7.1)', () => {
		const base = config({ localization });
		for (const fallbackLocale of [false, 'false', 'null', 'none', null]) {
			expect(resolveLocaleContext(base, { locale: 'es', fallbackLocale })).toEqual({
				activeLocale: 'es',
				fallbackChain: [],
				returnAllLocales: false,
				codes: new Set(['en', 'es', 'de', 'ar']),
			});
		}
	});

	it('honors fallback: false by only applying the explicit request fallback (R2)', () => {
		const base = config({
			localization: { locales: ['en', { code: 'es' }, { code: 'de', fallbackLocale: 'en' }], defaultLocale: 'en', fallback: false },
		});
		expect(resolveLocaleContext(base, { locale: 'de' })).toEqual({
			activeLocale: 'de',
			fallbackChain: [],
			returnAllLocales: false,
			codes: new Set(['en', 'es', 'de']),
		});
		expect(resolveLocaleContext(base, { locale: 'de', fallbackLocale: 'es' })).toEqual({
			activeLocale: 'de',
			fallbackChain: ['es'],
			returnAllLocales: false,
			codes: new Set(['en', 'es', 'de']),
		});
	});

	it('treats all and * as return-all-locale reads (R7.3) and rejects unknown locales', () => {
		const base = config({ localization });
		expect(isAllLocalesToken('all')).toBe(true);
		expect(isAllLocalesToken('*')).toBe(true);
		expect(resolveLocaleContext(base, { locale: 'all' })).toEqual({
			activeLocale: 'en',
			fallbackChain: [],
			returnAllLocales: true,
			codes: new Set(['en', 'es', 'de', 'ar']),
		});
		expect(resolveLocaleContext(base, { locale: '*' })).toMatchObject({ returnAllLocales: true });
		expect(() => resolveLocaleContext(base, { locale: 'fr' })).toThrowError(/locale inválido/);
		expect(() => resolveLocaleContext(base, { locale: 'es', fallbackLocale: 'fr' })).toThrowError(/fallbackLocale inválido/);
	});

	it('cuts declared fallback cycles naturally via deduplication', () => {
		const base = config({
			localization: {
				locales: [
					{ code: 'a', fallbackLocale: 'b' },
					{ code: 'b', fallbackLocale: 'a' },
				],
				defaultLocale: 'a',
			},
		});
		expect(resolveLocaleContext(base, { locale: 'b' })).toEqual({
			activeLocale: 'b',
			fallbackChain: ['a'],
			returnAllLocales: false,
			codes: new Set(['a', 'b']),
		});
	});

	it('resolves values by chain treating null as absent and preserving all-locale reads', () => {
		const resolution = resolveLocaleContext(config({ localization }), { locale: 'es' });
		expect(resolveLocalizedValue({ en: 'Hello', es: 'Hola' }, resolution)).toBe('Hola');
		expect(resolveLocalizedValue({ en: 'Hello', es: null }, resolution)).toBe('Hello');
		expect(resolveLocalizedValue({ en: 'Hello', es: undefined }, resolution)).toBe('Hello');
		expect(resolveLocalizedValue({ fr: 'X' }, resolution)).toBeUndefined();
		expect(resolveLocalizedValue({ en: 'Hello' }, resolveLocaleContext(config({ localization }), { locale: 'de' }))).toBe('Hello');
		// Sin resolución (o con all) el objeto por locale se devuelve completo.
		expect(resolveLocalizedValue({ en: 'Hello', es: 'Hola' }, null)).toEqual({ en: 'Hello', es: 'Hola' });
		const all = resolveLocaleContext(config({ localization }), { locale: 'all' });
		expect(resolveLocalizedValue({ en: 'Hello', es: 'Hola' }, all)).toEqual({ en: 'Hello', es: 'Hola' });
	});
});
