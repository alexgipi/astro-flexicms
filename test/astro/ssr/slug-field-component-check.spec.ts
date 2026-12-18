import { it } from 'vitest';
/**
 * Checks estáticos del campo `slug`: el componente se compila con
 * `svelte/compiler` (sin navegador) y se verifica el nuevo contrato visual:
 * botones de solo texto dentro de la caja del input y etiqueta "Generate".
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { compile } from 'svelte/compiler';

it('SlugField: botones de texto dentro de la caja del input', async () => {
	const path = resolve('../packages/astro/src/components/admin/SlugField.svelte');
	const source = await readFile(path, 'utf8');
	const { js, warnings } = compile(source, { filename: path, name: 'SlugField', generate: 'client' });

	assert.deepEqual(warnings, [], 'SlugField debe compilar sin warnings');
	assert.ok(js.code.length > 0, 'SlugField debe generar código');

	// Los controles son solo texto: no hay iconos SVG.
	assert.ok(!source.includes('<svg'));

	// La etiqueta del botón viene de i18n con la clave renombrada.
	assert.ok(source.includes("t('fields.generate')"));
	assert.ok(!source.includes("t('fields.regenerate')"));

	// La caja (borde, hover, foco) está en el wrapper; el input va sin borde.
	assert.ok(source.includes('class:slug-readonly={locked} class:slug-disabled={disabled}'));
	assert.match(source, /\.slug-input-wrapper\s*\{[^}]*border: 1px solid var\(--theme-elevation-150\)/s);
	assert.match(source, /\.slug-input\s*\{[^}]*border: 0;/s);

	// Bloqueado: se atenúa el valor, nunca el botón de Unlock.
	assert.doesNotMatch(source, /\.slug-input-wrapper\.slug-readonly\s*\{[^}]*opacity:/s);
	assert.match(source, /\.slug-input-wrapper\.slug-readonly \.slug-input,[^}]*color:/s);
});
