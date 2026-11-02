import { beforeAll, describe, expect, it } from 'vitest';

import { collectErrors, formatDraftValue, serializeDraftValue } from '@flexicms/core/admin/field-form';
import { toNestedFieldMeta } from '@flexicms/core/admin/form-meta';
import { buildPatch, castValue, emptyValue } from '@flexicms/core/casting';
import { sanitizeFields } from '@flexicms/core/flexi/client-field';
import { validateConfig } from '@flexicms/core/flexi/config-helpers';
import { centerBounds, geometryBounds, geometryContains, greatCircleDeg, toGeoPoint } from '@flexicms/core/geo';
import { validateGeoOperand } from '@flexicms/core/geo-where';
import { flattenContainerFields } from '@flexicms/core/layout';
import { defaultValidateType, validateFieldsData } from '@flexicms/core/validation';

import { fieldsAppConfig, fixturePosts } from './fixtures/app-config';

// Migrado de scripts/tests/oleada-point-check.ts.
const sanitized = sanitizeFields(fixturePosts.fields);
const location = flattenContainerFields(fixturePosts.fields).find((field) => field.name === 'location') as never;
const sanitizedLocation = flattenContainerFields(sanitizeFields(fixturePosts.fields)).find(
	(field) => field.name === 'location',
) as never;

const fmt = {
	stringify: (value: unknown) => (value === null || value === undefined ? '' : String(value)),
	resolveDefault: (value: unknown) => (value === null || value === undefined ? '' : String(value)),
};

const POINT = { type: 'point' } as { type: string };
const TEXT = { type: 'text' } as { type: string };
const polygon: Array<[number, number]> = [
	[9, 19],
	[9, 21],
	[11, 21],
	[11, 19],
	[9, 19],
];

let meta: Awaited<ReturnType<typeof toNestedFieldMeta>>;

beforeAll(async () => {
	const field = sanitizedLocation as unknown as { type: string; label: string; admin?: { description?: string } };
	expect(field.type).toBe('point');
	expect(field.label).toBe('Ubicación');
	expect(field.admin?.description).toBe('Coordenadas [longitud, latitud]');
	meta = await toNestedFieldMeta(sanitizedLocation);
});

describe('oleada point: config y meta', () => {
	it('valida la config del fixture con el punto', () => {
		expect(validateConfig(fieldsAppConfig)).toEqual([]);
	});

	it('serializa la meta del field point', () => {
		expect(meta.type).toBe('point');
		expect(meta.label).toBe('Ubicación');
	});
});

describe('oleada point: casting', () => {
	it('normaliza las formas de entrada a [lng, lat]', () => {
		expect(castValue('point', [2.35, 48.85])).toEqual([2.35, 48.85]);
		expect(castValue('point', { lon: 2.35, lat: 48.85 })).toEqual([2.35, 48.85]);
		expect(castValue('point', { lng: 2.35, lat: 48.85 })).toEqual([2.35, 48.85]);
		expect(castValue('point', ['2.35', '48.85'])).toEqual([2.35, 48.85]);
	});

	it('trata vacíos e inválidos como null', () => {
		expect(castValue('point', null)).toBeNull();
		expect(castValue('point', '')).toBeNull();
		expect(castValue('point', ['', ''])).toBeNull();
		expect(castValue('point', 'no-es-punto')).toBeNull();
		expect(castValue('point', [1])).toBeNull();
		expect(emptyValue({ type: 'point', name: 'p' } as never)).toBeNull();
	});

	it('normaliza el objeto a [lng, lat] en el patch del server', () => {
		expect(buildPatch(fixturePosts, { location: { lon: 2.35, lat: 48.85 } }).location).toEqual([2.35, 48.85]);
		expect(buildPatch(fixturePosts, { location: [11.5, 50] }).location).toEqual([11.5, 50]);
		expect(buildPatch(fixturePosts, { location: 'malo' }).location).toBeNull();
	});
});

describe('oleada point: validación', () => {
	it('aplica required, formato y rangos de latitud y longitud', () => {
		const requiredLocation = { ...(location as object), required: true } as never;
		expect(defaultValidateType(requiredLocation, null)).toBe('El campo Ubicación es obligatorio');
		expect(defaultValidateType(requiredLocation, [2.35, 48.85])).toBe(true);

		expect(defaultValidateType(location, [2.35, 90])).toBe(true);
		expect(defaultValidateType(location, [180, 48.85])).toBe(true);
		expect(defaultValidateType(location, [2.35, 91])).toBe('El campo Ubicación tiene una latitud fuera de rango (-90..90)');
		expect(defaultValidateType(location, [181, 48.85])).toBe(
			'El campo Ubicación tiene una longitud fuera de rango (-180..180)',
		);
		expect(defaultValidateType(location, [2.35])).toBe('El campo Ubicación debe ser [longitud, latitud]');
		expect(defaultValidateType(location, ['abc', 'def'])).toBe('El campo Ubicación debe contener números válidos');
	});

	it('propaga el error de rango por colección (location)', () => {
		const errors = validateFieldsData(
			sanitized,
			{ title: 'T', slug: 't', location: [2.35, 200] },
			{ data: {}, operation: 'create' },
		);
		expect(errors.some((error) => error.field === 'location')).toBe(true);
	});
});

describe('oleada point: draft del cliente', () => {
	it('hace round-trip del punto y de null', () => {
		expect(formatDraftValue(meta, [2.35, 48.85], 'edit', fmt, false)).toEqual([2.35, 48.85]);
		expect(formatDraftValue(meta, null, 'edit', fmt, false)).toBeNull();
		expect(serializeDraftValue(meta, [2.35, 48.85])).toEqual([2.35, 48.85]);
		expect(serializeDraftValue(meta, null)).toBeNull();
	});

	it('normaliza el defaultValue {lon, lat} en create', () => {
		const withDefault = { ...meta, defaultValue: { lon: 3.7, lat: 40.41 } };
		expect(formatDraftValue(withDefault, undefined, 'create', fmt, true)).toEqual([3.7, 40.41]);
	});

	it('falla en cliente sólo cuando el punto requerido está vacío', () => {
		const requiredMeta = { ...meta, required: true };
		const emptyErrors = collectErrors(
			[requiredMeta],
			{ location: null },
			{ mode: 'edit', root: { location: null }, event: 'submit' },
		);
		expect(emptyErrors['location']).toBeTruthy();

		const fullErrors = collectErrors(
			[requiredMeta],
			{ location: [2.35, 48.85] },
			{ mode: 'edit', root: { location: [2.35, 48.85] }, event: 'submit' },
		);
		expect(fullErrors['location']).toBeUndefined();
	});
});

describe('oleada point: operadores geo', () => {
	it('acepta operandos válidos de near, within e intersects', () => {
		expect(validateGeoOperand(POINT, 'near', { point: [2.35, 48.85], maxDistance: 5 })).toBeUndefined();
		expect(validateGeoOperand(POINT, 'near', { point: { lon: 2.35, lat: 48.85 } })).toBeUndefined();
		expect(validateGeoOperand(POINT, 'near', { point: { type: 'Point', coordinates: [2.35, 48.85] } })).toBeUndefined();
		expect(validateGeoOperand(POINT, 'within', { type: 'Polygon', coordinates: [polygon] })).toBeUndefined();
		expect(validateGeoOperand(POINT, 'intersects', { type: 'LineString', coordinates: [[9, 19], [11, 21]] })).toBeUndefined();
	});

	it('rechaza coordenadas fuera de rango, maxDistance negativo y anillos abiertos', () => {
		expect(validateGeoOperand(POINT, 'near', { point: [200, 0] })).toBe(
			'near: coordenadas fuera de rango (lat ∈ [-90,90], lng ∈ [-180,180]) — recibido [200, 0]',
		);
		expect(validateGeoOperand(POINT, 'near', { point: [0, 91] })).toBe(
			'near: coordenadas fuera de rango (lat ∈ [-90,90], lng ∈ [-180,180]) — recibido [0, 91]',
		);
		expect(validateGeoOperand(POINT, 'near', { point: [2.35, 48.85], maxDistance: -1 })).toBe(
			'near: maxDistance debe ser un número >= 0',
		);
		expect(
			validateGeoOperand(POINT, 'within', { type: 'Polygon', coordinates: [[[0, 0], [0, 1], [1, 1], [1, 0]]] }),
		).toBe('Polygon: cada anillo debe estar cerrado (primer y último punto iguales)');
	});

	it('sólo admite operadores geo sobre campos point', () => {
		expect(validateGeoOperand(TEXT, 'near', { point: [2.35, 48.85] })).toBe("El operador 'near' solo aplica a campos point");
		expect(validateGeoOperand(undefined as never, 'intersects', { type: 'Point', coordinates: [0, 0] })).toBe(
			"El operador 'intersects' solo aplica a campos point",
		);
	});
});

describe('oleada point: matemática geo', () => {
	it('calcula distancia esférica y normaliza puntos', () => {
		const madrid: [number, number] = [-3.70379, 40.41678];
		const paris: [number, number] = [2.35222, 48.85661];
		expect(Math.abs(greatCircleDeg(madrid, paris) - 9.468) < 0.01).toBe(true);
		expect(toGeoPoint({ lng: -3.7, lat: 40.4 })).toEqual([-3.7, 40.4]);
	});

	it('calcula bounds alrededor de un centro y sin radio', () => {
		const madrid: [number, number] = [-3.70379, 40.41678];
		expect(centerBounds(madrid, undefined)).toEqual({ minLng: -180, maxLng: 180, minLat: -90, maxLat: 90 });

		const bbox = centerBounds(madrid, 1);
		expect(bbox.minLng).toBe(-4.70379);
		expect(bbox.maxLng).toBe(-2.70379);
	});

	it('resuelve containment de Polygon, LineString y Point', () => {
		const kid: [number, number] = [10.5, 20];
		expect(geometryContains({ type: 'Polygon', coordinates: [polygon] } as never, kid)).toBe(true);
		expect(geometryContains({ type: 'Polygon', coordinates: [polygon] } as never, [-70, 60])).toBe(false);
		expect(geometryContains({ type: 'LineString', coordinates: [[9, 19], [11, 21]] } as never, [10, 20])).toBe(true);
		expect(geometryContains({ type: 'LineString', coordinates: [[9, 19], [11, 21]] } as never, [10, 22])).toBe(false);
		expect(geometryContains({ type: 'Point', coordinates: [10, 20] } as never, [10, 20])).toBe(true);
		expect(geometryBounds({ type: 'Polygon', coordinates: [polygon] } as never).minLat).toBe(19);
	});
});
