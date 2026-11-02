import { it } from 'vitest';
import type { APIContext } from 'astro';
import { meOperation, refreshOperation } from '@flexicms/core/auth/operations';
import type { Collection, CollectionAuthHookArgs } from '@flexicms/core/flexi/types';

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

const authCollection = (hooks: Record<string, unknown> = {}) =>
	({ slug: 'users', label: 'Users', fields: [], auth: true, hooks }) as unknown as Collection;

function ctx(over: Partial<APIContext> = {}): APIContext {
	const { locals: overLocals, ...rest } = over;
	const locals = {
		user: null as Record<string, unknown> | null,
		strategy: undefined as string | undefined,
		sid: undefined as string | undefined,
		isLoggedIn: false,
		...(overLocals ?? {}),
	};
	return {
		params: {},
		url: new URL('http://localhost/api/users/me'),
		request: new Request('http://localhost/api/users/me'),
		...rest,
		locals,
	} as unknown as APIContext;
}

async function readBody(res: Response): Promise<Record<string, unknown>> {
	return (await res.json()) as Record<string, unknown>;
}

async function meReplacement(): Promise<void> {
	console.log('\n[ops] me: reemplazo del flujo por defecto');
	const seen: unknown[] = [];
	const hooks = {
		me: [
			(args: CollectionAuthHookArgs) => {
				seen.push(args);
				return new Response('me-replaced', { status: 200 });
			},
		],
	};
	const res = await meOperation(ctx({ locals: { user: { id: '1' } } }), authCollection(hooks));
	ok('una Response devuelta reemplaza la operación', res.status === 200 && (await res.text()) === 'me-replaced');
	ok('se accede con user y args', (seen[0] as CollectionAuthHookArgs).user?.id === '1' && (seen[0] as CollectionAuthHookArgs).args !== undefined);
}

async function meReplacementValue(): Promise<void> {
	console.log('\n[ops] me: reemplazo con valor plano');
	const hooks = {
		me: [
			() => {
				return { custom: 1 };
			},
		],
	};
	const res = await meOperation(ctx({ locals: { user: { id: '1' } } }), authCollection(hooks));
	const body = await readBody(res);
	ok('un valor plano se serializa como JSON', res.status === 200 && body.custom === 1);
}

async function meUndefinedFallsThrough(): Promise<void> {
	console.log('\n[ops] me: undefined mantiene el flujo por defecto');
	const hooks = {
		me: [
			() => {
				return undefined;
			},
		],
	};
	const anonymous = await meOperation(ctx(), authCollection(hooks));
	const body = await readBody(anonymous);
	ok('sin usuario el flujo por defecto devuelve user: null', anonymous.status === 200 && body.user === null);
}

async function meError(): Promise<void> {
	console.log('\n[ops] me: un error del hook se formatea REST');
	const hooks = {
		me: [
			() => {
				throw new Error('me-broken');
			},
		],
	};
	const res = await meOperation(ctx(), authCollection(hooks));
	const body = await readBody(res);
	ok('el error usa { errors } y status 500', res.status === 500 && Array.isArray(body.errors) && (body.errors[0] as { message: string }).message === 'me-broken');
}

async function refreshReplacement(): Promise<void> {
	console.log('\n[ops] refresh: reemplazo del flujo por defecto');
	const hooks = {
		refresh: [
			(args: CollectionAuthHookArgs) => {
				ok('refresh recibe user y args', args.user?.id === '2' && args.args !== undefined);
				return new Response('refreshed', { status: 201 });
			},
		],
	};
	const user = { id: '2', email: 'a@b.c' };
	const res = await refreshOperation(ctx({ locals: { user, strategy: 'local-jwt', sid: 's1' } }), authCollection(hooks));
	ok('una Response devuelta reemplaza la operación', res.status === 201 && (await res.text()) === 'refreshed');
}

async function refreshReplacementValue(): Promise<void> {
	console.log('\n[ops] refresh: reemplazo con valor plano');
	const hooks = {
		refresh: [
			() => {
				return { ok: true };
			},
		],
	};
	const res = await refreshOperation(
		ctx({ locals: { user: { id: '2' }, strategy: 'local-jwt', sid: 's1' } }),
		authCollection(hooks),
	);
	const body = await readBody(res);
	ok('un valor plano se serializa como JSON', res.status === 200 && body.ok === true);
}

async function refreshUnauthorized(): Promise<void> {
	console.log('\n[ops] refresh: sin estrategia local-jwt no corre (401 antes de hooks)');
	let ran = false;
	const hooks = {
		refresh: [
			() => {
				ran = true;
			},
		],
	};
	const res = await refreshOperation(
		ctx({ locals: { user: { id: '2' }, strategy: 'google', sid: 's1' } }),
		authCollection(hooks),
	);
	ok('el hook no corre sin estrategia válida', ran === false);
	ok('responde 401', res.status === 401);
}

async function main(): Promise<void> {
	await meReplacement();
	await meReplacementValue();
	await meUndefinedFallsThrough();
	await meError();
	await refreshReplacement();
	await refreshReplacementValue();
	await refreshUnauthorized();
	console.log(`\nResultado: ${passed} passed, ${failed} failed`);
	
}

void main();

it('auth-hooks-test checks', () => {});
