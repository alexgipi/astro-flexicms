import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { aiPlugin, type AiPluginOptions } from './plugin';

/** Valida la forma de las opciones con la config efectiva (útil para tests/DX). */
export function validateAiPluginOptions(
	options: AiPluginOptions,
	config: FlexiCmsConfig,
): void {
	aiPlugin(options)(config);
}
