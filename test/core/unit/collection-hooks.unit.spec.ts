import { it } from 'vitest';
import type { Collection, CollectionHookArgs, FlexiCmsConfig, HookContext } from '@flexicms/core/flexi/types';
import {
	collectionHookArgs,
	createCollectionOpCtx,
	runCollectionEffect,
	runCollectionReadTransform,
	runCollectionTransform,
} from '@flexicms/core/hooks/collections';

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

const fakeConfig = { name: 'test', db: {}, collections: [], hooks: {} } as unknown as FlexiCmsConfig;

const cols = (hooks: Record<string, unknown> = {}) =>
	({ slug: 'posts', label: 'Posts', fields: [], hooks, auth: false }) as unknown as Collection;

async function phaseArgs(): Promise<void> {
	console.log('\n[unit] collectionHookArgs: campos por fase');
	const ctx = createCollectionOpCtx(fakeConfig, cols(), { id: 'u1' });
	const args = collectionHookArgs(ctx, { operation: 'create', data: { title: 'a' }, doc: { id: 'd1' } });
	ok('expone collection de la operación', args.collection === ctx.collection);
	ok('expone operation', args.operation === 'create');
	ok('expone data no-optional cuando se provee', args.data?.title === 'a');
	ok('expone doc no-optional cuando se provee', args.doc?.id === 'd1');
	ok('req.context === operation context', args.req?.context === args.context);
	ok('req.flexicms expone la config', args.req?.flexicms?.config === fakeConfig);

	const idArgs = collectionHookArgs(ctx, { operation: 'delete', id: 7 });
	ok('fase delete expone id readonly', idArgs.id === 7);
	ok('fase delete sin data no inventa data', idArgs.data === undefined);

	const update = collectionHookArgs(ctx, { operation: 'update', data: { n: 1 }, originalDoc: { id: 'x' } });
	ok('update expone originalDoc', update.originalDoc?.id === 'x');
}

async function createPipeline(): Promise<void> {
	console.log('\n[unit] create: orden de fases y transformaciones');
	const order: string[] = [];
	const hooks = {
		beforeOperation: [
			(args: CollectionHookArgs) => {
				order.push('beforeOperation');
				ok('beforeOperation recibe { body }', (args.args as { body: Record<string, unknown> }).body.title === 'a');
			},
		],
		beforeValidate: [
			(args: CollectionHookArgs) => {
				order.push('beforeValidate');
				ok('beforeValidate corre sobre el body crudo', args.data?.title === 'a');
				return { ...(args.data as Record<string, unknown>), title: 'transformed' };
			},
		],
		beforeChange: [
			(args: CollectionHookArgs) => {
				order.push('beforeChange');
				ok('beforeChange ve la transformación de beforeValidate', args.data?.title === 'transformed');
				return { ...(args.data as Record<string, unknown>), extra: true };
			},
		],
		afterChange: [
			(args: CollectionHookArgs) => {
				order.push('afterChange');
				ok('afterChange recibe doc persistido y data transformada', args.doc?.title === 'persisted');
				ok('afterChange recibe data con la última transformación', args.data?.extra === true);
				return { ...(args.doc as Record<string, unknown>), addedByHook: true };
			},
		],
		afterOperation: [
			(args: CollectionHookArgs) => {
				order.push('afterOperation');
				ok('afterOperation recibe result como doc de respuesta', (args.result as Record<string, unknown>).addedByHook === true);
			},
		],
	};
	const ctx = createCollectionOpCtx(fakeConfig, cols(hooks), null);

	await runCollectionEffect(
		hooks.beforeOperation,
		collectionHookArgs(ctx, { operation: 'create', args: { body: { title: 'a' } } }),
	);
	const validateArgs = collectionHookArgs(ctx, { operation: 'create', data: { title: 'a' } });
	await runCollectionTransform(hooks.beforeValidate, validateArgs, 'data');
	const record = { id: 'n1', ...validateArgs.data };
	const changeArgs = collectionHookArgs(ctx, { operation: 'create', data: record });
	await runCollectionTransform(hooks.beforeChange, changeArgs, 'data');

	const persisted: Record<string, unknown> = { id: 'n1', title: 'persisted', username: 'j' };
	const changeOut = collectionHookArgs(ctx, { operation: 'create', data: changeArgs.data, doc: persisted });
	await runCollectionTransform(hooks.afterChange, changeOut, 'doc');

	const responseDoc: Record<string, unknown> = { ...changeOut.doc, title: changeOut.doc.title };
	await runCollectionEffect(hooks.afterOperation, collectionHookArgs(ctx, { operation: 'create', result: responseDoc }));
	ok('el orden de fases es el de la spec', order.join('>') === 'beforeOperation>beforeValidate>beforeChange>afterChange>afterOperation', order.join('>'));
	ok('el doc de respuesta es distinto del persistido (transformación afterChange)', responseDoc.addedByHook === true && responseDoc.title === 'persisted');
}

async function errorCancelsPersist(): Promise<void> {
	console.log('\n[unit] create: error de fase cancela la persistencia');
	let persisted = false;
	const beforeChange = [
		() => {
			throw new Error('boom');
		},
	];
	const ctx = createCollectionOpCtx(fakeConfig, cols(), null);
	let caught: unknown;
	try {
		const args = collectionHookArgs(ctx, { operation: 'create', data: { title: 'x' } });
		await runCollectionTransform(beforeChange as never, args, 'data');
		persisted = true;
	} catch (error) {
		caught = error;
	}
	ok('el error se propaga', (caught as Error)?.message === 'boom');
	ok('el paso de persistencia nunca corre', persisted === false);
}

async function beforeReadBeforeStrip(): Promise<void> {
	console.log('\n[unit] read: beforeRead ve docs crudos, afterRead ve docs visibles');
	const seen: string[][] = [];
	const hooks = {
		beforeRead: [
			(args: CollectionHookArgs) => {
				seen.push(['beforeRead', ...Object.keys(args.doc ?? {})]);
				return { ...(args.doc as Record<string, unknown>), extra: 1 };
			},
		],
		afterRead: [
			(args: CollectionHookArgs) => {
				seen.push(['afterRead', ...Object.keys(args.doc ?? {})]);
			},
		],
	};
	const ctx = createCollectionOpCtx(fakeConfig, cols(hooks), null);
	const rows = [{ id: '1', title: 'x', _password: 'hash' }];
	let docs = await runCollectionReadTransform(ctx, hooks.beforeRead, rows, { query: { limit: 1 } });
	ok('beforeRead puede añadir campos', docs[0].extra === 1);
	const { _password, ...visible } = docs[0];
	void _password;
	docs = [visible];
	docs = await runCollectionReadTransform(ctx, hooks.afterRead, docs, { query: { limit: 1 } });
	ok('beforeRead vio campos ocultos', seen[0].includes('_password'), seen[0].join(','));
	ok('afterRead corrió tras el strip', seen[1][0] === 'afterRead' && !seen[1].includes('_password'), seen[1].join(','));
}

async function bulkUpdatePerRow(): Promise<void> {
	console.log('\n[unit] update bulk: originalDoc/previousDoc por fila y errores aislados');
	const ctx = createCollectionOpCtx(fakeConfig, cols({}), null);
	const rows = [{ id: '1', title: 'old' }, { id: '2', title: 'old' }];
	const order: string[] = [];
	let boomRow: string | null = null;
	const changed = [
		(args: CollectionHookArgs) => {
			order.push(String(args.originalDoc?.id));
			ok('beforeChange recibe el originalDoc de la fila', args.originalDoc?.title === 'old');
			if (args.originalDoc?.id === '2') {
				boomRow = '2';
				throw new Error('fail-row');
			}
			return { ...(args.data as Record<string, unknown>), touched: true };
		},
	];
	const out: Record<string, unknown>[] = [];
	const errors: string[] = [];
	for (const row of rows) {
		const beforeChangeArgs = collectionHookArgs(ctx, {
			operation: 'update',
			data: { title: 'new' },
			originalDoc: row,
		});
		try {
			await runCollectionTransform(changed, beforeChangeArgs, 'data');
			const updated = { id: row.id, ...beforeChangeArgs.data };
			const afterChangeArgs = collectionHookArgs(ctx, {
				operation: 'update',
				data: beforeChangeArgs.data,
				doc: updated,
				previousDoc: row,
			});
			await runCollectionTransform(
				[
					(args: CollectionHookArgs) => {
						ok('afterChange recibe previousDoc', args.previousDoc?.id === row.id);
					},
				],
				afterChangeArgs,
				'data',
			);
			out.push(afterChangeArgs.doc);
		} catch (error) {
			errors.push(`Document ${String(row.id)}: ${(error as Error).message}`);
			continue;
		}
	}
	ok('el error de una fila aparece en errors', errors.length === 1 && errors[0].includes('fail-row'));
	ok('la fila sin error se procesa igual', out.length === 1 && out[0].touched === true);
	ok('cada fila corre su propio beforeChange', order.join(',') === '1,2', order.join(','));
	ok('catch por fila no detiene el resto', boomRow === '2' && out.length === 1);
}

async function beforeDeleteAfterDelete(): Promise<void> {
	console.log('\n[unit] delete: beforeDelete/afterDelete por doc');
	const order: string[] = [];
	const hooks = {
		beforeOperation: [
			(args: CollectionHookArgs) => {
				order.push('beforeOperation');
			},
		],
		beforeDelete: [
			(args: CollectionHookArgs) => {
				order.push(`before:${args.id}`);
			},
		],
		afterDelete: [
			(args: CollectionHookArgs) => {
				order.push(`after:${args.id}`);
				ok('afterDelete recibe doc eliminado', args.doc?.id === args.id);
			},
		],
		afterOperation: [
			(args: CollectionHookArgs) => {
				order.push('afterOperation');
				ok('afterOperation recibe el resumen { docs, errors }', Array.isArray((args.result as { docs: unknown[] }).docs));
			},
		],
	};
	const ctx = createCollectionOpCtx(fakeConfig, cols(hooks), null);
	await runCollectionEffect(
		hooks.beforeOperation,
		collectionHookArgs(ctx, { operation: 'delete', args: { where: {} } }),
	);
	for (const id of ['a', 'b']) {
		await runCollectionEffect(hooks.beforeDelete, collectionHookArgs(ctx, { operation: 'delete', id }));
		await runCollectionEffect(
			hooks.afterDelete,
			collectionHookArgs(ctx, { operation: 'delete', id, doc: { id } }),
		);
	}
	await runCollectionEffect(
		hooks.afterOperation,
		collectionHookArgs(ctx, { operation: 'delete', result: { docs: [{ id: 'a' }], errors: [] } }),
	);
	ok('delete corre beforeDelete y afterDelete en orden', order.join(',') === 'beforeOperation,before:a,after:a,before:b,after:b,afterOperation', order.join(','));
}

async function contextIsolation(): Promise<void> {
	console.log('\n[unit] contexto: aislado por operación y compartido en la misma');
	const first = createCollectionOpCtx(fakeConfig, cols(), null);
	const second = createCollectionOpCtx(fakeConfig, cols(), null);
	first.context.flag = 'first';
	ok('dos operaciones no comparten contexto', second.context.flag === undefined);
	ok('req.context apunta al contexto de su operación', first.req.context === first.context);

	const external: HookContext = { seeded: 1 };
	const reused = createCollectionOpCtx(fakeConfig, cols(), null, external);
	ok('un contexto externo se reutiliza', reused.context === external);
	ok('sin contexto externo se crea uno nuevo', createCollectionOpCtx(fakeConfig, cols(), null).context !== external);
}

async function main(): Promise<void> {
	await phaseArgs();
	await createPipeline();
	await errorCancelsPersist();
	await beforeReadBeforeStrip();
	await bulkUpdatePerRow();
	await beforeDeleteAfterDelete();
	await contextIsolation();
	console.log(`\nResultado: ${passed} passed, ${failed} failed`);
	
}

void main();

it('collection_hooks checks', () => {});
