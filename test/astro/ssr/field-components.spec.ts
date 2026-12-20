import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { describe, it } from 'vitest';
import { compile } from 'svelte/compiler';
import { discoverComponents } from '@flexicms/core/import-map/discover';
import { generateImportMapContent } from '@flexicms/core/import-map/generate';

const rendererPath = '../packages/astro/src/components/admin/FieldRenderer.svelte';
const wrapperPath = '../packages/astro/src/components/admin/FieldWrapper.svelte';
const listPath = '../packages/astro/src/components/admin/CollectionView.svelte';

function ssrCompilable(source: string, filename: string): void {
	// Si la plantilla no compila en modo servidor, el Admin SSR se rompe.
	compile(source, { filename, generate: 'server' });
}

describe('field-components: tipos y serialización (R8.1, R9.1, R10.1, R11.1)', () => {
	it('los cuatro slots están en config, cliente y meta del form', () => {
		for (const file of [
			'../packages/core/src/flexi/types.ts',
			'../packages/core/src/flexi/client-field.ts',
			'../packages/core/src/admin/form-meta.ts',
		]) {
			const source = readFileSync(file, 'utf8');
			for (const slot of ['Cell', 'Label', 'Error', 'Description']) {
				assert.ok(source.includes(`${slot}?: string`), `${file} tipa components.${slot}`);
			}
		}
	});
});

describe('field-components: descubrimiento e import map (R2, R3, R8.2)', () => {
	const config: any = {
		name: 'test',
		db: {} as any,
		collections: [
			{
				slug: 'products',
				fields: [
					{
						name: 'price',
						type: 'number',
						admin: {
							components: {
								Cell: '/src/custom-fields/PriceCell.svelte',
								Label: '/src/custom-fields/PriceLabel.svelte',
								Error: '/src/custom-fields/PriceError.svelte',
								Description: '/src/custom-fields/PriceDescription.svelte',
							},
						},
					},
				],
			},
		],
	};

	it('descubre los cuatro slots y los escribe en el import map generado', () => {
		const keys = discoverComponents(config).map((d) => d.normalizedKey);
		for (const slot of ['Cell', 'Label', 'Error', 'Description']) {
			assert.ok(keys.includes(`/src/custom-fields/Price${slot}.svelte`), `descubre ${slot}`);
		}
		const generated = generateImportMapContent(config as any);
		for (const slot of ['Cell', 'Label', 'Error', 'Description']) {
			assert.ok(
				generated.includes(`'/src/custom-fields/Price${slot}.svelte'`),
				`el import map contiene ${slot}`,
			);
		}
	});
});

describe('field-components: Cell en el List View (R8.3–R8.6)', () => {
	it('CollectionView compila en SSR, resuelve Cell desde el import map y conserva la celda estándar', () => {
		const source = readFileSync(listPath, 'utf8');
		ssrCompilable(source, 'CollectionView.svelte');

		assert.ok(source.includes(`import { importMap } from '@flexicms/import-map';`), 'importa el import map');
		assert.ok(source.includes('components?: { Cell?: string }'), 'la meta de columna acepta components.Cell');
		assert.ok(source.includes('cellField(name)?.components?.Cell'), 'resuelve la ref del campo columna');
		assert.ok(
			source.includes('{#snippet customCellContent(') && source.includes('{@render customCellContent('),
			'renderiza la celda custom por snippet (sin duplicar markup)',
		);
		for (const prop of [
			'cellData={item[name]}',
			'rowData={item}',
			'field={cellField(name)}',
			'collectionSlug={slug}',
			'link={editLink}',
			'columnIndex={idx}',
		]) {
			assert.ok(source.includes(prop), `pasa la prop de tabla ${prop}`);
		}
		assert.ok(source.includes('{:else if idx === 0}') && source.includes('renderCell(col.name, item)'), 'sin Cell conserva la celda estándar y el link de la primera columna');
		assert.ok(!source.includes('client:load'), 'SSR-first: la celda custom no introduce hidratación ni fetch inicial');
	});

	it('las páginas del listado propagan admin.components a la meta de columnas', () => {
		for (const page of [
			'../packages/astro/src/pages/admin/c/[collection].astro',
			'../packages/astro/src/pages/admin/c/[collection]/trash/index.astro',
		]) {
			const source = readFileSync(page, 'utf8');
			assert.ok(source.includes('components: f.admin?.components'), `${page} propaga components.Cell`);
		}
	});
});

describe('field-components: Label/Error/Description en FieldWrapper (R9–R11)', () => {
	it('FieldWrapper compila en SSR y resuelve los tres slots desde el import map', () => {
		const source = readFileSync(wrapperPath, 'utf8');
		ssrCompilable(source, 'FieldWrapper.svelte');

		for (const slot of ['Label', 'Error', 'Description']) {
			assert.ok(
				source.includes(`const Custom${slot} = $derived(components?.${slot} ?`),
				`resuelve components.${slot} desde importMap`,
			);
		}
		assert.ok(
			source.includes('<svelte:component this={CustomLabel} label={visibleLabel} {required} {htmlFor} />'),
			'Label recibe el texto resuelto con idioma/fallback, required y htmlFor',
		);
		assert.ok(
			source.includes('<svelte:component this={CustomError} {error} {path} {field} />'),
			'Error recibe error, path y field',
		);
		assert.ok(
			source.includes('<svelte:component this={CustomDescription} {field} {path} {value} {data} {sibling} {mode} />'),
			'Description recibe props de solo lectura (sin oninput)',
		);
		assert.ok(!source.includes('oninput={'), 'los tres slots son presentacionales');
	});

	it('conserva el render estándar como fallback y aplica Opción A', () => {
		const source = readFileSync(wrapperPath, 'utf8');
		assert.ok(source.includes('{#snippet labelContent()}'), 'un solo snippet de label para inline y no inline');
		assert.equal(source.match(/\{@render labelContent\(\)\}/g)?.length, 2, 'label se renderiza en ambas ramas sin duplicar el custom');
		assert.ok(source.includes('{:else if visibleDescription}'), 'Description tiene precedencia y cae al texto estándar');
		assert.ok(source.includes('<span class="field-description">{visibleDescription}</span>'), 'fallback de description');
		assert.ok(source.includes('<span class="fw-error">{error}</span>'), 'fallback de error');
		assert.ok(source.includes('<label class="field-label" for={htmlFor}>'), 'fallback de label');

		const renderer = readFileSync(rendererPath, 'utf8');
		const customBranch = renderer.indexOf('{#if CustomComponent}');
		const wrapperBranch = renderer.indexOf('<FieldWrapper');
		assert.ok(customBranch >= 0 && wrapperBranch > customBranch, 'Opción A: Field custom se renderiza fuera de FieldWrapper');
		assert.ok(
			renderer.includes('components={field.components}') &&
				renderer.includes('{path}') &&
				renderer.includes('{value}') &&
				renderer.includes('{data}') &&
				renderer.includes('{sibling}') &&
				renderer.includes('{mode}'),
			'FieldRenderer pasa el contexto del campo a FieldWrapper',
		);
	});
});

describe('field-components: verificación de los slots ya implementados (ODD T8)', () => {
	it('Field sustituye al input y beforeInput/afterInput renderizan en orden', () => {
		const source = readFileSync(rendererPath, 'utf8');
		ssrCompilable(source, 'FieldRenderer.svelte');

		const before = source.indexOf('field?.components?.beforeInput');
		const custom = source.indexOf('{#if CustomComponent}');
		const wrapper = source.indexOf('<FieldWrapper');
		const wrapperEnd = source.indexOf('</FieldWrapper>');
		const after = source.indexOf('field?.components?.afterInput');
		assert.ok(
			before >= 0 && custom > before && wrapper > custom && wrapperEnd > wrapper && after > wrapperEnd,
			'orden: beforeInput → Field custom / FieldWrapper estándar → afterInput',
		);
		assert.ok(
			source.includes('this={(importMap as Record<string, any>)[ref]}'),
			'los tres slots se resuelven por clave del import map',
		);
		assert.ok(source.includes('oninput={handleCustomInput}'), 'la escritura pasa por la validación del renderer');
	});
});

describe('field-components: ejemplo consumidor en templates/basic (DoD)', () => {
	it('products.ts usa los cuatro slots e importMap.js los incluye', () => {
		const products = readFileSync('../templates/basic/src/collections/products.ts', 'utf8');
		for (const slot of ['Cell', 'Label', 'Error', 'Description']) {
			assert.ok(products.includes(`${slot}: "/src/custom-fields/Price${slot}.svelte"`), `products.ts configura ${slot}`);
		}
		const map = readFileSync('../templates/basic/importMap.js', 'utf8');
		for (const slot of ['Cell', 'Label', 'Error', 'Description']) {
			assert.ok(map.includes(`'/src/custom-fields/Price${slot}.svelte'`), `importMap.js incluye ${slot}`);
		}
		for (const slot of ['Cell', 'Label', 'Error', 'Description']) {
			const component = `../templates/basic/src/custom-fields/Price${slot}.svelte`;
			assert.ok(existsSync(component), `existe el componente de ejemplo ${slot}`);
		}
	});
});
