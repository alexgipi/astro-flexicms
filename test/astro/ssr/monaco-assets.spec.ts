/**
 * Monaco self-hosted: la ruta sirve el build `min/vs` (loader AMD + chunks
 * minificados) y el cliente carga `vs/editor/editor.main` en vez de importar
 * el árbol ESM completo de monaco-editor.
 */
import { readFileSync } from 'node:fs';
import { brotliDecompressSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { GET } from '../../../packages/astro/src/pages/api/flexicms-assets/monaco/vs/[...path]';
import { injectAdminRoutes } from '../../../packages/astro/src/injector/admin';

const read = (path: string): string => readFileSync(`../packages/astro/src/${path}`, 'utf8');

describe('monaco assets self-hosted', () => {
	it('sirve loader.js y editor.main.js desde min/vs', async () => {
		const loader = await GET({ params: { path: 'loader.js' } } as never);
		expect(loader.status).toBe(200);
		expect(loader.headers.get('content-type')).toContain('text/javascript');
		expect(await loader.text()).toContain('require');

		const main = await GET({ params: { path: 'editor/editor.main.js' } } as never);
		expect(main.status).toBe(200);
		expect(await main.text()).toContain('vs/editor/editor.main');
	});

	it('sirve los assets precomprimidos con Brotli 11 cuando el cliente acepta br', async () => {
		const request = new Request('http://localhost/api/flexicms-assets/monaco/vs/loader.js', {
			headers: { 'accept-encoding': 'gzip, deflate, br' },
		});
		const compressed = await GET({ params: { path: 'loader.js' }, request } as never);
		expect(compressed.status).toBe(200);
		expect(compressed.headers.get('content-encoding')).toBe('br');
		expect(compressed.headers.get('vary')).toContain('Accept-Encoding');
		const body = Buffer.from(await compressed.arrayBuffer());
		const raw = brotliDecompressSync(body).toString('utf8');
		expect(raw).toContain('require');

		// La respuesta ya va codificada: el middleware de compresión no la toca.
		expect(read('lib/monaco-assets-server.ts')).toContain('BROTLI_PARAM_QUALITY]: MONACO_BR_QUALITY');
	});

	it('rechaza path traversal y ficheros inexistentes', async () => {
		expect((await GET({ params: { path: '../package.json' } } as never)).status).toBe(404);
		expect((await GET({ params: { path: '' } } as never)).status).toBe(404);
		expect((await GET({ params: { path: 'no-existe.js' } } as never)).status).toBe(404);
	});

	it('inyecta la ruta y el middleware la excluye de sesión/CORS', () => {
		const routes: Array<{ pattern: string }> = [];
		injectAdminRoutes(((route: { pattern: string }) => routes.push(route)) as never);
		expect(routes.some((route) => route.pattern === '/api/flexicms-assets/monaco/vs/[...path]')).toBe(true);

		const middleware = read('middleware.ts');
		expect(middleware).toContain("'flexicms-assets'");
		expect(middleware).toContain("pathname.split('/')[2] === 'flexicms-assets'");
	});

	it('el cliente usa loader.js AMD y no importa monaco-editor ESM/workers', () => {
		const client = read('lib/monaco-client.ts');
		const constants = read('lib/monaco-constants.ts');
		expect(constants).toContain("'/api/flexicms-assets/monaco/vs'");
		expect(client).toContain('loader.js');
		expect(client).toContain('vs/editor/editor.main');
		// Solo se admite el import de tipos; nunca el módulo ESM ni workers de Vite.
		expect(client).toContain("import type * as MonacoModule from 'monaco-editor'");
		expect(client).not.toContain("import('monaco-editor')");
		expect(client).not.toContain('?worker');
		// TS/JS sin eager model sync (el worker no arranca de forma anticipada).
		expect(client).toContain('setEagerModelSync(false)');
		expect(client).not.toContain('setEagerModelSync(true)');
		expect(client).toContain("language !== 'javascript' && language !== 'typescript'");
	});

	it('CodeField usa plaintext por defecto si el campo no declara admin.language', () => {
		const codeField = read('components/admin/CodeField.svelte');
		expect(codeField).toContain("language = 'plaintext'");
		expect(codeField).toContain("language || 'plaintext'");
		expect(codeField).not.toContain("language || 'javascript'");
	});

	it('MonacoEditor hace lazy mount por visibilidad/foco en vez de cargar en onMount', () => {
		const editor = read('components/admin/MonacoEditor.svelte');
		expect(editor).toContain('new IntersectionObserver');
		expect(editor).toContain("rootMargin: '200px 0px'");
		expect(editor).toContain('onfocusin={start}');
		expect(editor).toContain('onpointerdown={start}');
		expect(editor).not.toContain('void loadMonaco(');
	});
});
