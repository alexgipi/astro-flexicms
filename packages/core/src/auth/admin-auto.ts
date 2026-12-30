import type { AdminAutoLoginConfig, FlexiCmsConfig } from '../flexi/types';

/** Devuelve la configuración activa de `admin.autoLogin` o `null` si está desactivada. */
export function getAdminAutoLoginConfig(config: FlexiCmsConfig): AdminAutoLoginConfig | null {
	const value = config.admin?.autoLogin;
	if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
	return value;
}

/** `true` cuando `admin.autoLogin` solo debe rellenar el formulario de login. */
export function isAdminAutoLoginPrefillOnly(config: FlexiCmsConfig): boolean {
	return getAdminAutoLoginConfig(config)?.prefillOnly === true;
}

/** Condición pura para emitir el aviso de seguridad de `autoLogin` en producción (spec authentication I6). */
export function shouldWarnAdminAutoLoginInProduction(
	config: FlexiCmsConfig,
	nodeEnv: string | undefined = process.env.NODE_ENV,
): boolean {
	return nodeEnv === 'production' && getAdminAutoLoginConfig(config) !== null;
}

let productionWarningEmitted = false;

/** Emite una sola vez el aviso de que `admin.autoLogin` está activo en producción. */
export function warnAdminAutoLoginInProduction(
	config: FlexiCmsConfig,
	nodeEnv: string | undefined = process.env.NODE_ENV,
): void {
	if (productionWarningEmitted || !shouldWarnAdminAutoLoginInProduction(config, nodeEnv)) return;
	productionWarningEmitted = true;
	console.warn(
		'[flexicms] admin.autoLogin está habilitado en producción. Desactívalo fuera de desarrollo (por ejemplo, con process.env.NODE_ENV) para evitar inicios de sesión automáticos.',
	);
}
