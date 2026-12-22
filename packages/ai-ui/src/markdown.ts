import MarkdownIt from 'markdown-it';

const SAFE_LINK_PREFIX = /^(?:(?:https?|mailto|tel):|\/|#|\.{1,2}\/)/i;
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;

const md = new MarkdownIt({
	html: false,
	linkify: true,
	breaks: true,
});

md.validateLink = (url: string) => {
	const trimmed = url.trim();
	if (!trimmed) return false;
	if (!HAS_SCHEME.test(trimmed)) return true;
	return SAFE_LINK_PREFIX.test(trimmed);
};

const defaultLinkOpen =
	md.renderer.rules.link_open ??
	((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));

md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
	const token = tokens[idx];
	token.attrSet('target', '_blank');
	token.attrSet('rel', 'noopener noreferrer');
	return defaultLinkOpen(tokens, idx, options, env, self);
};

function escapeHtml(value: string): string {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

/**
 * Renderiza Markdown de los mensajes del asistente a HTML seguro (SSR-safe):
 * `html: false` escapa HTML crudo y `validateLink` bloquea esquemas peligrosos.
 */
export function renderMarkdown(source: string): string {
	if (typeof source !== 'string' || source.length === 0) return '';
	try {
		return md.render(source);
	} catch {
		return `<p>${escapeHtml(source)}</p>`;
	}
}
