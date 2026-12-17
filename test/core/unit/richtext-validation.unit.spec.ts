/**
 * Validación del field `type: 'richText'` (rich-text/spec R4).
 *
 * Cubre las dos mitades del contrato: `required` rechaza el vacío normalizado
 * (null o el doc sin contenido que emite Tiptap al montar, R4.2) y la forma del
 * documento se valida en servidor de forma estricta (R4.1) — una string o un
 * nodo fuera del vocabulario no se persisten.
 */
import { expect, it } from 'vitest';
import type { BlockConfig, CollectionField } from '@flexicms/core/flexi/types';
import { defaultValidateType, validateFieldsData } from '@flexicms/core/validation';

const DOC: unknown = {
	type: 'doc',
	content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hola' }] }],
};

const DOC_VACIO_DE_TIPTAP: unknown = { type: 'doc', content: [{ type: 'paragraph' }] };

const field = (extra: Partial<CollectionField> = {}): CollectionField =>
	({ name: 'richBody', type: 'richText', ...extra }) as CollectionField;

it('required rechaza null y el doc vacío de Tiptap', () => {
	const f = field({ required: true });
	expect(defaultValidateType(f, null)).toContain('obligatorio');
	expect(defaultValidateType(f, DOC_VACIO_DE_TIPTAP)).toContain('obligatorio');
	expect(defaultValidateType(f, { type: 'doc', content: [] })).toContain('obligatorio');
});

it('sin required, el vacío pasa y el doc con contenido también', () => {
	const f = field();
	expect(defaultValidateType(f, null)).toBe(true);
	expect(defaultValidateType(f, DOC_VACIO_DE_TIPTAP)).toBe(true);
	expect(defaultValidateType(f, DOC)).toBe(true);
});

it('un nodo sin texto pero con contenido no cuenta como vacío', () => {
	const f = field({ required: true });
	expect(defaultValidateType(f, { type: 'doc', content: [{ type: 'horizontalRule' }] })).toBe(true);
});

it('skipRequired mantiene la validación de forma y suelta el required', () => {
	const f = field({ required: true });
	expect(defaultValidateType(f, null, { skipRequired: true })).toBe(true);
	expect(defaultValidateType(f, 'x', { skipRequired: true })).toContain('documento richText');
});

it('una string o un objeto sin type doc se rechazan con mensaje de forma', () => {
	const f = field();
	expect(defaultValidateType(f, 'solo texto')).toContain('documento richText');
	expect(defaultValidateType(f, ['doc'])).toContain('documento richText');
	expect(defaultValidateType(f, { type: 'paragraph' })).toContain('documento richText');
});

it('un nodo o mark fuera del vocabulario se rechazan', () => {
	const f = field();
	expect(defaultValidateType(f, { type: 'doc', content: [{ type: 'heading', attrs: { level: 1 } }] })).toContain(
		'nodo desconocido',
	);
	expect(
		defaultValidateType(f, {
			type: 'doc',
			content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'red' }] }] }],
		}),
	).toContain('mark desconocida');
});

it('validateFieldsData reporta el error como FieldError del campo', () => {
	const data = { richBody: 'solo texto' };
	const errors = validateFieldsData([field()], data, { data, operation: 'create' });
	expect(errors).toHaveLength(1);
	expect(errors[0].field).toBe('richBody');
	expect(errors[0].message).toContain('documento richText');
});

it('validateFieldsData en create exige el required ausente', () => {
	const errors = validateFieldsData([field({ required: true })], {}, { data: {}, operation: 'create' });
	expect(errors).toHaveLength(1);
	expect(errors[0].field).toBe('richBody');
	expect(errors[0].message).toContain('obligatorio');
});

// ── R6: bloques embebidos ──────────────────────────────────────────────────────

const QUOTE: BlockConfig = {
	slug: 'quote',
	fields: [{ name: 'text', type: 'text', required: true } as CollectionField],
};

const DOC_CON_BLOQUE = {
	type: 'doc',
	content: [
		{ type: 'paragraph', content: [{ type: 'text', text: 'hola' }] },
		{ type: 'flexiBlock', attrs: { blockType: 'quote', blockName: '', text: 'Hola' } },
	],
};

it('un bloque embebido con blockType declarado y campos válidos pasa', () => {
	const f = field({ blocks: [QUOTE] } as Partial<CollectionField>);
	expect(defaultValidateType(f, DOC_CON_BLOQUE)).toBe(true);
	expect(validateFieldsData([f], { richBody: DOC_CON_BLOQUE }, { data: { richBody: DOC_CON_BLOQUE }, operation: 'create' })).toEqual([]);
});

it('un blockType no declarado se rechaza, como en el campo blocks', () => {
	const f = field({ blocks: [QUOTE] } as Partial<CollectionField>);
	const doc = {
		type: 'doc',
		content: [{ type: 'flexiBlock', attrs: { blockType: 'desconocido', text: 'x' } }],
	};
	expect(defaultValidateType(f, doc)).toContain('no permitido');
});

it('un bloque en un campo que no declara bloques se rechaza', () => {
	const f = field();
	expect(defaultValidateType(f, DOC_CON_BLOQUE)).toContain('no declara bloques');
});

it('los campos del bloque embebido se validan con las reglas del bloque', () => {
	const f = field({ blocks: [QUOTE] } as Partial<CollectionField>);
	const doc = {
		type: 'doc',
		content: [{ type: 'flexiBlock', attrs: { blockType: 'quote', blockName: '', text: '' } }],
	};
	const errors = validateFieldsData([f], { richBody: doc }, { data: { richBody: doc }, operation: 'create' });
	expect(errors).toHaveLength(1);
	expect(errors[0].field).toBe('richBody.content[0].text');
	expect(errors[0].message).toContain('obligatorio');
});

it('la forma del nodo flexiBlock la juzga validateRichTextDoc, también embebido', () => {
	const f = field({ blocks: [QUOTE] } as Partial<CollectionField>);
	expect(defaultValidateType(f, { type: 'doc', content: [{ type: 'flexiBlock', attrs: { text: 'sin tipo' } }] })).toContain(
		'blockType',
	);
	expect(
		defaultValidateType(f, {
			type: 'doc',
			content: [{ type: 'flexiBlock', attrs: { blockType: 'quote' }, content: [{ type: 'paragraph' }] }],
		}),
	).toContain('content');
});

it('blockReferences resuelve los bloques embebibles desde el registro global', async () => {
	const { registerGlobalBlocks } = await import('@flexicms/core/flexi/blocks-registry');
	registerGlobalBlocks([QUOTE]);
	try {
		const f = field({ blocks: [], blockReferences: ['quote'] } as Partial<CollectionField>);
		expect(defaultValidateType(f, DOC_CON_BLOQUE)).toBe(true);
		const fSin = field({ blocks: [] } as Partial<CollectionField>);
		expect(defaultValidateType(fSin, DOC_CON_BLOQUE)).toContain('no declara bloques');
	} finally {
		// El registro es un singleton del proceso: no dejar estado para otros tests.
		registerGlobalBlocks([]);
	}
});

// ── R6: validación de la config ────────────────────────────────────────────────

const configCon = (richText: Record<string, unknown>): unknown => ({
	name: 'rt-config-check',
	collections: [
		{
			slug: 'rt-posts',
			labels: { singular: 'Post', plural: 'Posts' },
			access: { read: () => true },
			fields: [{ name: 'title', type: 'text', required: true }, richText],
		},
	],
});

it('un richText con bloques locales válidos pasa la validación de config', async () => {
	const { validateConfig } = await import('@flexicms/core/flexi/config-helpers');
	expect(
		validateConfig(
			configCon({ name: 'richBody', type: 'richText', blocks: [QUOTE] }) as never,
		),
	).toEqual([]);
});

it('un richText sin bloques también pasa: son opcionales', async () => {
	const { validateConfig } = await import('@flexicms/core/flexi/config-helpers');
	expect(validateConfig(configCon({ name: 'richBody', type: 'richText' }) as never)).toEqual([]);
});

it('richText rechaza blocks+blockReferences combinados, slugs vacíos y refs mal formadas', async () => {
	const { validateConfig } = await import('@flexicms/core/flexi/config-helpers');
	const errors = validateConfig(
		configCon({
			name: 'richBody',
			type: 'richText',
			blocks: [QUOTE],
			blockReferences: ['quote'],
		}) as never,
	) as string[];
	expect(errors.some((e) => e.includes("no puede combinarse con 'blockReferences'"))).toBe(true);

	const errorsSlug = validateConfig(
		configCon({
			name: 'richBody',
			type: 'richText',
			blocks: [{ slug: '', fields: [] }],
		}) as never,
	) as string[];
	expect(errorsSlug.some((e) => e.includes("requiere un 'slug' string"))).toBe(true);

	const errorsRefs = validateConfig(
		configCon({ name: 'richBody', type: 'richText', blocks: [], blockReferences: [''] }) as never,
	) as string[];
	expect(errorsRefs.some((e) => e.includes("'blockReferences' debe contener strings no vacíos"))).toBe(true);
});

it('richText con blockReferences inexistentes en el registro global falla la validación global', async () => {
	const { validateConfig } = await import('@flexicms/core/flexi/config-helpers');
	const errors = validateConfig(
		configCon({ name: 'richBody', type: 'richText', blocks: [], blockReferences: ['noExiste'] }) as never,
	) as string[];
	expect(errors.some((e) => e.includes("apunta al bloque inexistente 'noExiste'"))).toBe(true);
});
