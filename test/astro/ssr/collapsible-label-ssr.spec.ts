import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { compile } from 'svelte/compiler';

const collapsiblePath = '../packages/astro/src/components/admin/CollapsibleField.svelte';

describe('collapsible label dinámico en el Admin (SSR)', () => {
	it('compila en SSR y resuelve el label con el contenido del collapsible y basePath', () => {
		const source = readFileSync(collapsiblePath, 'utf8');
		expect(() => compile(source, { filename: 'CollapsibleField.svelte', generate: 'server' })).not.toThrow();
		expect(source).toContain('resolveFieldLabel');
		expect(source).toContain('collapsibleContentData(field.fields, sibling)');
		expect(source).toContain('labelFunction: field.labelFunction');
		expect(source).toContain('data: contentData,');
		expect(source).toContain('path: basePath,');
	});
});
