import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
	parseCLIArgs,
	runGenerateTypesCommand,
	runMigrateCLI,
	type CLIIO,
} from '../src/index';
import type { DatabaseAdapter, FlexiCmsConfig } from '@flexicms/core/flexi/types';

/** Adapter que falla en cualquier acceso: generate:types nunca debe usarlo. */
const noDB: DatabaseAdapter = new Proxy({}, {
	get: () => () => { throw new Error('generate:types no debe conectar a la BD'); },
}) as unknown as DatabaseAdapter;

const config = (overrides: Partial<FlexiCmsConfig> = {}): FlexiCmsConfig => ({
	name: 'cli-types',
	db: noDB,
	collections: [{ slug: 'posts', fields: [{ name: 'title', type: 'text', required: true }] }],
	...overrides,
});

function makeIO(): { io: CLIIO; printed: string[]; errors: string[] } {
	const printed: string[] = [];
	const errors: string[] = [];
	return {
		io: { print: (message) => printed.push(message), error: (message) => errors.push(message) },
		printed,
		errors,
	};
}

describe('flexicms generate:types — parser', () => {
	it('parsea --output y --no-declare', () => {
		const parsed = parseCLIArgs(['generate:types', '--output', 'custom/types.ts', '--no-declare']);
		expect(parsed.command).toBe('generate:types');
		expect(parsed.generateFlags.output).toBe('custom/types.ts');
		expect(parsed.generateFlags.declare).toBe(false);
		expect(() => parseCLIArgs(['generate:types', '--output'])).toThrow('requiere un valor');
	});
});

describe('flexicms generate:types — comando', () => {
	let dir: string;
	beforeEach(() => {
		dir = mkdtempSync(path.join(tmpdir(), 'flexicms-generate-types-'));
	});
	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	it('escribe flexicms-types.ts sin tocar el adapter', async () => {
		const { io, printed } = makeIO();
		const code = await runGenerateTypesCommand({ cwd: dir, config: config(), io });
		expect(code).toBe(0);
		const content = readFileSync(path.join(dir, 'flexicms-types.ts'), 'utf8');
		expect(content).toContain("declare module '@flexicms/core/flexi/types'");
		expect(content).toContain('export interface Posts');
		expect(printed.join('\n')).toContain('Tipos generados en');
	});

	it('respeta typescript.outputFile/declare y los flags del CLI', async () => {
		const { io } = makeIO();
		await runGenerateTypesCommand({
			cwd: dir,
			config: config({ typescript: { outputFile: 'types/custom.ts', declare: false } }),
			io,
		});
		const content = readFileSync(path.join(dir, 'types/custom.ts'), 'utf8');
		expect(content).not.toContain('declare module');
		await runMigrateCLI(['generate:types', '--output', 'types/other.ts'], {
			cwd: dir,
			config: config({ typescript: { outputFile: 'types/custom.ts' } }),
			io,
		});
		expect(readFileSync(path.join(dir, 'types/other.ts'), 'utf8')).toContain('declare module');
	});

	it('sin config en cwd falla con error claro y código 1', async () => {
		const { io, errors } = makeIO();
		const code = await runMigrateCLI(['generate:types'], { cwd: dir, io });
		expect(code).toBe(1);
		expect(errors[0]).toMatch(/No se encontró flexicms\.config/);
	});
});
