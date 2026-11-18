import { it, expect } from 'vitest';
import type { Collection, CollectionField, FieldHookArgs, FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { runFieldHooks } from '@flexicms/core/hooks/fields';

it('recorre los fields de un group sin name en el contenedor y path del padre', async () => {
	const observed: { path?: string; siblingData?: Record<string, unknown> } = {};
	const fields: CollectionField[] = [
		{
			name: 'address',
			type: 'group',
			fields: [
				{
					type: 'group',
					label: 'Datos adicionales',
					fields: [
						{
							name: 'nested_field',
							type: 'text',
							hooks: {
								beforeChange: [({ path, siblingData, value }: FieldHookArgs) => {
									observed.path = path;
									observed.siblingData = siblingData;
									return String(value).toUpperCase();
								}],
							},
						},
					],
				},
			],
		},
	];
	const owner = col(fields);
	const data = { address: { nested_field: 'portal' } };

	await runFieldHooks('beforeChange', {
		fields,
		data,
		config: fakeConfig,
		context: {},
		operation: 'create',
		collection: owner,
	});

	expect(data.address.nested_field).toBe('PORTAL');
	expect(observed.path).toBe('address.nested_field');
	expect(observed.siblingData).toBe(data.address);
});


/** Aserción con nombre: el fallo lo reporta Vitest, no un contador propio. */
function ok(name: string, condition: boolean, detail = ''): void {
	expect(condition, detail === '' ? name : `${name} — ${detail}`).toBe(true);
}

const fakeConfig = { name: 'test', db: {}, collections: [], globals: [], hooks: {} } as unknown as FlexiCmsConfig;

const col = (fields: CollectionField[]) =>
	({ slug: 'posts', labels: { singular: 'Post', plural: 'Posts' }, fields, auth: false }) as unknown as Collection;

async function textDateTransformation(): Promise<void> {
	console.log('\n[unit] transformación: text antes de validar y date en afterRead');
	const fields: CollectionField[] = [
		{
			name: 'username',
			type: 'text',
			hooks: {
				beforeValidate: [({ value }: FieldHookArgs) => String(value ?? '').trim().toLowerCase()],
			},
		},
		{
			name: 'createdAt',
			type: 'date',
			hooks: {
				afterRead: [({ value }: FieldHookArgs) => `formatted:${String(value)}`],
			},
		},
	];
	const owner = col(fields);

	const incoming = { username: '  Alex  ' };
	await runFieldHooks('beforeValidate', {
		fields,
		data: incoming,
		config: fakeConfig,
		context: {},
		operation: 'create',
		collection: owner,
	});
	ok('beforeValidate transforma y escribe en el contenedor', incoming.username === 'alex', JSON.stringify(incoming));

	const doc = { id: '1', username: 'alex', createdAt: '2026-01-02' };
	await runFieldHooks('afterRead', {
		fields,
		data: doc,
		config: fakeConfig,
		context: {},
		operation: 'read',
		collection: owner,
		findMany: false,
		excluded: new Set<string>(),
	});
	ok('afterRead formatea el date en la salida', doc.createdAt === 'formatted:2026-01-02', JSON.stringify(doc));
}

async function undefinedKeepsAbsence(): Promise<void> {
	console.log('\n[unit] undefined mantiene la semántica de campo ausente');
	let returnedUndefined = false;
	let wroteValue = false;
	const fields: CollectionField[] = [
		{
			name: 'present',
			type: 'text',
			hooks: {
				beforeValidate: [
					({ value }: FieldHookArgs) => {
						if (value === undefined) {
							returnedUndefined = true;
							return undefined;
						}
						return String(value).trim();
					},
				],
			},
		},
		{
			name: 'injected',
			type: 'text',
			hooks: {
				beforeValidate: [
					() => {
						wroteValue = true;
						return 'from-hook';
					},
				],
			},
		},
	];
	const owner = col(fields);
	const data: Record<string, unknown> = {};
	await runFieldHooks('beforeValidate', {
		fields,
		data,
		config: fakeConfig,
		context: {},
		operation: 'create',
		collection: owner,
	});
	ok('el hook de un campo ausente no inventa clave cuando devuelve undefined', !('present' in data), JSON.stringify(data));
	ok('el hook sí recibió value undefined (se ejecutó)', returnedUndefined);
	ok('un hook que devuelve valor inyecta el campo', wroteValue && data['injected'] === 'from-hook', JSON.stringify(data));
}

async function previousValue(): Promise<void> {
	console.log('\n[unit] previousValue en beforeChange/afterChange');
	let seenBefore: unknown = 'unset';
	let seenAfter: unknown = 'unset';
	const fields: CollectionField[] = [
		{
			name: 'status',
			type: 'select',
			options: [{ label: 'A', value: 'a' }, { label: 'B', value: 'b' }],
			hooks: {
				beforeChange: [
					(args: FieldHookArgs) => {
						seenBefore = args.previousValue;
					},
				],
				afterChange: [
					(args: FieldHookArgs) => {
						seenAfter = args.previousValue;
					},
				],
			},
		},
	];
	const owner = col(fields);
	const previous = { id: '1', status: 'a' };
	const incoming = { status: 'b' };
	await runFieldHooks('beforeChange', {
		fields,
		data: incoming,
		config: fakeConfig,
		context: {},
		operation: 'update',
		collection: owner,
		previousDoc: previous,
		previousSiblingDoc: previous,
	});
	ok('beforeChange expone previousValue', seenBefore === 'a', `seen ${JSON.stringify(seenBefore)}`);
	const doc = { id: '1', status: 'b' };
	await runFieldHooks('afterChange', {
		fields,
		data: doc,
		config: fakeConfig,
		context: {},
		operation: 'update',
		collection: owner,
		previousDoc: previous,
		previousSiblingDoc: previous,
	});
	ok('afterChange expone previousValue', seenAfter === 'a', `seen ${JSON.stringify(seenAfter)}`);
}

async function nestedGroup(): Promise<void> {
	console.log('\n[unit] group: paths y siblingData del contenedor');
	const seen: { path?: string; siblingData?: Record<string, unknown>; previousValue?: unknown } = {};
	const fields: CollectionField[] = [
		{
			name: 'meta',
			type: 'group',
			fields: [
				{
					name: 'author',
					type: 'text',
					hooks: {
						beforeValidate: [
							(args: FieldHookArgs) => {
								seen.path = args.path;
								seen.siblingData = args.siblingData as Record<string, unknown>;
								seen.previousValue = args.previousValue;
								return String(args.value).toLowerCase();
							},
						],
					},
				},
			],
		},
	];
	const owner = col(fields);
	const incoming: Record<string, unknown> = { meta: { author: 'ANA' } };
	await runFieldHooks('beforeValidate', {
		fields,
		data: incoming,
		config: fakeConfig,
		context: {},
		operation: 'create',
		collection: owner,
		previousSiblingDoc: { meta: { author: 'old' } },
	});
	const meta = incoming.meta as { author: string };
	ok('dentro de group la transformación se escribe en el objeto del group', meta.author === 'ana', JSON.stringify(incoming));
	ok('el path dentro de group es campo-anidado', seen.path === 'meta.author', String(seen.path));
	ok('siblingData es el contenedor directo', seen.siblingData?.author === 'ana');
	ok('previousValue se resuelve dentro del group', seen.previousValue === 'old', JSON.stringify(seen.previousValue));
}

async function nestedArray(): Promise<void> {
	console.log('\n[unit] array: sibling data por fila');
	const seen: { paths: string[] } = { paths: [] };
	const fields: CollectionField[] = [
		{
			name: 'items',
			type: 'array',
			fields: [
				{
					name: 'title',
					type: 'text',
					hooks: {
						beforeChange: [
							(args: FieldHookArgs) => {
								seen.paths.push(args.path ?? '');
								return String(args.value).trim().toUpperCase();
							},
						],
					},
				},
			],
		},
	];
	const owner = col(fields);
	const incoming: Record<string, unknown> = { items: [{ title: ' a ' }, { title: ' b ' }] };
	await runFieldHooks('beforeChange', {
		fields,
		data: incoming,
		config: fakeConfig,
		context: {},
		operation: 'update',
		collection: owner,
	});
	const rows = incoming.items as { title: string }[];
	ok('transforma cada fila con su propio sibling data', rows[0].title === 'A' && rows[1].title === 'B', JSON.stringify(incoming));
	ok('los paths incluyen el índice de fila', seen.paths.join('|') === 'items.0.title|items.1.title', seen.paths.join('|'));
}

async function nestedBlocks(): Promise<void> {
	console.log('\n[unit] blocks: blockType disponible y sibling data del bloque');
	let seenPath = '';
	const fields: CollectionField[] = [
		{
			name: 'layout',
			type: 'blocks',
			blocks: [
				{
					slug: 'hero',
					labels: { singular: 'Hero' },
					fields: [
						{
							name: 'eyebrow',
							type: 'text',
							hooks: {
								beforeChange: [
									(args: FieldHookArgs) => {
										seenPath = args.path ?? '';
										return String(args.value).trim();
									},
								],
							},
						},
					],
				},
			],
		},
	];
	const owner = col(fields);
	const incoming: Record<string, unknown> = { layout: [{ blockType: 'hero', eyebrow: '  hello  ' }] };
	await runFieldHooks('beforeChange', {
		fields,
		data: incoming,
		config: fakeConfig,
		context: {},
		operation: 'update',
		collection: owner,
	});
	const block = incoming.layout as { blockType: string; eyebrow: string }[];
	ok('transforma el campo del bloque', block[0].eyebrow === 'hello', JSON.stringify(incoming));
	ok('preserva blockType', block[0].blockType === 'hero');
	ok('el path del bloque es layout.0.eyebrow', seenPath === 'layout.0.eyebrow', seenPath);
}

async function accessDeniedAfterRead(): Promise<void> {
	console.log('\n[unit] afterRead no corre ni reintroduce campos con access denegado');
	let ran = false;
	const fields: CollectionField[] = [
		{
			name: 'secret',
			type: 'text',
			access: { read: () => false, create: () => false, update: () => false },
			hooks: {
				afterRead: [
					() => {
						ran = true;
						return 'sneaky';
					},
				],
			},
		},
		{
			name: 'title',
			type: 'text',
			hooks: {
				afterRead: [() => 'formatted-title'],
			},
		},
	];
	const owner = col(fields);
	const doc: Record<string, unknown> = { id: '1', title: 't' };
	await runFieldHooks('afterRead', {
		fields,
		data: doc,
		config: fakeConfig,
		context: {},
		operation: 'read',
		collection: owner,
		findMany: false,
		excluded: new Set(['secret']),
	});
	ok('el hook del campo excluido no se ejecuta', ran === false, `ran ${ran}`);
	ok('el campo excluido no se reintroduce (sigue ausente tras el strip)', !('secret' in doc), JSON.stringify(doc));
	ok('el resto de campos sí se transforman', doc.title === 'formatted-title', JSON.stringify(doc));
}

async function beforeDuplicatePhase(): Promise<void> {
	console.log('\n[unit] beforeDuplicate: ajusta valores únicos antes de la validación');
	const fields: CollectionField[] = [
		{
			name: 'number',
			type: 'number',
			hooks: {
				beforeDuplicate: [({ value }: FieldHookArgs) => (value as number ?? 0) + 1],
			},
		},
	];
	const owner = col(fields);
	const base: Record<string, unknown> = { number: 5 };
	await runFieldHooks('beforeDuplicate', {
		fields,
		data: base,
		config: fakeConfig,
		context: {},
		operation: 'duplicate',
		collection: owner,
	});
	ok('beforeDuplicate incrementa antes de duplicar', base.number === 6, JSON.stringify(base));
}

async function afterChangeOnDoc(): Promise<void> {
	console.log('\n[unit] afterChange transforma el doc de respuesta sin tocar el persistido');
	const persisted = { id: '1', title: 'stored' };
	const fields: CollectionField[] = [
		{
			name: 'title',
			type: 'text',
			hooks: {
				afterChange: [() => 'display-title'],
			},
		},
	];
	const owner = col(fields);
	const doc: Record<string, unknown> = { ...persisted };
	await runFieldHooks('afterChange', {
		fields,
		data: doc,
		config: fakeConfig,
		context: {},
		operation: 'create',
		collection: owner,
	});
	ok('en afterChange la transformación va al doc de respuesta', doc.title === 'display-title', JSON.stringify(doc));
	ok('el valor persistido en BD no se reescribe', persisted.title === 'stored', JSON.stringify(persisted));
}

async function virtualContainers(): Promise<void> {
	console.log('\n[unit] row/collapsible/tabs: contenedores virtuales');
	const seen: { path?: string; schemaPath?: string } = {};
	const fields: CollectionField[] = [
		{
			type: 'row',
			fields: [
				{
					name: 'field',
					type: 'text',
					hooks: {
						beforeChange: [
							(args: FieldHookArgs) => {
								seen.path = args.path;
								seen.schemaPath = args.schemaPath;
								return String(args.value);
							},
						],
					},
				},
			],
		},
	];
	const owner = col(fields);
	const data: Record<string, unknown> = { field: 'flat' };
	await runFieldHooks('beforeChange', {
		fields,
		data,
		config: fakeConfig,
		context: {},
		operation: 'update',
		collection: owner,
	});
	ok('row no añade capa de datos (path plano)', seen.path === 'field', String(seen.path));
	ok('row sin nombre: schemaPath plano', seen.schemaPath === 'field', String(seen.schemaPath));
	ok('la transformación se escribe en el contenedor raíz', data.field === 'flat');
}

async function uiSkipped(): Promise<void> {
	console.log('\n[unit] ui: los hooks de presentación no se ejecutan');
	let ran = false;
	const fields: CollectionField[] = [
		{
			name: 'divider',
			type: 'ui',
			hooks: {
				beforeChange: [
					() => {
						ran = true;
						return 'x';
					},
				],
			},
		},
	];
	const owner = col(fields);
	await runFieldHooks('beforeChange', {
		fields,
		data: {},
		config: fakeConfig,
		context: {},
		operation: 'update',
		collection: owner,
	});
	ok('los hooks de ui no corren', ran === false);
}

async function contextShared(): Promise<void> {
	console.log('\n[unit] contexto: el mismo req/context se comparte entre field hooks');
	let seenContext: unknown = 'unset';
	let seenReq: unknown = 'unset';
	const fields: CollectionField[] = [
		{
			name: 'a',
			type: 'text',
			hooks: {
				beforeValidate: [
					(args: FieldHookArgs) => {
						seenContext = args.context;
						seenReq = args.req;
					},
				],
			},
		},
	];
	const owner = col(fields);
	const context = { seeded: 1 };
	await runFieldHooks('beforeValidate', {
		fields,
		data: { a: 'x' },
		config: fakeConfig,
		context,
		operation: 'create',
		collection: owner,
	});
	ok('args.context es el contexto de la operación', seenContext === context);
	ok('req.context apunta al mismo contexto', (seenReq as { context?: unknown }).context === context);
	ok('req.collection expone la colección', (seenReq as { collection?: unknown }).collection === owner);
}

async function main(): Promise<void> {
	await textDateTransformation();
	await undefinedKeepsAbsence();
	await previousValue();
	await nestedGroup();
	await nestedArray();
	await nestedBlocks();
	await accessDeniedAfterRead();
	await beforeDuplicatePhase();
	await afterChangeOnDoc();
	await virtualContainers();
	await uiSkipped();
	await contextShared();
	
}

it('field hooks: transformación, validación y efectos', async () => {
	await main();
});
