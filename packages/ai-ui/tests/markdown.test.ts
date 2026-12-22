import { describe, expect, it } from 'vitest';
import { renderMarkdown } from '../src/markdown';

describe('renderMarkdown', () => {
	it('renderiza Markdown básico (negrita, listas, código, tablas)', () => {
		const html = renderMarkdown(
			'**Hola** y `código`\n\n- uno\n- dos\n\n| A | B |\n| - | - |\n| 1 | 2 |',
		);
		expect(html).toContain('<strong>Hola</strong>');
		expect(html).toContain('<code>código</code>');
		expect(html).toContain('<ul>');
		expect(html).toContain('<li>uno</li>');
		expect(html).toContain('<table>');
		expect(html).toContain('<td>1</td>');
	});

	it('escapa HTML crudo y bloquea enlaces peligrosos', () => {
		const html = renderMarkdown(
			'<script>alert(1)</script> [malo](javascript:alert(1)) [bueno](https://example.com)',
		);
		expect(html).not.toContain('<script>');
		expect(html).toContain('&lt;script&gt;');
		expect(html).not.toContain('href="javascript:');
		expect(html).toContain('href="https://example.com"');
		expect(html).toContain('target="_blank"');
		expect(html).toContain('rel="noopener noreferrer"');
	});

	it('devuelve vacío para texto vacío y no lanza con entradas raras', () => {
		expect(renderMarkdown('')).toBe('');
		expect(() => renderMarkdown('```\nsin cerrar')).not.toThrow();
	});
});
