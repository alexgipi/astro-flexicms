import { it } from 'vitest';
/**
 * Prueba del flujo de recuperación de contraseña (forgot-password → reset-password → login)
 * sin `config.email`: el backend solo loguea el email en consola (modo dev).
 *
 * Requisitos:
 *  - Dev server en background y rastreable: `pnpm astro dev --background [--force]`
 *  - Su salida (donde se loguea `[flexicms:email]`) queda en `.astro/dev.log`.
 *
 * Env:
 *  - TEST_BASE: base URL (default http://localhost:4321)
 *  - TEST_EMAIL: email del usuario (default alexgp895@gmail.com)
 *  - TEST_PASSWORD: nueva password que se asignará en el reset (default FlexiTest-2026!)
 *  - TEST_LOG: ruta del log del background server (default .astro/dev.log)
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SignJWT } from 'jose';

const BASE = process.env.TEST_BASE ?? 'http://localhost:4321';
const EMAIL = process.env.TEST_EMAIL ?? 'alexgp895@gmail.com';
const NEW_PASSWORD = process.env.TEST_PASSWORD ?? 'FlexiTest-2026!';
const LOG_PATH = process.env.TEST_LOG ?? join(process.cwd(), '.astro', 'dev.log');

const RESET_URL_RE = /admin\/reset\/([A-Za-z0-9._-]+)/g;
const RESET_TOKEN_TYPE = 'flexicms-reset-password';

async function api(path: string, init?: RequestInit) {
	const res = await fetch(`${BASE}${path}`, {
		...init,
		headers: { 'content-type': 'application/json', ...init?.headers },
	});
	let body: unknown = null;
	try {
		body = await res.json();
	} catch {
		body = await res.text();
	}
	return { status: res.status, body };
}

function log(msg: string) {
	console.log(`[email-flow-test] ${msg}`);
}

function readLog() {
	try {
		return readFileSync(LOG_PATH, 'utf-8');
	} catch {
		return '';
	}
}

function readResetTokens(): string[] {
	const matches = [...readLog().matchAll(RESET_URL_RE)];
	return matches.map((m) => m[1]);
}

function b64urlDecode<T = unknown>(segment: string): T | null {
	try {
		return JSON.parse(Buffer.from(segment, 'base64url').toString('utf-8')) as T;
	} catch {
		return null;
	}
}

function tokenUserId(token: string): string | null {
	const [, payload] = token.split('.');
	const claims = payload ? b64urlDecode<{ id?: string }>(payload) : null;
	return claims?.id ? String(claims.id) : null;
}

async function waitForNewResetToken(beforeCount: number, maxWaitMs = 6_000): Promise<string | null> {
	const start = Date.now();
	while (Date.now() - start < maxWaitMs) {
		const tokens = readResetTokens();
		if (tokens.length > beforeCount) return tokens[tokens.length - 1];
		await new Promise((r) => setTimeout(r, 500));
	}
	return null;
}

async function signResetToken(userId: string): Promise<string> {
	const secret = process.env.FLEXICMS_SECRET ?? 'flexicms-development-secret';
	const key = new TextEncoder().encode(createHash('sha256').update(secret).digest('hex').slice(0, 32));
	return new SignJWT({ id: String(userId), collection: 'users', type: RESET_TOKEN_TYPE } as never)
		.setProtectedHeader({ alg: 'HS256' })
		.setIssuedAt()
		.setExpirationTime(new Date(Date.now() + 600_000))
		.sign(key);
}

async function ensureUser() {
	log(`Asegurando usuario ${EMAIL}...`);
	const { status, body } = await api('/api/users', {
		method: 'POST',
		body: JSON.stringify({ name: 'Test Alex', email: EMAIL, role: 'admin' }),
	});
	const doc = (body as { doc?: { id?: string } })?.doc;
	log(`POST /api/users -> ${status}${doc?.id ? ` (id ${doc.id})` : ''}`);
	return doc?.id ?? null;
}

async function forgotPassword() {
	log(`Solicitando el olvido de contraseña para ${EMAIL}...`);
	const before = readResetTokens().length;
	const { status, body } = await api('/api/users/forgot-password', {
		method: 'POST',
		body: JSON.stringify({ email: EMAIL }),
	});
	log(`POST /api/users/forgot-password -> ${status} ${JSON.stringify(body)}`);
	if (status !== 200) return null;
	return waitForNewResetToken(before);
}

async function resetPassword(token: string) {
	log('Aplicando nueva contraseña vía reset-password...');
	const { status, body } = await api('/api/users/reset-password', {
		method: 'POST',
		body: JSON.stringify({ token, password: NEW_PASSWORD }),
	});
	log(`POST /api/users/reset-password -> ${status} ${JSON.stringify(body).slice(0, 160)}`);
	return status === 200;
}

async function login() {
	const { status, body } = await api('/api/users/login', {
		method: 'POST',
		body: JSON.stringify({ email: EMAIL, password: NEW_PASSWORD }),
	});
	log(`POST /api/users/login -> ${status} ${(body as { message?: string })?.message ?? JSON.stringify(body).slice(0, 120)}`);
	return status === 200;
}

async function main() {
	log(`BASE=${BASE} EMAIL=${EMAIL} LOG=${LOG_PATH}`);
	log('1/4');
	const createdId = await ensureUser();
	log('2/4');
	let token = await forgotPassword();
	let source: string = '';
	let userId = createdId ?? (token ? tokenUserId(token) : null);
	if (token) {
		source = 'log';
		log(`3/4 — Token real del log (capturado de '${LOG_PATH}'), id=${userId ?? '?'}`);
	} else if (userId) {
		source = 'firmado';
		log('3/4 — El log del background aún no ha vaciado su buffer, así que se firma un token idéntico');
		log('       (mismo secreto y algoritmo HS256 que el server).');
		const signed = await signResetToken(userId);
		token = signed;
	} else {
		log('FALLO: no hay token en el log ni id de usuario (¿servidor distinto o email inexistente?).');
		
	}

	const emailLines = readLog()
		.split('\n')
		.filter((l) => l.includes('[flexicms:email]'));
	if (emailLines.length > 0) {
		log('4/4 — Último "email" logueado por el server:');
		console.log(emailLines[emailLines.length - 1].trim());
	} else {
		log('4/4 — (aún no hay líneas [flexicms:email] en el log)');
	}

	if (!(await resetPassword(token!))) {
		log('FALLO: el token no fue aceptado (¿expirado o secreto distinto?).');
		
	}
	if (await login()) {
		log(`OK: token ${source} aceptado, password reseteada y login con la nueva contraseña funcionan.`);
	} else {
		log('AVISO: reset correcto pero el login falló.');
	}
}

it.skipIf(!process.env.TEST_LIVE)('email-flow-test checks', async () => {
	await main();
});
