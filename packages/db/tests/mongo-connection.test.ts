import { afterEach, describe, expect, it, vi } from 'vitest';
import { MongoClient } from 'mongodb';
import { mongoAdapter } from '../src/mongo';

/**
 * mongodb-adapter F1/R1 — conexión: `url` canónico con validación de scheme +
 * URL parseable (error explícito al construir, no en la primera op), `uri`
 * alias deprecado con warn de migración, `connectOptions` passthrough del
 * driver y `client` inyectable para tests (esquiva la validación).
 */
describe('mongoAdapter — conexión y validación de URL (R1.1/R1.2)', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('rechaza una URL sin scheme de Mongo nombrando R1.1 y el valor recibido', () => {
		expect(() => mongoAdapter({ url: 'postgres://localhost:5432/x' })).toThrow(/mongodb-adapter R1\.1/);
		expect(() => mongoAdapter({ url: 'postgres://localhost:5432/x' })).toThrow(/postgres:\/\/localhost/);
	});

	it('rechaza una URL con scheme Mongo pero malformada', () => {
		// `mongodb://[::1` pasa el chequeo de scheme y falla al parsear.
		expect(() => mongoAdapter({ url: 'mongodb://[::1' })).toThrow(/URL de conexión malformada/);
	});

	it('sin url ni client no se construye: error explícito, no default silencioso', () => {
		expect(() => mongoAdapter({ dbName: 'x' })).toThrow(/falta la URL de conexión/);
		expect(() => mongoAdapter({})).toThrow(/falta la URL de conexión/);
	});

	it('acepta mongodb:// y mongodb+srv:// con connectOptions sin fallar', () => {
		expect(() => mongoAdapter({ url: 'mongodb://127.0.0.1:27017', connectOptions: { maxPoolSize: 7 } }))
			.not.toThrow();
		expect(() => mongoAdapter({ url: 'mongodb+srv://cluster0.example.mongodb.net', dbName: 'flexicms' }))
			.not.toThrow();
	});

	it('`uri` (deprecado) sigue funcionando y advierte una única vez', () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		expect(() => mongoAdapter({ uri: 'mongodb://127.0.0.1:27017' })).not.toThrow();
		expect(warn).toHaveBeenCalledTimes(1);
		expect(warn.mock.calls[0]?.[0]).toMatch(/'uri' está deprecada/);
	});

	it('`url` tiene precedencia sobre `uri` y no advierte', () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		expect(() =>
			mongoAdapter({ url: 'mongodb://127.0.0.1:27017', uri: 'mongodb+srv://otro.mongodb.net' }),
		).not.toThrow();
		expect(warn).not.toHaveBeenCalled();
	});

	it('el cliente inyectado (tests) esquiva la validación de URL', () => {
		const client = new MongoClient('mongodb://127.0.0.1:27017');
		expect(() => mongoAdapter({ client, dbName: 'flexicms-test' })).not.toThrow();
	});
});
