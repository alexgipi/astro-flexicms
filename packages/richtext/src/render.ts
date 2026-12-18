import { isRichTextDoc, type RichTextDoc } from './doc';

/**
 * Render del documento richText fuera del Admin (R5.6): convierte el JSON de
 * ProseMirror a HTML escapado, sin DOM ni Tiptap, para que sirva igual en una
 * ruta Astro/SSR, una vista previa o un componente cliente.
 *
 * El contenido del documento se escapa siempre (texto y atributos); solo el
 * callback `renderBlock` devuelve HTML de confianza del desarrollador para los
 * bloques embebidos (`flexiBlock`), que sin callback se omiten.
 */
export interface RichTextRenderOptions {
	/** HTML para un bloque embebido (`flexiBlock`). Sin callback los bloques se omiten. */
	renderBlock?: (attrs: Record<string, unknown>) => string;
}

interface DocNode {
	type?: unknown;
	text?: unknown;
	content?: unknown;
	marks?: unknown;
	attrs?: unknown;
}

function isNode(value: unknown): value is DocNode {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function escapeHtml(value: string): string {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

function safeHref(value: unknown): string | null {
	if (typeof value !== 'string') return null;
	const href = value.trim();
	if (href === '') return null;
	if (/^[\s]*javascript:/i.test(href) || /^[\s]*data:/i.test(href) || /^[\s]*vbscript:/i.test(href)) {
		return null;
	}
	// Esquemas permitidos; las URLs relativas (sin esquema) también valen.
	if (/^[a-z][a-z0-9+.-]*:/i.test(href) && !/^(https?|mailto|tel):/i.test(href)) {
		return null;
	}
	return href;
}

function renderMarks(html: string, marks: unknown): string {
	if (!Array.isArray(marks)) return html;
	let result = html;
	// Se aplican en orden inverso para que el primer mark del JSON quede fuera.
	for (let i = marks.length - 1; i >= 0; i -= 1) {
		const mark = marks[i];
		if (!isNode(mark)) continue;
		const attrs = isNode(mark.attrs) ? (mark.attrs as Record<string, unknown>) : {};
		switch (mark.type) {
			case 'bold':
				result = `<strong>${result}</strong>`;
				break;
			case 'italic':
				result = `<em>${result}</em>`;
				break;
			case 'strike':
				result = `<s>${result}</s>`;
				break;
			case 'code':
				result = `<code>${result}</code>`;
				break;
			case 'underline':
				result = `<u>${result}</u>`;
				break;
			case 'link': {
				const href = safeHref(attrs.href);
				if (href) {
					result = `<a href="${escapeHtml(href)}" rel="noopener noreferrer">${result}</a>`;
				}
				break;
			}
			default:
				break;
		}
	}
	return result;
}

function renderChildren(node: DocNode, options: RichTextRenderOptions): string {
	if (!Array.isArray(node.content)) return '';
	return node.content.map((child) => renderNode(child, options)).join('');
}

function renderNode(value: unknown, options: RichTextRenderOptions): string {
	if (!isNode(value) || typeof value.type !== 'string') return '';
	const node = value;
	switch (node.type) {
		case 'doc':
			return renderChildren(node, options);
		case 'text': {
			const text = typeof node.text === 'string' ? escapeHtml(node.text) : '';
			return renderMarks(text, node.marks);
		}
		case 'paragraph':
			return `<p>${renderChildren(node, options)}</p>`;
		case 'h1':
		case 'h2':
		case 'h3':
		case 'h4':
		case 'h5':
		case 'h6':
			return `<${node.type}>${renderChildren(node, options)}</${node.type}>`;
		case 'blockquote':
			return `<blockquote>${renderChildren(node, options)}</blockquote>`;
		case 'bulletList':
			return `<ul>${renderChildren(node, options)}</ul>`;
		case 'orderedList': {
			const attrs = isNode(node.attrs) ? (node.attrs as Record<string, unknown>) : {};
			const start = typeof attrs.start === 'number' && Number.isFinite(attrs.start) && attrs.start !== 1
				? ` start="${attrs.start}"`
				: '';
			return `<ol${start}>${renderChildren(node, options)}</ol>`;
		}
		case 'listItem':
			return `<li>${renderChildren(node, options)}</li>`;
		case 'codeBlock': {
			const attrs = isNode(node.attrs) ? (node.attrs as Record<string, unknown>) : {};
			const language = typeof attrs.language === 'string' && /^[\w-]+$/.test(attrs.language)
				? ` class="language-${attrs.language}"`
				: '';
			return `<pre><code${language}>${renderChildren(node, options)}</code></pre>`;
		}
		case 'horizontalRule':
			return '<hr>';
		case 'hardBreak':
			return '<br>';
		case 'flexiBlock': {
			if (!options.renderBlock) return '';
			const attrs = isNode(node.attrs) ? (node.attrs as Record<string, unknown>) : {};
			return options.renderBlock(attrs);
		}
		default:
			return '';
	}
}

/** Documento richText → HTML seguro (texto escapado) para render fuera del Admin. */
export function richTextToHtml(
	doc: RichTextDoc | null | undefined,
	options: RichTextRenderOptions = {},
): string {
	if (!isRichTextDoc(doc)) return '';
	return renderNode(doc, options);
}
