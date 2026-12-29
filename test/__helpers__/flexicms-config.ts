import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';

export let flexicmsConfig: FlexiCmsConfig | undefined;

export function setFlexicmsConfig(config: FlexiCmsConfig | undefined): void {
	flexicmsConfig = config;
}

export { flexicmsConfig as default };

declare module '@flexicms/config' {
	export const flexicmsConfig: FlexiCmsConfig | undefined;
	export function setFlexicmsConfig(config: FlexiCmsConfig | undefined): void;
}
