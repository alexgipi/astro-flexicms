import { describe, expect, it } from 'vitest';
import {
	compareVersions,
	extractExactVersion,
	isPrerelease,
	maxVersion,
	nodeSatisfies,
	parseNodeRange,
	parseVersion,
} from '../src/versions';

/** Q1 (parte) — utilidades semánticas: comparación (D3), canal (D2), Node (S1). */

describe('compareVersions / isPrerelease', () => {
	it('ordena por major/minor/patch', () => {
		expect(compareVersions('0.9.9', '1.0.0')).toBe(-1);
		expect(compareVersions('0.1.9', '0.2.0')).toBe(-1);
		expect(compareVersions('0.1.0-beta.5', '0.1.0')).toBe(-1);
		expect(compareVersions('1.0.0', '1.0.0')).toBe(0);
	});

	it('compara identificadores de prerelease numéricamente (beta.3 < beta.10)', () => {
		expect(compareVersions('0.1.0-beta.3', '0.1.0-beta.10')).toBe(-1);
		expect(compareVersions('0.1.0-beta.10', '0.1.0-beta.3')).toBe(1);
		expect(compareVersions('0.1.0-beta.3', '0.1.0-beta.3')).toBe(0);
	});

	it('aplica las reglas de semver (numérico < alfanumérico, más identificadores >)', () => {
		expect(compareVersions('0.1.0-1', '0.1.0-alpha')).toBe(-1);
		expect(compareVersions('0.1.0-alpha', '0.1.0-alpha.1')).toBe(-1);
	});

	it('detecta prereleases', () => {
		expect(isPrerelease('0.1.0-beta.5')).toBe(true);
		expect(isPrerelease('1.0.0')).toBe(false);
		expect(isPrerelease('no-semver')).toBe(false);
	});

	it('parseVersion rechaza versiones no semánticas', () => {
		expect(parseVersion('1.2.3')).not.toBeNull();
		expect(parseVersion('workspace:*')).toBeNull();
		expect(parseVersion('^1.2.3')).toBeNull();
	});
});

describe('maxVersion (D3)', () => {
	it('devuelve la mayor versión', () => {
		expect(maxVersion(['0.1.0-beta.3', '0.1.0-beta.10', '0.1.0-beta.5'])).toBe('0.1.0-beta.10');
		expect(maxVersion(['1.0.0'])).toBe('1.0.0');
	});

	it('falla sin versiones', () => {
		expect(() => maxVersion([])).toThrow();
	});
});

describe('extractExactVersion (D3)', () => {
	it('extrae versiones exactas de specs informativos', () => {
		expect(extractExactVersion('0.1.0-beta.3')).toBe('0.1.0-beta.3');
		expect(extractExactVersion('^0.1.0-beta.3')).toBe('0.1.0-beta.3');
		expect(extractExactVersion('~1.2.3')).toBe('1.2.3');
		expect(extractExactVersion('>=2.0.0')).toBe('2.0.0');
	});

	it('devuelve null para specs no informativos', () => {
		expect(extractExactVersion('workspace:*')).toBeNull();
		expect(extractExactVersion('workspace:^0.1.0')).toBeNull();
		expect(extractExactVersion('file:../packages/core')).toBeNull();
		expect(extractExactVersion('latest')).toBeNull();
		expect(extractExactVersion('github:alexgipi/astro-flexicms')).toBeNull();
	});
});

describe('nodeSatisfies (S1)', () => {
	it('evalúa rangos >= correctamente', () => {
		expect(nodeSatisfies('22.23.4', '>=22.23.4')).toBe(true);
		expect(nodeSatisfies('22.23.5', '>=22.23.4')).toBe(true);
		expect(nodeSatisfies('24.1.0', '>=22.23.4')).toBe(true);
		expect(nodeSatisfies('22.12.0', '>=22.23.4')).toBe(false);
		expect(nodeSatisfies('20.0.0', '>=22.23.4')).toBe(false);
	});

	it('tolera prefijo v y sufijos de build de Node', () => {
		expect(nodeSatisfies('v22.23.4', '>=22.23.4')).toBe(true);
		expect(nodeSatisfies('24.0.0-nightly.20260101', '>=22.23.4')).toBe(true);
	});

	it('soporta el operador >', () => {
		expect(nodeSatisfies('22.23.4', '>22.23.4')).toBe(false);
		expect(nodeSatisfies('22.23.5', '>22.23.4')).toBe(true);
	});

	it('falla con rangos no soportados', () => {
		expect(parseNodeRange('^22.0.0')).toBeNull();
		expect(() => nodeSatisfies('22.23.4', '^22.0.0')).toThrow(/Rango de Node no soportado/);
	});
});
