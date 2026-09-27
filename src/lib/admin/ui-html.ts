/**
 * Sanitizador allowlist del HTML de un campo `ui` (ui/spec R2, defensa en
 * profundidad: el contenido viene de la config del desarrollador, pero se
 * renderiza con `{@html}` en el Admin).
 *
 * Política: se conservan solo etiquetas y atributos de una lista blanca, y los
 * `href` quedan restringidos a esquemas seguros. Ante cualquier duda se descarta
 * la etiqueta; el texto que la rodeaba se mantiene.
 */

/** Etiquetas permitidas en el contenido de un `ui` (presentación y texto). */
const ALLOWED_TAGS = new Set([
	'p',
	'br',
	'hr',
	'strong',
	'b',
	'em',
	'i',
	'u',
	's',
	'small',
	'sub',
	'sup',
	'code',
	'pre',
	'kbd',
	'blockquote',
	'ul',
	'ol',
	'li',
	'h3',
	'h4',
	'h5',
	'h6',
	'span',
	'div',
	'a',
]);

/** Atributos permitidos por etiqueta (ninguno global). */
const ALLOWED_ATTRS: Record<string, ReadonlySet<string>> = {
	a: new Set(['href', 'title', 'target', 'rel']),
};

const VOID_TAGS = new Set(['br', 'hr']);

/** Bloques cuyo contenido se descarta por completo (no son texto visible). */
const DROP_WITH_CONTENT =
	/<\s*(script|style|noscript|svg|math|iframe|object|embed|template)\b[\s\S]*?(?:<\s*\/\s*\1\s*>|$)/gi;

/** Una etiqueta completa: `<div class="x">`, `</div>`, `<br/>`. */
const TAG_RE = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g;

/** Atributo suelto dentro del cuerpo de una etiqueta. */
const ATTR_RE = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'`=<>]+)))?/g;

/** Esquemas de URL admitidos en `href`; sin esquema = ruta relativa. */
const SAFE_SCHEME = /^(?:https?:|mailto:|tel:)/i;

/** Caracteres de control: nunca válidos en una URL (permitenTrobar esquemas). */
const CONTROL_CHARS = /[\u0000-\u001f]/;

function hasScheme(value: string): boolean {
	return /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value);
}

function safeHref(value: string): string | null {
	const trimmed = value.trim();
	if (trimmed === '') return null;
	if (CONTROL_CHARS.test(trimmed)) return null;
	if (hasScheme(trimmed)) return SAFE_SCHEME.test(trimmed) ? trimmed : null;
	return trimmed;
}

function sanitizeAttrs(tag: string, raw: string): string {
	const allowed = ALLOWED_ATTRS[tag];
	if (!allowed) return '';
	const out: Record<string, string> = {};
	for (const match of raw.matchAll(ATTR_RE)) {
		const name = match[1].toLowerCase();
		if (!allowed.has(name)) continue;
		const value = match[2] ?? match[3] ?? match[4] ?? '';
		if (name === 'href') {
			const href = safeHref(value);
			if (href === null) continue;
			out.href = href;
			continue;
		}
		if (name === 'target' && value !== '_blank') continue;
		out[name] = value;
	}
	if (tag === 'a' && out.target === '_blank' && !('rel' in out)) {
		out.rel = 'noopener noreferrer';
	}
	// Sin `href` no queda un enlace navegable: se descarta el tag en el render.
	if (tag === 'a' && out.href === undefined) return '';
	return Object.entries(out)
		.map(([name, value]) => `${name}="${value.replace(/"/g, '&quot;')}"`)
		.join(' ');
}

/** Escapa los `<` sueltos que no forman parte de una etiqueta admitida. */
function escapeStrayBrackets(html: string): string {
	return html.replace(/<(?![\/a-zA-Z])/g, '&lt;');
}

/**
 * Devuelve el HTML permitido del contenido de un `ui`; `''` si no queda nada
 * renderizable. Es idempotente.
 *
 * Las aperturas se apilan para poder descartar también su etiqueta de cierre:
 * así un `<a href="javascript:…">texto</a>` no deja un `</a>` huérfano.
 */
export function sanitizeUiHtml(html: string): string {
	if (html === '') return '';
	const withoutBlocks = html.replace(DROP_WITH_CONTENT, '');
	const stack: string[] = [];
	const cleaned = withoutBlocks.replace(TAG_RE, (_full, slash: string, rawTag: string, rawAttrs: string) => {
		const tag = rawTag.toLowerCase();
		if (!ALLOWED_TAGS.has(tag)) return '';
		if (slash === '/') {
			const dropped = `${tag}!`;
			const idx = stack.lastIndexOf(tag);
			const dropIdx = stack.lastIndexOf(dropped);
			if (idx === -1 && dropIdx === -1) return '';
			while (stack.length > Math.max(idx, dropIdx)) stack.pop();
			return dropIdx > idx ? '' : `</${tag}>`;
		}
		if (VOID_TAGS.has(tag)) return `<${tag}>`;
		const attrs = sanitizeAttrs(tag, rawAttrs);
		// Un `<a>` sin `href` navegable no aporta nada: se descarta la pareja.
		if (tag === 'a' && !attrs.includes('href=')) {
			stack.push(`${tag}!`);
			return '';
		}
		stack.push(tag);
		return `<${tag}${attrs ? ` ${attrs}` : ''}>`;
	});
	return escapeStrayBrackets(cleaned);
}
