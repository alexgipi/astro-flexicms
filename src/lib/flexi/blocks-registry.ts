import type { BlockConfig } from './types';

let globalBlocks: BlockConfig[] = [];

/** Registra los bloques globales (`FlexiCmsConfig.blocks`) desde `defineConfig`. */
export function registerGlobalBlocks(blocks: BlockConfig[] | undefined): void {
	globalBlocks = Array.isArray(blocks) ? blocks : [];
}

/** Bloques del registro global (server-side; vacío en el bundle cliente). */
export function getRegisteredGlobalBlocks(): BlockConfig[] {
	return globalBlocks;
}