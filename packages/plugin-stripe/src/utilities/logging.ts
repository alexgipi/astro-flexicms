import type { StripePluginConfig } from '../types';

type LogConfig = Pick<StripePluginConfig, 'logs'> | undefined;

export function logInfo(config: LogConfig, message: string): void {
	if (config?.logs) console.info(message);
}

export function logError(config: LogConfig, message: string): void {
	if (config?.logs) console.error(message);
}
