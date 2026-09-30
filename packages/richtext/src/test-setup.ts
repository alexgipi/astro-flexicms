import { cleanup } from '@testing-library/svelte';
import { afterEach } from 'vitest';

/**
 * ProseMirror, al restaurar la selección tras una transacción, llama a
 * `getClientRects` en el rango del DOM, que jsdom no implementa. El error sale
 * como *unhandled* porque ocurre dentro del `dispatchTransaction` de Tiptap, y
 * aborta la transacción a medio hacer: el documento llega a aplicarse pero el
 * editor se queda con un estado inconsistente.
 */
if (typeof Range !== 'undefined' && typeof Range.prototype.getClientRects !== 'function') {
	Range.prototype.getClientRects = () =>
		Object.assign([], { item: () => null }) as unknown as DOMRectList;

	Range.prototype.getBoundingClientRect = () => new DOMRect();
}

/**
 * `@testing-library/svelte` solo limpia el DOM entre tests si vitest expone los
 * globals (`globals: true` en su config, que aquí no está). Sin esto cada `render`
 * deja su toolbar en el `document` y las consultas encuentran botones de tests
 * anteriores.
 */
afterEach(cleanup);
