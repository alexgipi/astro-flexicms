import { getFlexicmsConfig } from '@flexicms/core/collections';
import { getFlexicms } from '@flexicms/core/local-api';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';

/** Applies the current config inside Astro's SSR module runtime. */
export function applyFlexicmsConfig(nextConfig: FlexiCmsConfig): void {
	getFlexicms({ config: nextConfig });
}

export function getRuntimeFlexicmsConfig(): FlexiCmsConfig {
	return getFlexicmsConfig();
}
