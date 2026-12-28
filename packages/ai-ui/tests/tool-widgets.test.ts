import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PREDEFINED_TOOL_WIDGETS } from '../../ai/src/tool-widget-instructions';

function readDefaultWidgetKeys(): string[] {
	const source = readFileSync(new URL('../src/tool-widgets.ts', import.meta.url), 'utf8');
	const keys = [...source.matchAll(/^\t((?:content|admin)_[a-zA-Z_]+):/gm)].map((match) => match[1]);
	return keys.sort();
}

describe('widgets por defecto', () => {
	it('paridad exacta de claves entre el manifiesto servidor y DEFAULT_TOOL_WIDGETS', () => {
		expect(readDefaultWidgetKeys()).toEqual(Object.keys(PREDEFINED_TOOL_WIDGETS).sort());
	});

	it('cada tool content_* tiene componente registrado', () => {
		const keys = readDefaultWidgetKeys();
		for (const name of [
			'content_describe',
			'content_find',
			'content_findTrash',
			'content_findByID',
			'content_findGlobal',
			'content_count',
			'content_findDistinct',
			'content_create',
			'content_update',
			'content_updateGlobal',
			'content_delete',
			'content_restore',
			'content_createMany',
			'content_updateMany',
			'content_deleteMany',
			'content_restoreMany',
			'content_emptyTrash',
		]) {
			expect(keys).toContain(name);
		}
		expect(keys).not.toContain('admin_read_form_fields');
	});
});
