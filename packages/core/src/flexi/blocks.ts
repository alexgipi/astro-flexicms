import type { BlockConfig, CollectionField, FlexiCmsConfig } from './types';
import { getRegisteredGlobalBlocks } from './blocks-registry';

/**
 * Resolución de bloques de un campo `blocks` o `richText` (blocks/spec R2/R5,
 * rich-text/spec R6):
 * - sin `blockReferences` → los `blocks` locales del field;
 * - con `blockReferences` → se resuelven desde `FlexiCmsConfig.blocks` (registro global,
 *   mismo contrato singleton que Payload: el bloque se define una vez y se referencia).
 * Si la resolución global falla (slug inexistente), se cae a los `blocks` locales
 * (importante en el Admin, donde la meta trae los bloques ya serializados).
 */
export function resolveBlocks(
	field: CollectionField,
	config?: FlexiCmsConfig,
): BlockConfig[] {
	if (field.type !== 'blocks' && field.type !== 'richText') return [];
	const f = field as CollectionField & {
		blocks?: BlockConfig[];
		blockReferences?: string[];
	};
	const local = Array.isArray(f.blocks) ? f.blocks : [];
	const refs = Array.isArray(f.blockReferences) ? f.blockReferences : [];
	if (refs.length === 0) return local;
	const bySlug = new Map(globalBlocks(config).map((b) => [b.slug, b] as const));
	const resolved = refs
		.map((slug) => bySlug.get(slug))
		.filter((b): b is BlockConfig => b !== undefined);
	return resolved.length === refs.length ? resolved : local;
}

/** Bloques del registro global (`FlexiCmsConfig.blocks`). */
export function globalBlocks(config?: FlexiCmsConfig): BlockConfig[] {
	return (config?.blocks ?? getRegisteredGlobalBlocks()) ?? [];
}