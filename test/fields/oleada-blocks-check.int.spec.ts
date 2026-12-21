import { describe, expect, it } from 'vitest';

import { collectErrors, formatDraftValue, serializeDraftValue } from '@flexicms/core/admin/field-form';
import { toNestedFieldMeta } from '@flexicms/core/admin/form-meta';
import { buildPatch } from '@flexicms/core/casting';
import { resolveBlocks, globalBlocks as resolveGlobalBlocks } from '@flexicms/core/flexi/blocks';
import { sanitizeFields } from '@flexicms/core/flexi/client-field';
import { validateConfig } from '@flexicms/core/flexi/config-helpers';
import { flattenContainerFields } from '@flexicms/core/layout';
import { defaultValidateType, validateFieldsData } from '@flexicms/core/validation';

import { fieldsAppConfig, fixturePages, fixturePosts } from './fixtures/app-config';

// Migrado de scripts/tests/oleada-blocks-check.ts.
const sanitized = sanitizeFields(fixturePosts.fields);
const layout = flattenContainerFields(fixturePosts.fields).find((field) => field.name === 'layout') as never;
const sections = flattenContainerFields(fixturePages.fields).find((field) => field.name === 'sections') as never;
const sanitizedLayout = flattenContainerFields(sanitizeFields(fixturePosts.fields)).find(
	(field) => field.name === 'layout',
) as never;
const sanitizedSections = flattenContainerFields(sanitizeFields(fixturePages.fields)).find(
	(field) => field.name === 'sections',
) as never;

const fmt = {
	stringify: (value: unknown) => (value === null || value === undefined ? '' : String(value)),
	resolveDefault: (value: unknown) => (value === null || value === undefined ? '' : String(value)),
};

describe('oleada blocks: config y registro de bloques', () => {
	it('valida la config del fixture con bloques locales y blockReferences globales', () => {
		expect(validateConfig(fieldsAppConfig)).toEqual([]);
	});

	it('declara el field layout con sus límites y labels', () => {
		const field = layout as unknown as { type: string; labels: unknown; minRows: number; maxRows: number };
		expect(field.type).toBe('blocks');
		expect(field.labels).toEqual({ singular: 'Bloque', plural: 'Bloques' });
		expect(field.minRows).toBe(1);
		expect(field.maxRows).toBe(8);
	});

	it('declara sections con blockReferences globales', () => {
		const field = sections as unknown as { type: string; blockReferences: string[] };
		expect(field.type).toBe('blocks');
		expect(field.blockReferences).toEqual(['richContent', 'imageBlock']);
	});

	it('resuelve los bloques globales desde el registro de la config', () => {
		expect(resolveGlobalBlocks(fieldsAppConfig).map((block) => block.slug)).toEqual(['richContent', 'imageBlock']);
	});

	it('resuelve los bloques locales cuando existen', () => {
		expect(resolveBlocks(layout).map((block) => block.slug)).toEqual(['quote', 'cta']);

		const quote = resolveBlocks(layout).find((block) => block.slug === 'quote');
		expect(quote?.admin?.disableBlockName).toBe(true);
		expect(quote?.admin?.group).toBe('Contenido');
	});
});

describe('oleada blocks: serialización al cliente', () => {
	it('sanitiza los bloques locales conservando límites y admin', () => {
		const field = sanitizedLayout as unknown as {
			type: string;
			minRows: number;
			blocks: Array<{ slug: string; admin?: { disableBlockName?: boolean }; fields: Array<{ name: string; defaultValue?: unknown }> }>;
		};
		expect(field.type).toBe('blocks');
		expect(field.minRows).toBe(1);
		expect(field.blocks.map((block) => block.slug).join(',')).toBe('quote,cta');
		expect(field.blocks.find((block) => block.slug === 'quote')?.admin?.disableBlockName).toBe(true);
		expect(
			field.blocks.find((block) => block.slug === 'cta')?.fields.find((sub) => sub.name === 'button_label')?.defaultValue,
		).toBe('Más info');
	});

	it('serializa la meta de layout con los bloques locales', async () => {
		const meta = await toNestedFieldMeta(sanitizedLayout);
		expect(meta.type).toBe('blocks');
		expect(meta.blocks?.length).toBe(2);
		expect(meta.blocks?.find((block) => block.slug === 'quote')?.label).toBe('Cita');
		expect(meta.initCollapsed).toBe(true);
		expect(meta.isSortable).toBe(true);
	});

	it('resuelve blockReferences a bloques en la meta del cliente', async () => {
		const meta = await toNestedFieldMeta(sanitizedSections, fieldsAppConfig);
		expect(meta.blockReferences).toEqual(['richContent', 'imageBlock']);
		expect(meta.blocks?.length).toBe(2);
	});

	it('serializa un filterOptions por función como función serializada, no como referencia', async () => {
		const filterableSections = {
			...(sanitizedSections as object),
			filterOptions: ({ siblingData }: { siblingData: Record<string, unknown> }) =>
				siblingData.compact === true ? ['imageBlock'] : true,
		};
		const meta = await toNestedFieldMeta(filterableSections as never, fieldsAppConfig);
		expect(meta.filterOptions).toBeTruthy();
		expect((meta.filterOptions as { __flexicmsFn?: string }).__flexicmsFn !== undefined).toBe(true);
	});
});

describe('oleada blocks: casting del server', () => {
	it('filtra _key y props extra conservando blockType y blockName', () => {
		const patch = buildPatch(fixturePosts, {
			layout: [
				{ blockType: 'quote', blockName: 'Cita 1', text: 'Hola', author: 'A', _key: 'k1', extra: 'zzz' },
				{ blockType: 'cta', title: 'Compra', button_label: 'Ir', url: 'https://x', _key: 'k2' },
			],
		});
		expect(patch.layout).toEqual([
			{ blockType: 'quote', blockName: 'Cita 1', text: 'Hola', author: 'A' },
			{ blockType: 'cta', title: 'Compra', button_label: 'Ir', url: 'https://x' },
		]);
	});

	it('deja un bloque desconocido sin castear', () => {
		const patch = buildPatch(fixturePosts, { layout: [{ blockType: 'zzz', text: 'x' }] });
		expect(patch.layout).toEqual([{ blockType: 'zzz' }]);
	});
});

describe('oleada blocks: validación', () => {
	it('aplica minRows, maxRows y blockType permitido', () => {
		expect(defaultValidateType(layout, [])).toBe('El campo Layout debe tener al menos 1 bloques');
		expect(defaultValidateType(layout, [{ blockType: 'quote', text: 'x' }])).toBe(true);
		expect(
			defaultValidateType({ ...(layout as object), minRows: undefined, maxRows: 2 } as never, [
				{ blockType: 'quote' },
				{ blockType: 'cta' },
				{ blockType: 'quote' },
			]),
		).toBe('El campo Layout no puede superar 2 bloques');
		expect(
			defaultValidateType({ ...(layout as object), minRows: undefined, maxRows: undefined } as never, [
				{ blockType: 'nope' },
			]),
		).toBe("El campo Layout contiene un bloque con blockType 'nope' no permitido");
	});

	it('valida los campos del bloque por path (layout.0.text)', () => {
		const errors = validateFieldsData(
			sanitized,
			{ title: 'T', slug: 't', layout: [{ blockType: 'quote', text: '' }] },
			{ data: {}, operation: 'create' },
		);
		const blockError = errors.find(
			(error) => String(error.field).startsWith('layout.0') && String(error.field).includes('text'),
		);
		expect(blockError).toBeDefined();
	});
});

describe('oleada blocks: draft del cliente', () => {
	it('añade _key al draft, omite blockName y aplica defaults del bloque', async () => {
		const meta = await toNestedFieldMeta(sanitizedLayout);
		const draft = formatDraftValue(
			meta,
			[
				{ blockType: 'quote', blockName: 'Cita 1', text: 'Hola', author: 'A', _key: 'pre' },
				{ blockType: 'cta', title: 'Compra', _key: 'pre2' },
			],
			'edit',
			fmt,
			false,
		) as Array<Record<string, unknown>>;

		expect(draft.length).toBe(2);
		expect(typeof draft[0]._key).toBe('string');
		expect(typeof draft[0].id).toBe('string');
		expect(draft[0].blockType).toBe('quote');
		expect('blockName' in draft[0]).toBe(false);

		const serialized = serializeDraftValue(meta, draft) as Array<Record<string, unknown>>;
		expect('_key' in serialized[0]).toBe(false);
		expect(serialized[0]).toEqual({ id: draft[0].id, blockType: 'quote', text: 'Hola', author: 'A' });
		expect(serialized[1].blockType).toBe('cta');
		expect(serialized[1].button_label).toBe('');
	});

	it('conserva el id de bloque existente al formatear y serializar', async () => {
		const meta = await toNestedFieldMeta(sanitizedLayout);
		const draft = formatDraftValue(
			meta,
			[{ id: 'block-fixed', blockType: 'quote', blockName: 'C', text: 'Hola', author: 'A' }],
			'edit',
			fmt,
			false,
		) as Array<Record<string, unknown>>;
		expect(draft[0].id).toBe('block-fixed');
		const serialized = serializeDraftValue(meta, draft) as Array<Record<string, unknown>>;
		expect(serialized[0].id).toBe('block-fixed');
	});

	it('reporta errores de cliente por path (layout.0.text)', async () => {
		const meta = await toNestedFieldMeta(sanitizedLayout);
		const badDraft = formatDraftValue(meta, [{ blockType: 'quote', text: '', _key: 'p' }], 'edit', fmt, false) as Array<
			Record<string, unknown>
		>;
		const clientErrors = collectErrors([meta], { layout: badDraft }, { mode: 'edit', root: { layout: badDraft }, event: 'submit' });
		expect(clientErrors['layout.0.text']).toBeTruthy();
	});

	it('rehidrata filterOptions en cliente al validar el submit', async () => {
		const filterableSections = {
			...(sanitizedSections as object),
			filterOptions: ({ siblingData }: { siblingData: Record<string, unknown> }) =>
				siblingData.compact === true ? ['imageBlock'] : true,
		};
		const meta = await toNestedFieldMeta(filterableSections as never, fieldsAppConfig);
		const draftSections = formatDraftValue(
			meta,
			[{ blockType: 'richContent', content: 'x', _key: 'p' }],
			'edit',
			fmt,
			false,
		) as Array<Record<string, unknown>>;

		const failing = collectErrors(
			[meta],
			{ compact: true, sections: draftSections },
			{ mode: 'edit', root: { compact: true, sections: draftSections }, event: 'submit' },
		);
		expect(failing['sections']).toBeTruthy();

		const passing = collectErrors(
			[meta],
			{ compact: false, sections: draftSections },
			{ mode: 'edit', root: { compact: false, sections: draftSections }, event: 'submit' },
		);
		expect(passing['sections']).toBeUndefined();
	});
});
