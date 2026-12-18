// Módulo virtual resuelto por Vite al alias '@flexicms/config' -> flexicms.config.* del usuario.
declare module '@flexicms/config' {
	import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
	const config: FlexiCmsConfig;
	export default config;
}

// Módulo virtual resuelto por Vite al alias '@flexicms/import-map' -> importMap.js del usuario.
declare module '@flexicms/import-map' {
	const importMap: Record<string, any>;
	export { importMap };
}

// Workers de Vite (Monaco Editor); solo se cargan en el cliente dentro de onMount.
declare module '*?worker' {
	const WorkerFactory: new () => Worker;
	export default WorkerFactory;
}
