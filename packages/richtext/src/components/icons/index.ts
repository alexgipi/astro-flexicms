/**
 * Iconos built-in del editor (R5.9).
 *
 * Los iconos de `tiptap-icons` se portaron mecánicamente de
 * `ueberdosis/tiptap-ui-components` (MIT © 2025 Tiptap) — ver `LICENSE` y
 * `NOTICE.md` en esta carpeta. Los cuatro que el set original no trae
 * (`PlusIcon`, `ParagraphIcon`, `HorizontalRuleIcon`, `GripVerticalIcon`,
 * `BlockIcon`) siguen el mismo contrato visual (24×24, `currentColor`, decorativos).
 */
import BlockIcon from './block-icon.svelte';
import BlockquoteIcon from './blockquote-icon.svelte';
import BoldIcon from './bold-icon.svelte';
import ChevronDownIcon from './chevron-down-icon.svelte';
import CloseIcon from './close-icon.svelte';
import CodeBlockIcon from './code-block-icon.svelte';
import CodeIcon from './code-icon.svelte';
import GripVerticalIcon from './grip-vertical-icon.svelte';
import HeadingFiveIcon from './heading-five-icon.svelte';
import HeadingFourIcon from './heading-four-icon.svelte';
import HeadingIcon from './heading-icon.svelte';
import HeadingOneIcon from './heading-one-icon.svelte';
import HeadingSixIcon from './heading-six-icon.svelte';
import HeadingThreeIcon from './heading-three-icon.svelte';
import HeadingTwoIcon from './heading-two-icon.svelte';
import HorizontalRuleIcon from './horizontal-rule-icon.svelte';
import ItalicIcon from './italic-icon.svelte';
import LinkIcon from './link-icon.svelte';
import ListIcon from './list-icon.svelte';
import ListOrderedIcon from './list-ordered-icon.svelte';
import ParagraphIcon from './paragraph-icon.svelte';
import PlusIcon from './plus-icon.svelte';
import RedoIcon from './redo-icon.svelte';
import StrikeIcon from './strike-icon.svelte';
import UnderlineIcon from './underline-icon.svelte';
import UndoIcon from './undo-icon.svelte';

export {
	BlockIcon,
	BlockquoteIcon,
	BoldIcon,
	ChevronDownIcon,
	CloseIcon,
	CodeBlockIcon,
	CodeIcon,
	GripVerticalIcon,
	HeadingFiveIcon,
	HeadingFourIcon,
	HeadingIcon,
	HeadingOneIcon,
	HeadingSixIcon,
	HeadingThreeIcon,
	HeadingTwoIcon,
	HorizontalRuleIcon,
	ItalicIcon,
	LinkIcon,
	ListIcon,
	ListOrderedIcon,
	ParagraphIcon,
	PlusIcon,
	RedoIcon,
	StrikeIcon,
	UnderlineIcon,
	UndoIcon,
};

/**
 * Mapa ID de control built-in → icono por defecto. Es la fuente de verdad de
 * R5.9: toolbar, bubble menu, triggers de dropdown y botón `+` pintan por aquí.
 */
export const DEFAULT_ICONS: Record<string, unknown> = {
	paragraph: ParagraphIcon,
	headings: HeadingIcon,
	lists: ListIcon,
	bold: BoldIcon,
	italic: ItalicIcon,
	strike: StrikeIcon,
	code: CodeIcon,
	codeBlock: CodeBlockIcon,
	link: LinkIcon,
	underline: UnderlineIcon,
	h1: HeadingOneIcon,
	h2: HeadingTwoIcon,
	h3: HeadingThreeIcon,
	h4: HeadingFourIcon,
	h5: HeadingFiveIcon,
	h6: HeadingSixIcon,
	blockquote: BlockquoteIcon,
	bulletList: ListIcon,
	orderedList: ListOrderedIcon,
	horizontalRule: HorizontalRuleIcon,
	undo: UndoIcon,
	redo: RedoIcon,
	addBlock: PlusIcon,
	block: BlockIcon,
	blocks: BlockIcon,
	dragHandle: GripVerticalIcon,
	dropdown: ChevronDownIcon,
};

export function defaultIconFor(id: string): unknown | undefined {
	return DEFAULT_ICONS[id];
}
