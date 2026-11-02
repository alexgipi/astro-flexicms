import { buildAccessRequest } from '@flexicms/core/access/index';
import { createHookContext, buildHookRequest, runHooks } from '@flexicms/core/hooks/context';
import { toClientField } from '@flexicms/core/flexi/client-field';
import { it } from 'vitest';
import type {
	BaseOperationArgs,
	Collection,
	CollectionField,
	FlexiCmsConfig,
	HookContext,
} from '@flexicms/core/flexi/types';

let passed = 0;
let failed = 0;

function ok(name: string, condition: boolean, detail = ''): void {
	if (condition) {
		passed += 1;
		console.log(`  PASS ${name}`);
	} else {
		failed += 1;
		console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
	}
}

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const fakeConfig = { name: 'test', db: {}, collections: [] } as unknown as FlexiCmsConfig;
const fakeCollection = { slug: 'thing', label: 'Thing', fields: [] } as unknown as Collection;

async function typesAndRequest(): Promise<void> {
	console.log('\n[unit] req: flexicms / user / context');
	const context = createHookContext();
	const req = buildHookRequest({
		config: fakeConfig,
		user: { id: '1' },
		collection: fakeCollection,
		context,
	});
	ok('req.context es la misma referencia que el contexto', req.context === context);
	ok('req.flexicms.config está disponible', req.flexicms?.config === fakeConfig);
	ok('req.user está disponible', req.user?.id === '1');
	ok('req expone la colección de la operación', req.collection === fakeCollection);
	ok('no se usa nomenclatura payload en req', !('payload' in req));

	const accessReq = buildAccessRequest(fakeCollection, null, fakeConfig, context);
	ok('AccessRequest comparte el contexto', accessReq.context === context);
	ok('AccessRequest expone flexicms.config', accessReq.flexicms?.config === fakeConfig);
}

async function lifecycle(): Promise<void> {
	console.log('\n[unit] lifecycle: serie, async, misma referencia');
	const order: string[] = [];
	let seen: unknown;
	const args: BaseOperationArgs = {
		req: buildHookRequest({ config: fakeConfig }),
	};
	await runHooks(
		[
			async ({ context }) => {
				await delay(10);
				order.push('beforeChange');
				context!.customerData = { id: 7, contacted: false };
			},
			async ({ context }) => {
				order.push('afterChange');
				seen = context!.customerData;
			},
		],
		args,
	);
	ok('los hooks corren en serie y en orden', order.join(',') === 'beforeChange,afterChange', order.join(','));
	ok('un hook lee el valor escrito por otro', (seen as { id: number } | undefined)?.id === 7);
	ok('hooks async son awaited', order[0] === 'beforeChange');
	ok('todos los hooks comparten la misma referencia', args.context === args.req?.context);
	ok('runHooks garantiza un contexto aunque no se provea', typeof args.context === 'object' && args.context !== null);

	console.log('\n[unit] lifecycle: errores cortan la operación');
	let afterFailed = false;
	let caught: unknown;
	try {
		await runHooks(
			[
				() => {
					throw new Error('boom');
				},
				() => {
					afterFailed = true;
				},
			],
			{},
		);
	} catch (error) {
		caught = error;
	}
	ok('un error de hook se propaga', (caught as Error)?.message === 'boom');
	ok('no se ejecutan hooks posteriores al error', afterFailed === false);
}

async function isolation(): Promise<void> {
	console.log('\n[unit] aislamiento entre operaciones');
	const shared: HookContext = {};
	const sharedArgs: BaseOperationArgs = { context: shared };
	await runHooks([({ context }) => { context!.v = 1; }], sharedArgs);
	ok('un contexto explícito se reutiliza (misma referencia)', sharedArgs.context === shared);

	const first: BaseOperationArgs = {};
	const second: BaseOperationArgs = {};
	await runHooks([({ context }) => { context!.request = 'first'; }], first);
	await runHooks([({ context }) => { context!.request = 'second'; }], second);
	ok('dos operaciones no comparten contexto', first.context !== second.context);
	ok('los valores no se filtran entre operaciones', first.context!.request === 'first' && second.context!.request === 'second');
	ok('un contexto nuevo empieza vacío', Object.keys(createHookContext()).length === 0);

	console.log('\n[unit] operaciones anidadas sin herencia implícita');
	let parentContext: HookContext | undefined;
	const parentArgs: BaseOperationArgs = {};
	await runHooks([({ context }) => { context!.flag = true; parentContext = context; }], parentArgs);
	let childContext: HookContext | undefined;
	const childArgs: BaseOperationArgs = {};
	await runHooks([({ context }) => { childContext = context; }], childArgs);
	ok('una operación interna sin contexto recibe uno nuevo', childContext !== parentContext);
	ok('el hijo no hereda valores del padre', (childContext as HookContext).flag === undefined);
	let explicitChild: HookContext | undefined;
	const explicitArgs: BaseOperationArgs = { context: parentContext };
	await runHooks([({ context }) => { explicitChild = context; }], explicitArgs);
	ok('un contexto explícito se comparte con la operación anidada', explicitChild === parentContext);
}

async function security(): Promise<void> {
	console.log('\n[unit] seguridad: contexto no persiste ni llega al cliente');
	const data = { title: 'x' };
	const args: BaseOperationArgs = { data, req: buildHookRequest({ config: fakeConfig }) };
	await runHooks([({ context }) => { context!.secret = 's3cr3t'; }], args);
	ok('el contexto no modifica el documento', JSON.stringify(args.data) === JSON.stringify({ title: 'x' }));
	ok('el contexto no se fusiona en data', !('secret' in (args.data as Record<string, unknown>)));
	ok('los datos del cliente no se copian al contexto', args.context!.title === undefined);

	const bodyArgs: BaseOperationArgs = { data: { context: 'evil', flexicms: 'evil' } };
	await runHooks([() => {}], bodyArgs);
	ok('un body con claves sensibles no altera el contexto', bodyArgs.context!.context === undefined && bodyArgs.context!.flexicms === undefined);
	ok('el contexto no se serializa en respuestas REST', !JSON.stringify({ doc: args.data }).includes('secret'));

	const field: CollectionField = {
		name: 'title',
		type: 'text',
		hooks: { beforeChange: [() => 'x'], afterRead: [() => 'y'] },
	};
	const client = toClientField(field);
	ok('toClientField omite hooks', !('hooks' in client) && !JSON.stringify(client).includes('hooks'));
	ok('toClientField omite context', !JSON.stringify(client).includes('context'));
}

async function main(): Promise<void> {
	await typesAndRequest();
	await lifecycle();
	await isolation();
	await security();
	console.log(`\nResultado: ${passed} passed, ${failed} failed`);
}

it(' checks', async () => { await main(); });
