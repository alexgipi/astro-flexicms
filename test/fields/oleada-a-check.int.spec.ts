import { describe, expect, it } from 'vitest';

import { buildPatch, castValue, emptyValue } from '@flexicms/core/casting';
import { sanitizeFields, toClientField } from '@flexicms/core/flexi/client-field';
import { validateConfig, validateFieldConfig } from '@flexicms/core/flexi/config-helpers';
import { flattenContainerFields } from '@flexicms/core/layout';
import { defaultValidateType, validateFieldsData } from '@flexicms/core/validation';

import { fieldsAppConfig, fixturePosts } from './fixtures/app-config';

// Migrado de scripts/tests/oleada-a-check.ts. La config del consumidor vive en
// `fixtures/app-config.ts` (spec T3.1/T5.1).
const sanitized = sanitizeFields(fixturePosts.fields);
const flatSanitized = flattenContainerFields(sanitized);

function castFieldLike(type: string, hasMany: boolean, value: unknown): unknown {
	const field = { name: 'f', type, hasMany } as never;
	return buildPatch({ fields: [field] } as never, { f: value }).f;
}

describe('oleada A: config y serialización al cliente', () => {
	it('la config del fixture valida sin errores con los tipos nuevos', () => {
		expect(validateConfig(fieldsAppConfig)).toEqual([]);
	});

	it('sanitiza el select status con sus options y default, sin hasMany', () => {
		const status = flatSanitized.find((field) => field.name === 'status');
		expect(status?.type).toBe('select');
		expect(status?.defaultValue).toBe('draft');

		const clientStatus = toClientField(status!);
		expect(clientStatus.options?.length).toBe(3);
		expect(clientStatus.defaultValue).toBe('draft');
		expect(clientStatus.hasMany).toBeUndefined();
	});

	it('serializa el code snippet con el lenguaje del admin', () => {
		const snippet = flatSanitized.find((field) => field.name === 'snippet');
		expect(toClientField(snippet!).admin?.language).toBe('typescript');
	});

	it('mantiene hasMany en tags y no inventa isClearable', () => {
		const tags = flatSanitized.find((field) => field.name === 'tags');
		expect(tags?.hasMany).toBe(true);
		expect(toClientField(tags!).admin?.isClearable).toBeUndefined();
	});
});

describe('oleada A: casting', () => {
	it('castea los valores escalares de los tipos nuevos', () => {
		expect(castValue('email', 'a@b.co')).toBe('a@b.co');
		expect(castValue('code', 'const x = 1')).toBe('const x = 1');
		expect(castValue('radio', 'news')).toBe('news');
		expect(castValue('select', ['a', 'b'])).toBe('a');
		expect(castFieldLike('select', true, ['guide', 'tutorial'])).toEqual(['guide', 'tutorial']);
		expect(castValue('select', 'draft')).toBe('draft');
	});

	it('castea json desde string y conserva un json inválido tal cual', () => {
		expect(castValue('json', '{"a":1}')).toEqual({ a: 1 });
		expect(castValue('json', 'no-soy-json')).toBe('no-soy-json');
	});

	it('preserva los saltos de línea del code multilínea', () => {
		expect(castValue('code', 'const x = 1;\nconst y = 2;')).toBe('const x = 1;\nconst y = 2;');
	});

	it('castea json anidado con round-trip desde string y desde objeto', () => {
		const nestedJson = { seo: { title: 'Hola', tags: ['a', 'b'] }, list: [1, { ok: true }] };
		expect(castValue('json', JSON.stringify(nestedJson))).toEqual(nestedJson);
		expect(castValue('json', nestedJson)).toEqual(nestedJson);
	});

	it('emptyValue respeta el tipo de cada campo', () => {
		expect(emptyValue({ name: 'x', type: 'select', hasMany: true } as never)).toEqual([]);
		expect(emptyValue({ name: 'x', type: 'json' } as never)).toBeNull();
		expect(emptyValue({ name: 'x', type: 'email' } as never)).toBe('');
		expect(emptyValue({ name: 'x', type: 'radio' } as never)).toBe('');
	});

	it('buildPatch castea status, tags y metadata del documento', () => {
		const patch = buildPatch(fixturePosts, {
			status: 'published',
			tags: ['guide', 'tutorial'],
			metadata: '{"seo": true}',
		});
		expect(patch.status).toBe('published');
		expect(patch.tags).toEqual(['guide', 'tutorial']);
		expect(patch.metadata).toEqual({ seo: true });
	});
});

describe('oleada A: validación default por tipo', () => {
	it('valida email obligatorio y su formato', () => {
		const emailField = { name: 'mail', label: 'Mail', type: 'email', required: true } as never;
		expect(defaultValidateType(emailField, '')).toBe('El campo Mail es obligatorio');
		expect(defaultValidateType(emailField, 'not-an-email')).toBe('El campo Mail no es una dirección de email válida');
		expect(defaultValidateType(emailField, 'a@b.co')).toBe(true);
	});

	it('valida select obligatorio y sus options', () => {
		const selectField = {
			name: 'status',
			label: 'Status',
			type: 'select',
			required: true,
			options: [
				{ label: 'A', value: 'a' },
				{ label: 'B', value: 'b' },
			],
		} as never;
		expect(defaultValidateType(selectField, null)).toBe('El campo Status es obligatorio');
		expect(defaultValidateType(selectField, 'zzz')).toBe('El campo Status contiene un valor no permitido');
		expect(defaultValidateType(selectField, 'a')).toBe(true);
	});

	it('valida multi-select obligatorio y no obligatorio', () => {
		const multiSelect = {
			name: 'tags',
			label: 'Tags',
			type: 'select',
			hasMany: true,
			required: true,
			options: [{ label: 'G', value: 'g' }],
		} as never;
		expect(defaultValidateType(multiSelect, [])).toBe('El campo Tags es obligatorio');
		expect(defaultValidateType(multiSelect, ['nope'])).toBe('El campo Tags contiene un valor no permitido');
		expect(defaultValidateType(multiSelect, ['g'])).toBe(true);
		expect(
			defaultValidateType(
				{ ...(multiSelect as { options: { label: string; value: string }[] }), required: false } as never,
				[],
			),
		).toBe(true);
	});

	it('valida json desde string y desde objeto', () => {
		const jsonField = { name: 'meta', label: 'Meta', type: 'json' } as never;
		expect(defaultValidateType(jsonField, '{bad')).toBe('El campo Meta debe ser JSON válido');
		expect(defaultValidateType(jsonField, '{"a":1}')).toBe(true);
		expect(defaultValidateType(jsonField, { a: 1 })).toBe(true);
	});

	it('valida number con min y max', () => {
		const numField = { name: 'n', label: 'N', type: 'number', min: 1, max: 10, required: true } as never;
		expect(defaultValidateType(numField, 0)).toBe('El campo N debe ser mayor o igual que 1');
		expect(defaultValidateType(numField, 11)).toBe('El campo N debe ser menor o igual que 10');
		expect(defaultValidateType(numField, 5)).toBe(true);
	});

	it('valida date y acepta false en checkbox obligatorio', () => {
		const dateField = { name: 'd', label: 'D', type: 'date', required: true } as never;
		expect(defaultValidateType(dateField, 'no-es-fecha')).toBe('El campo D debe ser una fecha válida (ISO 8601 o timestamp)');
		expect(defaultValidateType(dateField, '2026-01-01T00:00:00.000Z')).toBe(true);

		const cbReq = { name: 'c', label: 'C', type: 'checkbox', required: true } as never;
		expect(defaultValidateType(cbReq, false)).toBe(true);
	});
});

describe('oleada A: validateFieldsData integrado', () => {
	it('acepta un create válido', () => {
		const errors = validateFieldsData(
			sanitized,
			// `zone`/`zone_2` viven en el `row` del fixture y son requeridos: un create
			// válido los incluye (el script legacy omitía esos dos campos).
			{ title: 'Hola', slug: 'hola', status: 'published', zone: 'Zona', zone_2: 'Zona 2' },
			{ data: {}, operation: 'create' },
		);
		expect(errors).toEqual([]);
	});

	it('reporta select no permitido y title obligatorio ausente', () => {
		const errors = validateFieldsData(sanitized, { status: 'bogus' }, { data: {}, operation: 'create' });
		expect(errors.some((error) => error.field === 'status' && error.message.includes('no permitido'))).toBe(true);
		expect(errors.some((error) => error.field === 'title' && error.message.toLowerCase().includes('obligatorio'))).toBe(true);
	});
});

describe('oleada A: reglas de config', () => {
	it('rechaza options vacías en radio/select', () => {
		const errors: string[] = [];
		validateFieldConfig(
			'posts.radioBad',
			{ name: 'radioBad', type: 'radio', options: [] } as never,
			errors,
			[],
			new Set(),
		);
		expect(errors.some((error) => error.includes("'options' no puede estar vacío"))).toBe(true);
	});
});
