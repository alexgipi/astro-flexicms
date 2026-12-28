import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildTypescriptSchema, renderTypes } from '@flexicms/core/typescript';
import { validateConfig } from '@flexicms/core/flexi/config-helpers';
import { defineConfig } from '@flexicms/core/flexi';
import type { Collection, FlexiCmsConfig } from '@flexicms/core/flexi';
import { fixtureConfig, fixtureDb } from './fixtures/config';

const repoRoot = path.resolve(import.meta.dirname, '../..');
const fixtureFile = path.join(import.meta.dirname, 'fixtures/flexicms-types.ts');

const baseConfig = (overrides: Partial<FlexiCmsConfig> = {}): FlexiCmsConfig => ({
	name: 'types-test',
	db: fixtureDb,
	collections: [],
	...overrides,
});

describe('typescript/generating-types F1 — bloque `typescript` y validación', () => {
	it('acepta declare/outputFile/schema válidos en validateConfig', () => {
		const config = baseConfig({
			typescript: {
				declare: true,
				outputFile: 'custom/types.ts',
				schema: [({ jsonSchema }) => jsonSchema],
			},
		});
		expect(validateConfig(config)).toEqual([]);
	});

	it('rechaza declare no booleano, outputFile vacío y mutadores no función', () => {
		const errors = validateConfig(baseConfig({
			typescript: {
				declare: 'yes' as unknown as boolean,
				outputFile: '  ',
				schema: [null as unknown as () => void],
			},
		}));
		expect(errors).toEqual(expect.arrayContaining([
			expect.stringContaining('typescript.declare debe ser boolean'),
			expect.stringContaining('typescript.outputFile debe ser una ruta no vacía'),
			expect.stringContaining('typescript.schema[0] debe ser una función'),
		]));
		expect(validateConfig(baseConfig({ typescript: 'bad' as unknown as FlexiCmsConfig['typescript'] })))
			.toEqual(expect.arrayContaining([expect.stringContaining('typescript debe ser un objeto')]));
	});
});

describe('typescript/generating-types F2/F3/F8 — contenido generado', () => {
	it('cubre campos, auth, globals, drafts y jobs en el fixture completo', async () => {
		const { content } = await renderTypes(fixtureConfig, { cwd: repoRoot });
		for (const fragment of [
			"declare module '@flexicms/core/flexi/types'",
			'interface GeneratedTypes extends Config',
			'export interface Posts',
			'export interface Users',
			'export interface Settings',
			'export interface SendEmailTask',
			'export interface WorkflowNightly',
			'id: string;',
			'name: string;',
			'email: string;',
			'username: string;',
			'password?: string;',
			'author?: string | Users;',
			'tags?: ("alpha" | "beta")[];',
			'coords?: [number, number];',
			'meta?: SharedMeta;',
			'items?: {',
			'blocks?: PostsBlocksCopy[];',
			'rowField?: number;',
			'side?: SideTab;',
			'payload?: unknown;',
			'"draft" | "published"',
			'createdAt: string;',
		]) {
			expect(content, `falta "${fragment}"`).toContain(fragment);
		}
	});

	it('localized genera el mapa por locale (D2: persistencia JSONB)', async () => {
		const { content } = await renderTypes(fixtureConfig, { cwd: repoRoot });
		expect(content).toMatch(/title: \{\s*en\?: string;\s*es\?: string;\s*\}/);
	});

	it('keeps id type from the declared adapter (`serial` → number)', async () => {
		const config = baseConfig({
			db: { idType: 'serial' } as unknown as FlexiCmsConfig['db'],
			collections: [{ slug: 'events', fields: [{ name: 'name', type: 'text' }] }],
		});
		const { content } = await renderTypes(config, { cwd: repoRoot });
		expect(content).toContain('id: number;');
	});

	it('R10: task sin `interfaceName` usa el default `Task` + slug capitalizado', async () => {
		const config = baseConfig({
			jobs: {
				tasks: [{
					slug: 'send-ping',
					handler: async () => ({ output: {} }),
					inputSchema: [{ name: 'target', type: 'text', required: true }],
				}],
			},
		});
		const { content } = await renderTypes(config, { cwd: repoRoot });
		expect(content).toContain('export interface TaskSendPing');
		expect(content).toContain('target: string;');
	});

	it('`declare: false` produce un fichero portable sin statement de módulo', async () => {
		const { content } = await renderTypes(fixtureConfig, { cwd: repoRoot, declare: false });
		expect(content).not.toContain('declare module');
		expect(content).not.toContain("from '@flexicms/core/flexi/types'");
		expect(content).toContain('export interface Posts');
	});
});

describe('typescript/generating-types F2 — naming e idempotencia', () => {
	it('sanitiza slugs y avisa de colisiones de nombre', () => {
		const warnings: string[] = [];
		const collections: Collection[] = [
			{ slug: 'user-profile', fields: [] },
			{ slug: 'user_profile', fields: [] },
		];
		const { schema } = buildTypescriptSchema(baseConfig({ collections }), { warn: (w) => warnings.push(w) });
		expect(Object.keys(schema.definitions ?? {})).toEqual(['UserProfile', 'UserProfile2']);
		expect(warnings.join('\n')).toContain('Nombre de interfaz duplicado');
	});

	it('dos corridas producen el mismo fichero y coincide con el fixture commiteado', async () => {
		const first = await renderTypes(fixtureConfig, { cwd: repoRoot });
		const second = await renderTypes(fixtureConfig, { cwd: repoRoot });
		expect(second.content).toBe(first.content);
		expect(first.content).toBe(readFileSync(fixtureFile, 'utf8'));
		expect(first.content).not.toMatch(/\d{4}-\d{2}-\d{2}T/);
	});
});

describe('typescript/generating-types F4 — plugins y $ref externos', () => {
	it('R9 nivel 1: colección añadida por plugin aparece en los tipos', async () => {
		const config = defineConfig({
			name: 'plugin-types',
			db: fixtureDb,
			collections: [{ slug: 'users', fields: [] }],
			plugins: [(cfg) => ({
				...cfg,
				collections: [
					...cfg.collections,
					{
						slug: 'notes',
						fields: [
							{ name: 'author', type: 'relationship', relationTo: 'users' },
							{ name: 'content', type: 'textarea' },
						],
					},
				],
			})],
		});
		const { content } = await renderTypes(config, { cwd: repoRoot });
		expect(content).toContain('notes: Notes;');
		expect(content).toContain('export interface Notes');
		expect(content).toContain('author?: string | Users;');
		expect(content).toContain('content?: string;');
	});

	it('R9 nivel 2: el plugin inyecta mutadores en typescript.schema', async () => {
		const config = defineConfig({
			name: 'plugin-schema',
			db: fixtureDb,
			collections: [],
			plugins: [(cfg) => ({
				...cfg,
				typescript: {
					...cfg.typescript,
					schema: [
						...(cfg.typescript?.schema ?? []),
						({ jsonSchema }) => {
							jsonSchema.definitions = jsonSchema.definitions ?? {};
							jsonSchema.definitions.PluginOnly = { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] };
							return jsonSchema;
						},
					],
				},
			})],
		});
		const { content } = await renderTypes(config, { cwd: repoRoot });
		expect(content).toContain('export interface PluginOnly');
		expect(content).toContain('id: string;');
	});

	it('R6: resuelve $ref a ficheros JSON relativos al cwd sin embedder rutas', async () => {
		const dir = mkdtempSync(path.join(tmpdir(), 'flexicms-types-'));
		try {
			mkdirSync(path.join(dir, 'schemas'));
			writeFileSync(path.join(dir, 'schemas/external.json'), JSON.stringify({
				type: 'object',
				properties: { total: { type: 'number' } },
				required: ['total'],
			}));
			const config = baseConfig({
				collections: [{ slug: 'orders', fields: [{ name: 'name', type: 'text' }] }],
			});
			const { content } = await renderTypes(config, {
				cwd: dir,
				mutators: [({ jsonSchema }) => {
					(jsonSchema.definitions?.Orders?.properties as Record<string, unknown>).externalRef = { $ref: './schemas/external.json' };
					return jsonSchema;
				}],
			});
			expect(content).toContain('externalRef?: External;');
			expect(content).toContain('export interface External');
			expect(content).toContain('total: number;');
			expect(content).not.toContain(dir);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});
