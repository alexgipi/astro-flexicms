import type { ChatToolWidgets } from './types';
import ContentFindWidget from './components/tool-widgets/ContentFindWidget.svelte';
import ContentFindByIDWidget from './components/tool-widgets/ContentFindByIDWidget.svelte';
import ContentFindGlobalWidget from './components/tool-widgets/ContentFindGlobalWidget.svelte';
import ContentDescribeWidget from './components/tool-widgets/ContentDescribeWidget.svelte';
import ContentCountWidget from './components/tool-widgets/ContentCountWidget.svelte';
import ContentFindDistinctWidget from './components/tool-widgets/ContentFindDistinctWidget.svelte';
import ContentMutationWidget from './components/tool-widgets/ContentMutationWidget.svelte';
import ContentBatchWidget from './components/tool-widgets/ContentBatchWidget.svelte';
import RichTextProposalWidget from './components/tool-widgets/RichTextProposalWidget.svelte';

/**
 * Widgets por defecto de las tools built-in `content_*` (spec R9.1). Se activan
 * sin configuración extra; las claves deben coincidir con
 * `PREDEFINED_TOOL_WIDGETS` de `@flexicms/ai` (test de paridad).
 */
export const DEFAULT_TOOL_WIDGETS: Readonly<ChatToolWidgets> = Object.freeze({
	content_describe: ContentDescribeWidget,
	content_find: ContentFindWidget,
	content_findTrash: ContentFindWidget,
	content_findByID: ContentFindByIDWidget,
	content_findGlobal: ContentFindGlobalWidget,
	content_count: ContentCountWidget,
	content_findDistinct: ContentFindDistinctWidget,
	content_create: ContentMutationWidget,
	content_update: ContentMutationWidget,
	content_updateGlobal: ContentMutationWidget,
	content_delete: ContentMutationWidget,
	content_restore: ContentMutationWidget,
	content_createMany: ContentBatchWidget,
	content_updateMany: ContentBatchWidget,
	content_deleteMany: ContentBatchWidget,
	content_restoreMany: ContentBatchWidget,
	content_emptyTrash: ContentBatchWidget,
	admin_richtext_propose: RichTextProposalWidget,
});
