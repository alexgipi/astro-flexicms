import { describe, expect, it } from 'vitest';

import { richTextToHtml } from './render';
import type { RichTextDoc } from './doc';

describe('richTextToHtml (R5.6)', () => {
	it('devuelve cadena vacía para null o documentos sin contenido', () => {
		expect(richTextToHtml(null)).toBe('');
		expect(richTextToHtml(undefined)).toBe('');
		expect(richTextToHtml({ type: 'doc', content: [] })).toBe('');
		expect(richTextToHtml({ type: 'paragraph' } as unknown as RichTextDoc)).toBe('');
	});

	it('renderiza párrafos, títulos y texto escapando HTML', () => {
		const doc: RichTextDoc = {
			type: 'doc',
			content: [
				{ type: 'h1', content: [{ type: 'text', text: 'Título & <script>' }] },
				{ type: 'paragraph', content: [{ type: 'text', text: '<b>hola</b>' }] },
			],
		};
		const html = richTextToHtml(doc);
		expect(html).toBe('<h1>Título &amp; &lt;script&gt;</h1><p>&lt;b&gt;hola&lt;/b&gt;</p>');
	});

	it('renderiza marks con sus etiquetas y link seguro', () => {
		const doc: RichTextDoc = {
			type: 'doc',
			content: [
				{
					type: 'paragraph',
					content: [
						{ type: 'text', text: 'a', marks: [{ type: 'bold' }] },
						{ type: 'text', text: 'b', marks: [{ type: 'italic' }, { type: 'underline' }] },
						{ type: 'text', text: 'c', marks: [{ type: 'strike' }] },
						{ type: 'text', text: 'd', marks: [{ type: 'code' }] },
						{
							type: 'text',
							text: 'e',
							marks: [{ type: 'link', attrs: { href: 'https://example.com/?a="1"' } }],
						},
					],
				},
			],
		};
		const html = richTextToHtml(doc);
		expect(html).toContain('<strong>a</strong>');
		expect(html).toContain('<em><u>b</u></em>');
		expect(html).toContain('<s>c</s>');
		expect(html).toContain('<code>d</code>');
		expect(html).toContain('<a href="https://example.com/?a=&quot;1&quot;" rel="noopener noreferrer">e</a>');
	});

	it('descarta hrefs peligrosos (javascript:, data:, vbscript:)', () => {
		const doc: RichTextDoc = {
			type: 'doc',
			content: [
				{
					type: 'paragraph',
					content: [
						{ type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] },
					],
				},
			],
		};
		expect(richTextToHtml(doc)).toBe('<p>x</p>');
	});

	it('renderiza listas, cita, codeBlock, hr y hardBreak', () => {
		const doc: RichTextDoc = {
			type: 'doc',
			content: [
				{
					type: 'bulletList',
					content: [
						{
							type: 'listItem',
							content: [{ type: 'paragraph', content: [{ type: 'text', text: 'uno' }] }],
						},
					],
				},
				{
					type: 'orderedList',
					attrs: { start: 3 },
					content: [
						{
							type: 'listItem',
							content: [{ type: 'paragraph', content: [{ type: 'text', text: 'tres' }] }],
						},
					],
				},
				{ type: 'blockquote', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'cita' }] }] },
				{
					type: 'codeBlock',
					attrs: { language: 'ts' },
					content: [{ type: 'text', text: 'const x = 1 < 2;' }],
				},
				{ type: 'horizontalRule' },
				{ type: 'paragraph', content: [{ type: 'text', text: 'a' }, { type: 'hardBreak' }, { type: 'text', text: 'b' }] },
			],
		};
		expect(richTextToHtml(doc)).toBe(
			'<ul><li><p>uno</p></li></ul>' +
				'<ol start="3"><li><p>tres</p></li></ol>' +
				'<blockquote><p>cita</p></blockquote>' +
				'<pre><code class="language-ts">const x = 1 &lt; 2;</code></pre>' +
				'<hr>' +
				'<p>a<br>b</p>',
		);
	});

	it('omite flexiBlock sin callback y usa renderBlock cuando se provee', () => {
		const doc: RichTextDoc = {
			type: 'doc',
			content: [
				{ type: 'flexiBlock', attrs: { blockType: 'cta', label: 'Hola' } },
				{ type: 'paragraph', content: [{ type: 'text', text: 'fin' }] },
			],
		};
		expect(richTextToHtml(doc)).toBe('<p>fin</p>');
		expect(
			richTextToHtml(doc, {
				renderBlock: (attrs) => `<section data-block="${String(attrs.blockType)}">${String(attrs.label)}</section>`,
			}),
		).toBe('<section data-block="cta">Hola</section><p>fin</p>');
	});
});
