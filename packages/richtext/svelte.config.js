/**
 * Configuración de Svelte del package. `vite-plugin-svelte` 7 y `svelte-check`
 * la buscan aunque no haya nada que configurar: TypeScript en `<script lang="ts">`
 * lo resuelve el propio compilador de Svelte 5, así que no hace falta preprocesador.
 */
export default {
	compilerOptions: {},
};
