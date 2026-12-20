import { it } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compile } from 'svelte/compiler';

it('listado jerárquico: SSR calcula niveles y CollectionView pinta los guiones', async () => {
	const source = readFileSync('../packages/astro/src/components/admin/CollectionView.svelte', 'utf8');
	compile(source, { filename: 'CollectionView.svelte', generate: 'server' });
	assert.ok(source.includes("import { formatTreeCell } from '@flexicms/core/admin/collection-tree'"));
	assert.ok(source.includes("if (treeActive) params.set('tree', 'true')"), 'las recargas piden los niveles al servidor');
	assert.ok(source.includes('return formatTreeCell(value, level)'), 'la celda antepen el prefijo según el nivel');
	assert.ok(source.includes('if (treeActive) levels = { ...(data.treeLevels ?? {}) }'), 'los niveles se aplican antes de pintar las filas');

	const page = readFileSync('../packages/astro/src/pages/admin/c/[collection].astro', 'utf8');
	assert.ok(page.includes('loadTreeLevels(getFlexicms(), coll'));
	assert.ok(page.includes('isTreeSortActive(coll, sortRaw)'), 'el modo árbol exige el sort jerárquico y sin sort explícito');
	assert.ok(page.includes('treeField={treeField}') && page.includes('treeLevels={treeLevels}'));

	const rest = readFileSync('../packages/astro/src/pages/api/[col].ts', 'utf8');
	assert.ok(rest.includes("url.searchParams.get('tree') === 'true'"), 'GET /api/[col]?tree=true expone los niveles');
	assert.ok(rest.includes('isTreeSortActive(collection, parsed.options.sort !== undefined)'));
});

it('dropdown de relationship: las opciones jerárquicas muestran los niveles', async () => {
	const endpoint = readFileSync('../packages/astro/src/pages/api/admin/relationship-field/options.ts', 'utf8');
	assert.ok(endpoint.includes('isTreeSortActive(targetCollection, (sort?.length ?? 0) > 0)'), 'el endpoint respeta el sort jerárquico del destino');
	assert.ok(endpoint.includes('treeLevels = await loadTreeLevels(flexicms, targetCollection!'), 'los niveles vienen del servidor');
	assert.ok(endpoint.includes('...(treeLevels ? { treeLevels } : {})'), 'la respuesta incluye los niveles cuando aplica');
	assert.ok(endpoint.includes('loadTreePaths(flexicms, collection'), 'las rutas jerárquicas de los tags vienen del servidor');
	assert.ok(endpoint.includes('__flexicmsTreePath'), 'documentos y seleccionados llevan su ruta raíz → actual');

	const field = readFileSync('../packages/astro/src/components/admin/RelationshipField.svelte', 'utf8');
	compile(field, { filename: 'RelationshipField.svelte', generate: 'server' });
	assert.ok(field.includes("import { TREE_LEVEL_MARKER, type TreePathSegment } from '@flexicms/core/admin/collection-tree'"));
	assert.ok(field.includes('return level > 0 ? TREE_LEVEL_MARKER.repeat(level) :'), 'solo las opciones del picker llevan guiones');
	assert.ok(field.includes('{#if optionIndent(doc)}') && field.includes('class="rf-option-indent" aria-hidden="true">{optionIndent(doc)}</span>'), 'los guiones van antes del checkbox solo cuando hay nivel, separados del título');
	assert.ok(field.includes('class="rf-option-title">{optionTitle(doc)}</span>'));
	assert.ok(field.includes('treeLevels = payload.treeLevels ?? {}'));
	assert.ok(field.includes('function selectedPath(ref: RelationshipRef)') && field.includes('class="rf-tag-ancestors"'), 'los tags muestran la ruta con ancestros atenuados y nodo actual destacado');

	const page = readFileSync('../packages/astro/src/pages/admin/c/[collection]/[id].astro', 'utf8');
	assert.ok(page.includes('attachRelationshipTreePaths(flexicms, flexicmsConfig, rawColl, doc'), 'el doc SSR llega con las rutas del árbol antes de hidratar');
});
