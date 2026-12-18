import { describe, expect, it } from 'vitest';
import { rowMenuEntries } from '../../../packages/astro/src/components/admin/row-menu';

const baseState = {
	type: 'blocks' as const,
	isSortable: true,
	isFirst: true,
	isLast: true,
	atMaxRows: false,
	atMinRows: false,
	hasClipboard: false,
	clipboardAllowed: false,
	hasAddableBlocks: true,
};

describe('rowMenuEntries — blocks', () => {
	it('muestra las acciones de Payload en orden con Add Below y Duplicate disponibles', () => {
		expect(rowMenuEntries(baseState).map((entry) => entry.id)).toEqual([
			'addBelow',
			'duplicate',
			'copyRow',
			'pasteRow',
			'remove',
		]);
	});

	it('no incluye Move Up / Move Down aunque haya varias filas', () => {
		const entries = rowMenuEntries({ ...baseState, isFirst: false, isLast: false });
		expect(entries.map((entry) => entry.id)).toEqual([
			'addBelow',
			'duplicate',
			'copyRow',
			'pasteRow',
			'remove',
		]);
	});

	it('oculta Add Below y Duplicate al alcanzar maxRows', () => {
		const entries = rowMenuEntries({ ...baseState, atMaxRows: true });
		expect(entries.map((entry) => entry.id)).toEqual(['copyRow', 'pasteRow', 'remove']);
	});

	it('oculta Add Below y Duplicate si no hay bloques añadibles', () => {
		const entries = rowMenuEntries({ ...baseState, hasAddableBlocks: false });
		expect(entries.map((entry) => entry.id)).toEqual(['copyRow', 'pasteRow', 'remove']);
	});

	it('deshabilita Paste Row sin portapapeles o con un bloque no permitido', () => {
		const withoutClipboard = rowMenuEntries(baseState);
		expect(withoutClipboard.find((entry) => entry.id === 'pasteRow')?.disabled).toBe(true);

		const withDisallowedBlock = rowMenuEntries({
			...baseState,
			hasClipboard: true,
			clipboardAllowed: false,
		});
		expect(withDisallowedBlock.find((entry) => entry.id === 'pasteRow')?.disabled).toBe(true);

		const withAllowedBlock = rowMenuEntries({
			...baseState,
			hasClipboard: true,
			clipboardAllowed: true,
		});
		expect(withAllowedBlock.find((entry) => entry.id === 'pasteRow')?.disabled).toBe(false);
	});

	it('deshabilita Remove cuando se alcanza minRows', () => {
		const entries = rowMenuEntries({ ...baseState, atMinRows: true });
		expect(entries.find((entry) => entry.id === 'remove')?.disabled).toBe(true);
	});
});

describe('rowMenuEntries — array', () => {
	const arrayState = { ...baseState, type: 'array' as const };

	it('muestra Move Down en la primera fila de un array', () => {
		expect(rowMenuEntries({ ...arrayState, isFirst: true, isLast: false }).map((entry) => entry.id)).toEqual([
			'moveDown',
			'addBelow',
			'duplicate',
			'copyRow',
			'pasteRow',
			'remove',
		]);
	});

	it('muestra Move Up y Move Down en una fila intermedia', () => {
		expect(rowMenuEntries({ ...arrayState, isFirst: false, isLast: false }).map((entry) => entry.id)).toEqual([
			'moveUp',
			'moveDown',
			'addBelow',
			'duplicate',
			'copyRow',
			'pasteRow',
			'remove',
		]);
	});

	it('muestra Move Up en la última fila de un array', () => {
		expect(rowMenuEntries({ ...arrayState, isFirst: false, isLast: true }).map((entry) => entry.id)).toEqual([
			'moveUp',
			'addBelow',
			'duplicate',
			'copyRow',
			'pasteRow',
			'remove',
		]);
	});

	it('no muestra mover en una única fila ni cuando no es sortable', () => {
		expect(rowMenuEntries({ ...arrayState, isFirst: true, isLast: true }).map((entry) => entry.id)).toEqual([
			'addBelow',
			'duplicate',
			'copyRow',
			'pasteRow',
			'remove',
		]);
		expect(
			rowMenuEntries({ ...arrayState, isFirst: false, isLast: false, isSortable: false }).map(
				(entry) => entry.id,
			),
		).toEqual(['addBelow', 'duplicate', 'copyRow', 'pasteRow', 'remove']);
	});

	it('oculta Add Below y Duplicate al alcanzar maxRows pero mantiene mover', () => {
		const entries = rowMenuEntries({ ...arrayState, isFirst: true, isLast: false, atMaxRows: true });
		expect(entries.map((entry) => entry.id)).toEqual(['moveDown', 'copyRow', 'pasteRow', 'remove']);
	});

	it('deshabilita Paste Row si el portapapeles no es de tipo array', () => {
		const entries = rowMenuEntries({ ...arrayState, hasClipboard: true, clipboardAllowed: false });
		expect(entries.find((entry) => entry.id === 'pasteRow')?.disabled).toBe(true);

		const allowed = rowMenuEntries({ ...arrayState, hasClipboard: true, clipboardAllowed: true });
		expect(allowed.find((entry) => entry.id === 'pasteRow')?.disabled).toBe(false);
	});
});
