import { describe, expect, it } from 'vitest';
import {
	buildRichTextOutline,
	filterRichTextDocByRefs,
	filterRichTextOutline,
	limitRichTextOutline,
	markdownToRichTextDoc,
	richTextBlocksToDoc,
	richTextBlocksToNodes,
	richTextDocFingerprint,
	richTextDocToMarkdown,
	RichTextConversionError,
	validateRichTextForField,
} from './ai';
import type { RichTextDoc } from './doc';

const SAMPLE: RichTextDoc = {
	type: 'doc',
	content: [
		{ type: 'h1', content: [{ type: 'text', text: 'La sucesión de Fibonacci' }] },
		{
			type: 'paragraph',
			content: [
				{ type: 'text', text: 'La sucesión ' },
				{ type: 'text', text: 'Fibonacci', marks: [{ type: 'bold' }] },
				{ type: 'text', text: ' empieza por 0 y 1.' },
			],
		},
		{
			type: 'bulletList',
			content: [
				{
					type: 'listItem',
					content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Definición' }] }],
				},
				{
					type: 'listItem',
					content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Propiedades' }] }],
				},
			],
		},
		{
			type: 'flexiBlock',
			attrs: { id: 'blk-1', blockType: 'richContent', content: 'Hola' },
		},
	],
};

describe('richText AI helpers', () => {
	it('builds a ref-addressable outline with text, marks and block attrs', () => {
		const outline = buildRichTextOutline(SAMPLE);
		expect(outline.map((node) => node.ref)).toEqual(['0', '1', '2', '3']);
		expect(outline[0]).toMatchObject({ ref: '0', type: 'h1', text: 'La sucesión de Fibonacci' });
		expect(outline[1]?.marks).toEqual([
			{ from: 12, to: 21, type: 'bold' },
		]);
		expect(outline[2]?.children?.map((node) => node.ref)).toEqual(['2.0', '2.1']);
		expect(outline[3]).toMatchObject({
			ref: '3',
			type: 'flexiBlock',
			attrs: { id: 'blk-1', blockType: 'richContent' },
		});
	});

	it('filters outline by ref keeping path and descendants', () => {
		const outline = buildRichTextOutline(SAMPLE);
		const filtered = filterRichTextOutline(outline, ['2.0', '3']);
		expect(filtered.map((node) => node.ref)).toEqual(['2', '3']);
		expect(filtered[0]?.children?.map((node) => node.ref)).toEqual(['2.0']);
	});

	it('serializes the document to supported markdown', () => {
		const markdown = richTextDocToMarkdown(SAMPLE);
		expect(markdown).toContain('# La sucesión de Fibonacci');
		expect(markdown).toContain('**Fibonacci**');
		expect(markdown).toContain('- Definición\n- Propiedades');
		expect(markdown).toContain('<!-- flexiBlock:richContent id=blk-1 -->');
	});

	it('converts supported markdown back to a valid document', () => {
		const markdown = [
			'## Título',
			'',
			'Texto con **negrita**, *cursiva*, `código` y [un enlace](https://example.com).',
			'',
			'> Una cita',
			'',
			'1. Primero',
			'2. Segundo',
			'   - Anidado',
			'',
			'```',
			'const x = 1;',
			'```',
			'',
			'---',
		].join('\n');
		const doc = markdownToRichTextDoc(markdown);
		expect(doc).not.toBeNull();
		const types = (doc?.content ?? []).map((node: any) => node.type);
		expect(types).toEqual([
			'h2',
			'paragraph',
			'blockquote',
			'orderedList',
			'codeBlock',
			'horizontalRule',
		]);
		const paragraph = (doc?.content as any[])[1];
		const marked = paragraph.content.filter((node: any) => Array.isArray(node.marks));
		expect(marked.map((node: any) => [node.text, node.marks.map((m: any) => m.type)])).toEqual([
			['negrita', ['bold']],
			['cursiva', ['italic']],
			['código', ['code']],
			['un enlace', ['link']],
		]);
		const ordered = (doc?.content as any[])[3];
		expect(ordered.content).toHaveLength(2);
		expect(ordered.content[1].content[1]).toMatchObject({ type: 'bulletList' });
	});

	it('round-trips the supported markdown subset without losing structure', () => {
		const markdown = [
			'# Título',
			'',
			'Párrafo con **negrita** y un [enlace](https://example.com).',
			'',
			'- Uno',
			'- Dos',
			'',
			'> Cita',
		].join('\n');
		const doc = markdownToRichTextDoc(markdown);
		expect(richTextDocToMarkdown(doc)).toBe(markdown);
	});

	it('returns null for empty markdown and rejects unknown constructs via validation', () => {
		expect(markdownToRichTextDoc('   \n')).toBeNull();
		expect(() =>
			markdownToRichTextDoc('***', { skipValidation: false }),
		).not.toThrow();
		expect(() =>
			// @ts-expect-error: entrada no soportada a propósito
			markdownToRichTextDoc({ not: 'a string' }),
		).toThrow(RichTextConversionError);
	});

	it('produces a stable fingerprint that changes with the document', () => {
		const a = richTextDocFingerprint(SAMPLE);
		const b = richTextDocFingerprint(JSON.parse(JSON.stringify(SAMPLE)));
		expect(a).toBe(b);
		expect(a).toMatch(/^rt-[0-9a-f]{8}$/);
		const changed = richTextDocFingerprint({
			...SAMPLE,
			content: [...(SAMPLE.content ?? []), { type: 'paragraph', content: [{ type: 'text', text: 'x' }] }],
		});
		expect(changed).not.toBe(a);
		// Attrs vacíos que serializa el editor (null/'') no alteran la revisión.
		const compact: RichTextDoc = {
			type: 'doc',
			content: [
				{ type: 'paragraph', content: [{ type: 'text', text: 'Hola' }] },
				{ type: 'flexiBlock', attrs: { id: 'b1', blockType: 'richContent', content: 'Dato' } },
			],
		};
		const expanded: RichTextDoc = {
			type: 'doc',
			content: [
				{ type: 'paragraph', content: [{ type: 'text', text: 'Hola' }] },
				{
					type: 'flexiBlock',
					attrs: {
						id: 'b1',
						blockType: 'richContent',
						content: 'Dato',
						blockName: '',
						otherField: null,
					},
				},
			],
		};
		expect(richTextDocFingerprint(compact)).toBe(richTextDocFingerprint(expanded));
	});

	it('filters the document by refs keeping containers and descendants', () => {
		const filtered = filterRichTextDocByRefs(SAMPLE, ['2.0', '3']);
		const types = (filtered.content ?? []).map((node: any) => node.type);
		expect(types).toEqual(['bulletList', 'flexiBlock']);
		const list = (filtered.content as any[])[0];
		expect(list.content).toHaveLength(1);
		expect(list.content[0].content[0].content[0].text).toBe('Definición');
		const topLevel = filterRichTextDocByRefs(SAMPLE, ['0']);
		expect((topLevel.content as any[])[0].type).toBe('h1');
	});

	it('converts structured blocks to flexiBlock nodes and validates them against the field config', () => {
		const options = {
			blocks: [
				{
					slug: 'richContent',
					fields: [
						{ name: 'content', required: true },
						{ name: 'tone', required: false },
					],
				},
			],
		};
		const doc = richTextBlocksToDoc(
			[{ blockType: 'richContent', id: 'blk-9', content: 'Hola', tone: 'calm' }],
			options,
		);
		expect(doc.content).toEqual([
			{
				type: 'flexiBlock',
				attrs: { blockType: 'richContent', id: 'blk-9', content: 'Hola', tone: 'calm' },
			},
		]);
		expect(validateRichTextForField(doc, options)).toBe(true);
		// Bloque no permitido, campo desconocido y requerido ausente fallan seguros.
		expect(() => richTextBlocksToDoc([{ blockType: 'other' }], options)).toThrow(
			/no está permitido/,
		);
		expect(() =>
			richTextBlocksToDoc([{ blockType: 'richContent', content: 'x', extra: 1 }], options),
		).toThrow(/campo desconocido/);
		expect(() => richTextBlocksToDoc([{ blockType: 'richContent' }], options)).toThrow(
			/requiere el campo 'content'/,
		);
		expect(() => markdownToRichTextDoc('<!-- flexiBlock:richContent -->', options)).toThrow(
			/requiere el campo 'content'/,
		);
		const nodes = richTextBlocksToNodes([{ blockType: 'richContent', content: 'x' }], options);
		expect(nodes).toHaveLength(1);
	});

	it('round-trips flexiBlock comments only with a matching blocks config and rejects raw HTML', () => {
		expect(
			markdownToRichTextDoc('<!-- flexiBlock:callout id=b1 -->', {
				blocks: [{ slug: 'callout' }],
			}),
		).toEqual({
			type: 'doc',
			content: [
				{ type: 'flexiBlock', attrs: { blockType: 'callout', id: 'b1' } },
			],
		});
		expect(() =>
			markdownToRichTextDoc('<!-- flexiBlock:callout id=b1 -->', { blocks: [] }),
		).toThrow(/no está permitido/);
		expect(() => markdownToRichTextDoc('<div>hola</div>')).toThrow(/HTML crudo/);
		expect(() =>
			// @ts-expect-error: blocks debe ser un array
			richTextBlocksToDoc('nope', { blocks: [] }),
		).toThrow(RichTextConversionError);
	});

	it('limits outline nodes and marks truncation', () => {
		const many: RichTextDoc = {
			type: 'doc',
			content: Array.from({ length: 10 }, (_, index) => ({
				type: 'paragraph',
				content: [{ type: 'text', text: `Párrafo ${index}` }],
			})),
		};
		const limited = limitRichTextOutline(buildRichTextOutline(many), 10000, 3);
		expect(limited.truncated).toBe(true);
		expect(limited.outline).toHaveLength(3);
	});
});
