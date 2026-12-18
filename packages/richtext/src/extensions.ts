import type { AnyExtension } from '@tiptap/core';
import StarterKit, { type StarterKitOptions } from '@tiptap/starter-kit';

import { resolveFeatures, type FeatureId, type RichTextFeatures } from './config';
import { HEADINGS } from './extensions/Headings';

/**
 * Compone el schema del editor a partir de `editor.features` (R5.7).
 *
 * Solo recorta el schema del editor: los nombres persistidos siguen siendo el
 * vocabulario de R2.3 y la validación de servidor no cambia. `doc`, `paragraph`
 * y `text` son estructurales y siempre están; `flexiBlock` se añade aparte desde
 * el Admin según `blocks`/`blockReferences`. Devuelve las extensiones en el orden
 * en que deben registrarse (StarterKit configurado + títulos habilitados).
 */
export function buildFeatureExtensions(features?: RichTextFeatures): AnyExtension[] {
	const enabled = resolveFeatures(features);
	const has = (id: FeatureId) => enabled.has(id);
	const hasList = has('bulletList') || has('orderedList');

	const starterKit: Partial<StarterKitOptions> = {
		heading: false,
		bold: has('bold') ? {} : false,
		italic: has('italic') ? {} : false,
		strike: has('strike') ? {} : false,
		code: has('code') ? {} : false,
		link: has('link') ? { openOnClick: false } : false,
		underline: has('underline') ? {} : false,
		blockquote: has('blockquote') ? {} : false,
		bulletList: has('bulletList') ? {} : false,
		orderedList: has('orderedList') ? {} : false,
		listItem: hasList ? {} : false,
		listKeymap: hasList ? {} : false,
		codeBlock: has('codeBlock') ? {} : false,
		horizontalRule: has('horizontalRule') ? {} : false,
		hardBreak: has('hardBreak') ? {} : false,
	};

	const headings = HEADINGS.filter((_, index) => has(`h${index + 1}` as FeatureId));
	return [StarterKit.configure(starterKit), ...headings];
}
