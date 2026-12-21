import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
	clearBlockCollapsed,
	consumeInsertedBlockState,
	isBlockCollapsed,
	setBlockCollapsed,
	withInsertedBlockState,
} from '../../../packages/astro/src/components/admin/RichText/editor/components/block-collapsed';

describe('estado de plegado de flexiBlock (init vs insert)', () => {
	it('usa el default de init cuando no hay estado explícito y respeta el false explícito', () => {
		const node = {};
		expect(isBlockCollapsed(node)).toBe(false);
		expect(isBlockCollapsed(node, true)).toBe(true);

		setBlockCollapsed(node, false);
		expect(isBlockCollapsed(node, true)).toBe(false);

		setBlockCollapsed(node, true);
		expect(isBlockCollapsed(node, false)).toBe(true);

		clearBlockCollapsed(node);
		expect(isBlockCollapsed(node, true)).toBe(true);
	});

	it('marca el estado de inserción una sola vez y lo limpia también si la inserción lanza', () => {
		let consumed: boolean | null | undefined;
		withInsertedBlockState(false, () => {
			consumed = consumeInsertedBlockState();
		});
		expect(consumed).toBe(false);
		expect(consumeInsertedBlockState()).toBeNull();

		withInsertedBlockState(true, () => {
			consumed = consumeInsertedBlockState();
		});
		expect(consumed).toBe(true);

		expect(() =>
			withInsertedBlockState(true, () => {
				throw new Error('fallo de inserción');
			}),
		).toThrow('fallo de inserción');
		expect(consumeInsertedBlockState()).toBeNull();
	});
});

describe('editores: init/insert y override de bloque', () => {
	it('ArrayEditor aplica insertCollapsed a todas las altas', async () => {
		const source = await readFile(
			resolve('../packages/astro/src/components/admin/ArrayEditor.svelte'),
			'utf8',
		);
		expect(source).toMatch(/const insertCollapsed = \$derived\(field\.insertCollapsed === true\)/);
		expect(source).toMatch(/function addRow\([\s\S]*?collapsed\[String\(row\._key\)\] = insertCollapsed/);
		expect(source).toMatch(/function addRowBelow\([\s\S]*?collapsed\[String\(row\._key\)\] = insertCollapsed/);
		expect(source).toMatch(/function duplicateRow\([\s\S]*?collapsed\[String\(copy\._key\)\] = insertCollapsed/);
		expect(source).toMatch(/function pasteArrayRow\([\s\S]*?collapsed\[String\(pasted\._key\)\] = insertCollapsed/);
	});

	it('BlockEditor resuelve el override initCollapsed por bloque y usa insertCollapsed en altas', async () => {
		const source = await readFile(
			resolve('../packages/astro/src/components/admin/BlockEditor.svelte'),
			'utf8',
		);
		expect(source).toMatch(/block\?\.initCollapsed \?\? \(field\.initCollapsed === true\)/);
		expect(source).toMatch(/const insertCollapsed = \$derived\(field\.insertCollapsed === true\)/);
		expect(source).toMatch(/function addBlock\([\s\S]*?collapsed\[String\(row\._key\)\] = insertCollapsed/);
		expect(source).toMatch(/function duplicateBlock\([\s\S]*?collapsed\[String\(copy\._key\)\] = insertCollapsed/);
		expect(source).toMatch(/function pasteBlockRow\([\s\S]*?collapsed\[String\(pasted\._key\)\] = insertCollapsed/);
	});
});
