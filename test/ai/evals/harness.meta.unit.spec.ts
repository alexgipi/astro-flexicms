import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { defineScenario } from './harness/types';
import {
	createEvalFixture,
	evalFixtureBackendLabel,
	evalFixtureConfig,
	seedBaseCatalog,
	templateEvalFixtureConfig,
} from './harness/fixture';
import { MemoryDatabase } from '../../__helpers/memory-db';
import { productTools } from '../../../templates/basic/src/ai/tools';
import { PRODUCT_FLOW_INSTRUCTIONS } from '../../../templates/basic/src/ai/product-flow-instructions';
import { runDeterministicScenario } from './harness/runner';
import { LIVE_MODEL_DEFAULT, liveEvalEnabled, liveModelId } from './harness/live-runner';
import { deterministicScenarios, evalScenarios, liveOnlyScenarios } from './scenarios';

/**
 * Meta-tests del propio harness (spec `specs/ai/evals/` R5.1): smoke del
 * runner determinista con un escenario mínimo, idempotencia de los seeds (dos
 * corridas consecutivas sin drift), skip del nivel live sin
 * `AI_GATEWAY_API_KEY` y coherencia del registro de escenarios.
 *
 * La paridad core/template (R5.1) se cierra en la Fase 5 con los golden flows
 * de producto junto a las suites del template.
 */

const smokeScenario = defineScenario({
	name: 'meta-smoke',
	description: 'Escenario mínimo para verificar el runner determinista.',
	turns: ['Crea el tag smoke'],
	approvals: 'approve',
	script: [
		{ toolCalls: [{ toolName: 'content_create', input: { collection: 'tags', data: { name: 'smoke', slug: 'smoke' } } }] },
		{ text: 'He creado el tag smoke.' },
	],
	assertState: async ({ flexicms }) => {
		const tags = await flexicms.find({
			collection: 'tags',
			where: { name: { equals: 'smoke' } },
			limit: 10,
			depth: 0,
		});
		expect(tags.docs.length).toBe(1);
	},
});

describe('meta-tests del harness de evals (specs/ai/evals R5.1)', () => {
	it('smoke: el runner determinista ejecuta un escenario mínimo de extremo a extremo', async () => {
		const result = await runDeterministicScenario(smokeScenario);
		expect(result.status).toBe('pass');
		expect(result.toolCallCount).toBe(1);
		expect(result.transcript?.toolCalls[0]?.toolName).toBe('content_create');
		expect(result.transcript?.toolCalls[0]?.approved).toBe(true);
	});

	it('idempotencia de seeds: dos corridas consecutivas no producen drift', async () => {
		const fixture = await createEvalFixture();
		const ctx = { flexicms: fixture.flexicms, user: fixture.user };
		const first = await seedBaseCatalog(ctx);
		const second = await seedBaseCatalog(ctx);
		// Mismos documentos reutilizados (find-before-create), no duplicados.
		for (const key of Object.keys(first)) {
			expect(String(second[key])).toBe(String(first[key]));
		}
		const counts = await Promise.all(
			['categories', 'tags', 'variantTypes', 'variantOptions', 'products'].map(async (slug) => {
				const result = await fixture.flexicms.find({ collection: slug, limit: 100, depth: 0 });
				return [slug, result.docs.length] as const;
			}),
		);
		const expectedCounts: Record<string, number> = {
			categories: 2,
			tags: 1,
			variantTypes: 1,
			variantOptions: 3,
			products: 1,
		};
		for (const [slug, count] of counts) {
			expect(count, `colección ${slug}`).toBe(expectedCounts[slug]);
		}
	});

	it('nivel live: sin AI_GATEWAY_API_KEY la suite se salta (patrón live-test)', () => {
		const previous = process.env.AI_GATEWAY_API_KEY;
		delete process.env.AI_GATEWAY_API_KEY;
		try {
			const status = liveEvalEnabled();
			expect(status.enabled).toBe(false);
			expect(status.reason).toContain('AI_GATEWAY_API_KEY');
		} finally {
			if (previous !== undefined) process.env.AI_GATEWAY_API_KEY = previous;
		}
	});

	it('nivel live: usa el modelo de AI Gateway alineado con el template (AI_GATEWAY_MODEL opcional)', () => {
		const previousModel = process.env.AI_GATEWAY_MODEL;
		delete process.env.AI_GATEWAY_MODEL;
		try {
			expect(LIVE_MODEL_DEFAULT).toBe('deepseek/deepseek-v4.1-flash-1214');
			expect(liveModelId()).toBe(LIVE_MODEL_DEFAULT);
			process.env.AI_GATEWAY_MODEL = 'proveedor/modelo-experimento';
			expect(liveModelId()).toBe('proveedor/modelo-experimento');
		} finally {
			if (previousModel !== undefined) process.env.AI_GATEWAY_MODEL = previousModel;
			else delete process.env.AI_GATEWAY_MODEL;
		}
	});

	it('nivel live: backend memory por defecto y PostgreSQL real opt-in con EVAL_DATABASE_URL', () => {
		const previous = process.env.EVAL_DATABASE_URL;
		delete process.env.EVAL_DATABASE_URL;
		try {
			expect(evalFixtureBackendLabel()).toBe('memory');
			process.env.EVAL_DATABASE_URL = 'postgres://user:pass@127.0.0.1:5432/flexicms_evals';
			expect(evalFixtureBackendLabel()).toBe('postgres');
		} finally {
			if (previous !== undefined) process.env.EVAL_DATABASE_URL = previous;
			else delete process.env.EVAL_DATABASE_URL;
		}
	});

	it('paridad del template: contentTools habilita delete para el flujo de borrado de variantes', () => {
		const source = readFileSync(
			new URL('../../../templates/basic/flexicms.config.ts', import.meta.url),
			'utf8',
		).replace(/^\s*\/\/.*$/gm, '');
		const contentTools = source.match(/contentTools:\s*\{[\s\S]*?\}/)?.[0] ?? '';
		expect(contentTools).toMatch(/\bdelete:\s*true\b/);
		expect(contentTools).toMatch(/\bwrite:\s*true\b/);
	});

	it('paridad core/template: fixture template con colecciones canónicas y golden flows con recipes/guion del template', () => {
		const core = evalFixtureConfig();
		const coreSlugs = (core.collections ?? []).map((collection) => collection.slug);
		expect(coreSlugs).toEqual(expect.arrayContaining(['categories', 'tags', 'posts', 'products', 'variants']));

		const template = templateEvalFixtureConfig(new MemoryDatabase());
		const templateSlugs = (template.collections ?? []).map((collection) => collection.slug);
		expect(templateSlugs).toEqual(
			expect.arrayContaining([
				'product_categories',
				'products',
				'variants',
				'variantTypes',
				'variantOptions',
			]),
		);
		const templateProducts = (template.collections ?? []).find((entry) => entry.slug === 'products');
		expect(templateProducts?.versions).toBeDefined();
		const templateVariants = (template.collections ?? []).find((entry) => entry.slug === 'variants');
		expect(templateVariants?.hooks?.beforeValidate?.length ?? 0).toBeGreaterThan(0);
		const categories = (template.collections ?? []).find((entry) => entry.slug === 'product_categories');
		expect((categories?.admin as { tree?: unknown } | undefined)?.tree).toMatchObject({
			parentField: 'parent',
		});

		const golden = evalScenarios.filter((scenario) => scenario.name.startsWith('golden-'));
		expect(golden.map((scenario) => scenario.name).sort()).toEqual([
			'golden-add-option-to-type',
			'golden-assign-categories-ancestors',
			'golden-delete-variant-no-stock',
			'golden-product-with-variants',
		]);
		for (const scenario of golden) {
			expect(scenario.fixture, scenario.name).toBe('template');
			expect(scenario.tools, scenario.name).toBe(productTools);
			expect(scenario.instructions, scenario.name).toContain(PRODUCT_FLOW_INSTRUCTIONS);
			expect(scenario.script, scenario.name).toBeUndefined();
		}
		const coreScenarios = evalScenarios.filter((scenario) => !scenario.name.startsWith('golden-'));
		for (const scenario of coreScenarios) {
			expect(scenario.fixture, scenario.name).toBeUndefined();
		}
	});

	it('registro de escenarios: nombres únicos y partición determinista/live coherente', () => {
		const names = evalScenarios.map((scenario) => scenario.name);
		expect(new Set(names).size).toBe(names.length);
		// Partición completa: cada escenario es determinista (script) o live-only
		// (baseline documentada), y la suma cubre el registro entero.
		expect(deterministicScenarios().length + liveOnlyScenarios().length).toBe(evalScenarios.length);
		for (const scenario of liveOnlyScenarios()) {
			expect(scenario.script).toBeUndefined();
			expect(scenario.description).toContain('live-only');
		}
		for (const scenario of deterministicScenarios()) {
			expect(scenario.script).toBeDefined();
		}
	});
});
