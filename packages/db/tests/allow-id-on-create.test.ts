import { describe, expect, it } from 'vitest';
import { mongoAdapter } from '../src/mongo';
import { postgresAdapter } from '../src/postgres';

/**
 * postgres-adapter R10 / mongodb-adapter R3.6 (`allowIDOnCreate`): la opción de
 * la factoría se fija como atributo del contrato `DatabaseAdapter` (patrón R1.3,
 * igual que `migrationDir`), y la Local API la consulta al crear para respetar
 * un `id` explícito en `data`.
 */
describe('allowIDOnCreate — cableado en adapters (R10/R3.6)', () => {
	it('postgresAdapter propaga allowIDOnCreate de sus opciones', () => {
		const adapter = postgresAdapter({
			pool: { connectionString: 'postgres://localhost:5432/flexicms_test' },
			allowIDOnCreate: true,
		});
		expect(adapter.allowIDOnCreate).toBe(true);
	});

	it('postgresAdapter sin allowIDOnCreate declara false (default: ignorar `id`)', () => {
		const adapter = postgresAdapter({ pool: { connectionString: 'postgres://localhost:5432/flexicms_test' } });
		expect(adapter.allowIDOnCreate).toBe(false);
	});

	it('mongoAdapter propaga allowIDOnCreate de sus opciones', () => {
		const adapter = mongoAdapter({ url: 'mongodb://127.0.0.1:27017', allowIDOnCreate: true });
		expect(adapter.allowIDOnCreate).toBe(true);
	});

	it('mongoAdapter sin allowIDOnCreate declara false', () => {
		const adapter = mongoAdapter({ url: 'mongodb://127.0.0.1:27017' });
		expect(adapter.allowIDOnCreate).toBe(false);
	});
});
