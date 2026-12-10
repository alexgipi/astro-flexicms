import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { APIError, createFlexicms } from '@flexicms/core/local-api';
import type { FlexiCms } from '@flexicms/core/local-api';

import { MemoryDatabase } from '../__helpers/memory-db';
import { createLocalApiAppConfig, pageData } from './fixtures/app-config';

/**
 * postgres-adapter R10 (`allowIDOnCreate`, paridad `mongodb-adapter` R3.6):
 * con la opción del adapter habilitada, la Local API respeta el `id` recibido
 * en `data` al crear; sin ella se ignora y se genera uno nuevo.
 */

const makeFlexicms = (allowIDOnCreate: boolean): FlexiCms => {
	const db = new MemoryDatabase();
	db.allowIDOnCreate = allowIDOnCreate;
	return createFlexicms(createLocalApiAppConfig(db));
};

describe('local API: allowIDOnCreate (R10)', () => {
	it('con la opción habilitada respeta el `id` explícito en data', async () => {
		const flexicms = makeFlexicms(true);
		const id = `explicit-${randomUUID()}`;
		const page = (await flexicms.create({ collection: 'pages', data: pageData({ id, title: 'Fixed ID' }) })) as {
			id: string;
		};
		expect(page.id).toBe(id);
	});

	it('sin la opción ignora el `id` recibido y genera uno nuevo', async () => {
		const flexicms = makeFlexicms(false);
		const id = `ignored-${randomUUID()}`;
		const page = (await flexicms.create({ collection: 'pages', data: pageData({ id, title: 'Generated ID' }) })) as {
			id: string;
		};
		expect(page.id).not.toBe(id);
		// El generado es un UUID, no el valor recibido.
		expect(page.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
	});

	it('un `id` numérico también se respeta (idType serial)', async () => {
		const flexicms = makeFlexicms(true);
		const page = (await flexicms.create({ collection: 'pages', data: pageData({ id: 4242, title: 'Numeric ID' }) })) as {
			id: number | string;
		};
		expect(page.id).toBe(4242);
	});

	it('un `id` vacío falla con error explícito en lugar de persistirlo', async () => {
		const flexicms = makeFlexicms(true);
		await expect(flexicms.create({ collection: 'pages', data: pageData({ id: '', title: 'Bad ID' }) })).rejects.toThrow(
			/id` explícito debe ser un string no vacío o un número finito/,
		);
	});

	it('un `id` de tipo no válido falla con error explícito', async () => {
		const flexicms = makeFlexicms(true);
		await expect(
			flexicms.create({ collection: 'pages', data: pageData({ id: true, title: 'Boolean ID' }) }),
		).rejects.toThrow(APIError);
	});

	it('sin la opción, un `id` vacío no falla: se ignora y se genera uno', async () => {
		const flexicms = makeFlexicms(false);
		const page = (await flexicms.create({ collection: 'pages', data: pageData({ id: '', title: 'Ignored empty' }) })) as {
			id: string;
		};
		expect(page.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
	});
});
