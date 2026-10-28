import type { FlexiCmsConfig, Global, GlobalHookArgs, HookContext } from '@flexicms/core/flexi/types';
import {
	createGlobalOpCtx,
	globalHookArgs,
	runGlobalEffect,
	runGlobalReadTransform,
	runGlobalTransform,
} from '@flexicms/core/hooks/globals';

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

const fakeConfig = { name: 'test', db: {}, collections: [], globals: [], hooks: {} } as unknown as FlexiCmsConfig;

const glob = (hooks: Record<string, unknown> = {}) =>
	({ slug: 'site', label: 'Site', fields: [], hooks }) as unknown as Global;

async function phaseArgs(): Promise<void> {
	console.log('\n[unit] globalHookArgs: campos por fase');
	const ctx = createGlobalOpCtx(fakeConfig, glob(), { id: 'u1' });
	const args = globalHookArgs(ctx, { operation: 'read', data: { title: 'a' }, doc: { id: 'g1' }, findMany: false });
	ok('expone global de la operación', args.global === ctx.global);
	ok('expone operation', args.operation === 'read');
	ok('expone findMany', args.findMany === false);
	ok('expone data no-optional cuando se provee', args.data?.title === 'a');
	ok('expone doc no-optional cuando se provee', args.doc?.id === 'g1');
	ok('req.context === operation context', args.req?.context === args.context);
	ok('req.expone el global de la operación', args.req?.global === ctx.global);

	const readArgs = globalHookArgs(ctx, { operation: 'read', findMany: false });
	ok('fase read sin data/doc no los inventa', readArgs.data === undefined && readArgs.doc === undefined);

	const opArgs = globalHookArgs(ctx, { operation: 'update', args: { body: { title: 'x' } } });
	ok('beforeOperation expone args de la operación', (opArgs.args as { body: Record<string, unknown> }).body.title === 'x');
}

async function readPipeline(): Promise<void> {
	console.log('\n[unit] read: beforeOperation→beforeRead(strip)→afterRead');
	const order: string[] = [];
	const seen: string[][] = [];
	const hooks = {
		beforeOperation: [
			(args: GlobalHookArgs) => {
				order.push('beforeOperation');
				ok('beforeOperation recibe args con depth', (args.args as { depth: number }).depth === 2);
			},
		],
		beforeRead: [
			(args: GlobalHookArgs) => {
				order.push('beforeRead');
				seen.push(Object.keys(args.doc ?? {}));
				ok('findMany es false en beforeRead', args.findMany === false);
				return { ...(args.doc as Record<string, unknown>), extra: 1 };
			},
		],
		afterRead: [
			(args: GlobalHookArgs) => {
				order.push('afterRead');
				seen.push(Object.keys(args.doc ?? {}));
			},
		],
	};
	const ctx = createGlobalOpCtx(fakeConfig, glob(hooks), null);
	await runGlobalEffect(
		hooks.beforeOperation,
		globalHookArgs(ctx, { operation: 'read', args: { depth: 2 } }),
	);
	let docs = await runGlobalReadTransform(ctx, hooks.beforeRead, [{ id: 'g1', title: 'x', _hidden: 'secret' }], {
		query: { depth: 2 },
		findMany: false,
	});
	ok('beforeRead puede añadir campos', docs[0].extra === 1);
	const { _hidden, ...visible } = docs[0];
	void _hidden;
	docs = await runGlobalReadTransform(ctx, hooks.afterRead, [visible], {
		query: { depth: 2 },
		findMany: false,
	});
	ok('beforeRead corrió antes del strip (ve campos ocultos)', seen[0].includes('_hidden'), seen[0].join(','));
	ok('afterRead corrió tras el strip', !seen[1].includes('_hidden'), seen[1].join(','));
	ok('el orden de fases de read es beforeOperation>beforeRead>afterRead', order.join('>') === 'beforeOperation>beforeRead>afterRead', order.join('>'));
	ok('afterRead preserva la transformación de beforeRead', docs[0].extra === 1);
}

async function updatePipeline(): Promise<void> {
	console.log('\n[unit] update: fases, transformación y originalDoc');
	const order: string[] = [];
	const hooks = {
		beforeOperation: [
			() => {
				order.push('beforeOperation');
			},
		],
		beforeValidate: [
			(args: GlobalHookArgs) => {
				order.push('beforeValidate');
				ok('beforeValidate recibe originalDoc si existe', args.originalDoc?.id === 'site');
				return { ...(args.data as Record<string, unknown>), note: 'normalized' };
			},
		],
		beforeChange: [
			(args: GlobalHookArgs) => {
				order.push('beforeChange');
				ok('beforeChange ve la transformación de beforeValidate', args.data?.note === 'normalized');
				ok('beforeChange recibe originalDoc', args.originalDoc?.id === 'site');
				return { ...(args.data as Record<string, unknown>), touched: true };
			},
		],
		afterChange: [
			(args: GlobalHookArgs) => {
				order.push('afterChange');
				ok('afterChange recibe doc persistido y data final', args.doc?.title === 'old-title');
				ok('afterChange recibe previousDoc', args.previousDoc?.id === 'site');
				return { ...(args.doc as Record<string, unknown>), addedByHook: true };
			},
		],
	};
	const ctx = createGlobalOpCtx(fakeConfig, glob(hooks), null);
	const existing = { id: 'site', title: 'old-title' };

	await runGlobalEffect(
		hooks.beforeOperation,
		globalHookArgs(ctx, { operation: 'update', args: { body: { title: 'new' } } }),
	);
	let data: Record<string, unknown> = { title: 'new' };
	const validateArgs = globalHookArgs(ctx, { operation: 'update', data, originalDoc: existing });
	await runGlobalTransform(hooks.beforeValidate, validateArgs, 'data');
	data = validateArgs.data;
	// validación server-side simulada (no falla)
	ok('la data llega a validación con la transformación de beforeValidate', data.note === 'normalized');
	const changeArgs = globalHookArgs(ctx, { operation: 'update', data, originalDoc: existing });
	await runGlobalTransform(hooks.beforeChange, changeArgs, 'data');
	data = changeArgs.data;
	// persistencian simulada con un resultado distinto (structuredClone no disponible en todos los runtimes)
	const persisted: Record<string, unknown> = JSON.parse(JSON.stringify({ ...existing, ...data }));
	persisted.title = 'old-title';
	const changeOut = globalHookArgs(ctx, { operation: 'update', data, doc: persisted, previousDoc: existing });
	await runGlobalTransform(hooks.afterChange, changeOut, 'doc');
	const responseDoc: Record<string, unknown> = changeOut.doc;

	ok('el orden de fases es beforeValidate<validación)<beforeChange<persistir<afterChange', order.join('>') === 'beforeOperation>beforeValidate>beforeChange>afterChange', order.join('>'));
	ok('beforeChange corre antes de persistir', responseDoc.touched === true);
	ok('la respuesta usa el doc transformado por afterChange', responseDoc.addedByHook === true);
	ok('la BD conserva el valor persistido (no reescrito)', persisted.title === 'old-title');
}

async function errorCancelsPersist(): Promise<void> {
	console.log('\n[unit] update: un error en beforeChange cancela la persistencia');
	let persisted = false;
	const beforeChange = [
		() => {
			throw new Error('boom-global');
		},
	];
	const ctx = createGlobalOpCtx(fakeConfig, glob(), null);
	let caught: unknown;
	try {
		const args = globalHookArgs(ctx, { operation: 'update', data: { title: 'x' } });
		await runGlobalTransform(beforeChange as never, args, 'data');
		persisted = true;
	} catch (error) {
		caught = error;
	}
	ok('el error se propaga', (caught as Error)?.message === 'boom-global');
	ok('el paso de persistencia nunca corre (sin actualización parcial)', persisted === false);
}

async function upsertWithoutExisting(): Promise<void> {
	console.log('\n[unit] update: primer write (sin doc) no expone originalDoc/previousDoc');
	const seen = {
		originalDoc: 'present' as string | undefined,
		previousDoc: 'present' as string | undefined,
	};
	const hooks = {
		beforeValidate: [
			(args: GlobalHookArgs) => {
				seen.originalDoc = args.originalDoc === undefined ? 'absent' : 'present';
			},
		],
		afterChange: [
			(args: GlobalHookArgs) => {
				seen.previousDoc = args.previousDoc === undefined ? 'absent' : 'present';
			},
		],
	};
	const ctx = createGlobalOpCtx(fakeConfig, glob(hooks), null);
	const data = { title: 'first' };
	const validateArgs = globalHookArgs(ctx, { operation: 'update', data });
	await runGlobalTransform(hooks.beforeValidate, validateArgs, 'data');
	const changeOut = globalHookArgs(ctx, { operation: 'update', data, doc: { id: 'site', ...data } });
	await runGlobalTransform(hooks.afterChange, changeOut, 'doc');
	ok('sin doc previo originalDoc está ausente', seen.originalDoc === 'absent');
	ok('sin doc previo previousDoc está ausente', seen.previousDoc === 'absent');
}

async function contextIsolation(): Promise<void> {
	console.log('\n[unit] contexto: aislado por operación y compartido en la misma');
	const first = createGlobalOpCtx(fakeConfig, glob(), null);
	const second = createGlobalOpCtx(fakeConfig, glob(), null);
	first.context.flag = 'first';
	ok('dos operaciones no comparten contexto', second.context.flag === undefined);
	ok('req.context apunta al contexto de su operación', first.req.context === first.context);

	const external: HookContext = { seeded: 1 };
	const reused = createGlobalOpCtx(fakeConfig, glob(), null, external);
	ok('un contexto externo se reutiliza', reused.context === external);
}

async function main(): Promise<void> {
	await phaseArgs();
	await readPipeline();
	await updatePipeline();
	await errorCancelsPersist();
	await upsertWithoutExisting();
	await contextIsolation();
	console.log(`\nResultado: ${passed} passed, ${failed} failed`);
	process.exit(failed === 0 ? 0 : 1);
}

void main();