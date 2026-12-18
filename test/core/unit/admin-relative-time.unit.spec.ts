import { describe, expect, it } from 'vitest';
import { formatRelativeTime } from '@flexicms/core/admin/relative-time';

const NOW = new Date('2026-12-18T12:00:00.000Z');

describe('formatRelativeTime', () => {
	it('formatea días atrás en el idioma activo', () => {
		const fiveDaysAgo = new Date('2026-12-13T12:00:00.000Z');
		expect(formatRelativeTime(fiveDaysAgo, 'en', NOW)).toBe('5 days ago');
		expect(formatRelativeTime(fiveDaysAgo, 'es', NOW)).toBe('hace 5 días');
	});

	it('usa minutos, horas y "now" según la distancia', () => {
		expect(formatRelativeTime(new Date('2026-12-18T11:55:00.000Z'), 'en', NOW)).toBe('5 minutes ago');
		expect(formatRelativeTime(new Date('2026-12-18T09:00:00.000Z'), 'en', NOW)).toBe('3 hours ago');
		expect(formatRelativeTime(NOW, 'en', NOW)).toBe('now');
	});

	it('devuelve cadena vacía para valores ausentes o inválidos', () => {
		expect(formatRelativeTime(null, 'en', NOW)).toBe('');
		expect(formatRelativeTime(undefined, 'en', NOW)).toBe('');
		expect(formatRelativeTime('not-a-date', 'en', NOW)).toBe('');
	});
});
