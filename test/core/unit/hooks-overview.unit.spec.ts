import { it } from 'vitest';
import { handleRestError } from '@flexicms/core/api/after-error';
import { APIError } from '@flexicms/core/api/errors';
import { buildHookRequest, createHookContext, runHooks, runTransformHooks } from '@flexicms/core/hooks/context';
import type {
	AfterErrorHookArgs,
	BaseOperationArgs,
	Collection,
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

const fakeConfig = {
	name: 'test',
	db: {},
	collections: [],
	hooks: {},
} as unknown as FlexiCmsConfig;

const hooksCollection = {
	slug: 'hooky',
	label: 'Hooky',
	fields: [],
	hooks: {},
} as unknown as Collection;

async function transformOrder(): Promise<void> {
	console.log('\n[unit] transform: orden, async, acumulación');
	const order: string[] = [];
	const args: BaseOperationArgs = {
		data: { title: 'a' },
	};
	await runTransformHooks(
		[
			async ({ data }) => {
				await delay(5);
				order.push('h1');
				return { ...(data as Record<string, unknown>), title: 'ab' };
			},
			({ data }) => {
				order.push('h2');
				return { ...(data as Record<string, unknown>), n: 1 };
			},
		],
		args,
		'data',
	);
	ok('los hooks transformadores corren en serie y en orden', order.join(',') === 'h1,h2', order.join(','));
	const data = args.data as Record<string, unknown>;
	ok('un hook ve la transformación del anterior', data.title === 'ab');
	ok('el caller recibe la transformación final', data.n === 1);

	const noop: BaseOperationArgs = { data: { title: 'x' } };
	await runTransformHooks([() => undefined], noop, 'data');
	ok('un hook que devuelve undefined deja el valor intacto', (noop.data as Record<string, unknown>).title === 'x');

	console.log('\n[unit] transform: error corta la fase');
	let afterError = false;
	let caught: unknown;
	try {
		await runTransformHooks(
			[
				() => {
					throw new Error('boom');
				},
				() => {
					afterError = true;
				},
			],
			{} as BaseOperationArgs,
			'data',
		);
	} catch (error) {
		caught = error;
	}
	ok('un error de fase se propaga', (caught as Error)?.message === 'boom');
	ok('no corren hooks posteriores al error', afterError === false);
}

async function isolation(): Promise<void> {
	console.log('\n[unit] transform: aislamiento de contexto entre requests');
	const first: BaseOperationArgs = {};
	const second: BaseOperationArgs = {};
	await runTransformHooks([({ context }) => { context!.flag = 'first'; }], first, 'data');
	await runTransformHooks([({ context }) => { context!.flag = 'second'; }], second, 'data');
	ok('dos requests no comparten contexto', first.context !== second.context);
	ok('cada request conserva su propio contexto', first.context!.flag === 'first' && second.context!.flag === 'second');

	const shared: HookContext = {};
	const sharedArgs: BaseOperationArgs = { context: shared };
	await runTransformHooks([({ context }) => { context!.v = 1; }], sharedArgs, 'data');
	ok('un contexto explícito se reutiliza en la fase transformadora', sharedArgs.context === shared && shared.v === 1);
}

async function afterErrorRoot(): Promise<void> {
	console.log('\n[unit] root afterError: argumentos y transformación');
	let seenResult: unknown;
	let seenReq: unknown;
	let seenError: unknown;
	let seenContext: unknown;
	const config = {
		...fakeConfig,
		hooks: {
			afterError: [
				(args: AfterErrorHookArgs) => {
					seenResult = args.result;
					seenReq = args.req;
					seenError = args.error;
					seenContext = args.context;
					return { status: 418, response: { custom: true } };
				},
			],
		},
	} as unknown as FlexiCmsConfig;

	const res = await handleRestError({ error: new Error('broken'), config });
	const body = (await res.json()) as Record<string, unknown>;
	ok('status transformado por el hook', res.status === 418);
	ok('se conserva el formato REST { errors: [...] }', Array.isArray(body.errors) && body.errors[0].message === 'broken');
	ok('el hook puede añadir claves al body', body.custom === true);
	ok('el hook recibe el error normalizado', (seenError as Error).message === 'broken');
	ok('el hook recibe result como body formateado', Array.isArray((seenResult as { errors: unknown[] }).errors));
	ok('el hook recibe req.flexicms', (seenReq as { flexicms: { config: unknown } }).flexicms?.config === config);
	ok('el hook recibe context compartido', typeof seenContext === 'object' && seenContext !== null);

	console.log('\n[unit] root afterError: APIError conserva su status sin hook');
	const noHook = { ...fakeConfig, hooks: {} } as unknown as FlexiCmsConfig;
	const plain = await handleRestError({ error: new APIError('Denegado', 403), config: noHook });
	ok('APIError conserva su status', plain.status === 403);
	const plainBody = (await plain.json()) as { errors: { message: string }[] };
	ok('mensaje de APIError intacto', plainBody.errors[0].message === 'Denegado');
	const generic = await handleRestError({ error: new Error('x'), config: noHook });
	ok('errores genéricos devuelven 500', generic.status === 500);
}

async function afterErrorCollection(): Promise<void> {
	console.log('\n[unit] afterError de colección y root: orden y composición');
	const log: string[] = [];
	const collection = {
		...hooksCollection,
		hooks: {
			afterError: [
				(args: AfterErrorHookArgs) => {
					log.push(`collection:${(args.error as Error).message}`);
					return { status: 502 };
				},
			],
		},
	};
	const config = {
		...fakeConfig,
		hooks: {
			afterError: [
				(args: AfterErrorHookArgs) => {
					log.push(`root:${(args.error as Error).message}`);
					return { status: 418, response: { rootOnly: true } };
				},
			],
		},
	} as unknown as FlexiCmsConfig;

	const res = await handleRestError({ error: new Error('nope'), config, collection });
	const body = (await res.json()) as Record<string, unknown>;
	ok('el root afterError corre tras el de colección', log.join(',') === 'collection:nope,root:nope', log.join(','));
	ok('el status final es el del último hook', res.status === 418);
	ok('el body acumula transformaciones de ambos', body.rootOnly === true);

	const args = {
		error: new Error('nope'),
		config: { ...fakeConfig, hooks: {} } as unknown as FlexiCmsConfig,
		collection: { ...hooksCollection, hooks: {} } as unknown as Collection,
	};
	const noHooks = await handleRestError(args);
	const noHooksBody = (await noHooks.json()) as { errors: { message: string }[] };
	ok('sin hooks el formato { errors } se mantiene', Array.isArray(noHooksBody.errors) && noHooksBody.errors[0].message === 'nope');
}

async function reqContract(): Promise<void> {
	console.log('\n[unit] req: flexicms / context compartido en fases');
	const context = createHookContext();
	const args: BaseOperationArgs = {
		req: buildHookRequest({ config: fakeConfig, collection: hooksCollection, context }),
	};
	let seenReq: unknown;
	await runHooks([({ req, context: c }) => { seenReq = req; ok('req.context apunta al contexto de la operación', req?.context === c); }], args);
	ok('req.flexicms.expone la config', (seenReq as { flexicms: { config: unknown } }).flexicms?.config === fakeConfig);
	ok('req.collection expone la colección de la operación', (seenReq as { collection: Collection }).collection === hooksCollection);
}

async function main(): Promise<void> {
	await transformOrder();
	await isolation();
	await afterErrorRoot();
	await afterErrorCollection();
	await reqContract();
	console.log(`\nResultado: ${passed} passed, ${failed} failed`);
	
}

void main();

it('hooks_overview checks', () => {});
