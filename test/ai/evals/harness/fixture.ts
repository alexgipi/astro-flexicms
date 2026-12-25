import { randomUUID } from 'node:crypto';
import { createFlexicms, type FlexiCms } from '@flexicms/core/local-api';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
import type { DatabaseAdapter } from '@flexicms/db';
import { postgresAdapter } from '@flexicms/db/postgres';
import { Pool } from 'pg';
import { MemoryDatabase } from '../../../__helpers/memory-db';
import type { EvalFixtureUser, SeedContext } from './types';
import media from '../../../../templates/basic/src/collections/media';
import productCategories from '../../../../templates/basic/src/collections/product-categories';
import products from '../../../../templates/basic/src/collections/products';
import variantTypes from '../../../../templates/basic/src/collections/variant-types';
import variantOptions from '../../../../templates/basic/src/collections/variant-options';
import variants from '../../../../templates/basic/src/collections/variants';

/**
 * Instancia FlexiCMS efímera por escenario (decisión de `plan.md`): adapter
 * memory fixture (`test/__helpers/memory-db`), usuario fixture para evaluar
 * access con `overrideAccess: false` y seeds idempotentes vía Local API.
 *
 * La config refleja la estructura del template `basic` que el asistente evalúa
 * (productos con variantes via joins, tipos con opciones, categorías con
 * árbol), sin los hooks de negocio del template: el objeto evaluado son las
 * tools, no las recipes (→ `specs/ecommerce/ai-product-flows/`).
 */

export function evalFixtureConfig(): FlexiCmsConfig {
	return {
		name: 'flexicms-ai-evals',
		collections: [
			{
				slug: 'users',
				labels: { singular: 'User', plural: 'Users' },
				fields: [
					{ name: 'name', type: 'text' },
					{ name: 'email', type: 'text', unique: true },
				],
			},
			{
				slug: 'categories',
				labels: { singular: 'Category', plural: 'Categories' },
				admin: {
					useAsTitle: 'name',
					tree: { parentField: 'parent', field: 'name', sortField: 'name' },
				},
				defaultSort: 'name',
				fields: [
					{ name: 'name', type: 'text', required: true },
					{ name: 'parent', type: 'relationship', relationTo: 'categories' },
					{
						name: 'subcategories',
						type: 'join',
						collection: 'categories',
						on: 'parent',
						defaultLimit: 100,
						maxDepth: 1,
					},
				],
			},
			{
				slug: 'tags',
				labels: { singular: 'Tag', plural: 'Tags' },
				admin: { useAsTitle: 'name' },
				fields: [
					{ name: 'name', type: 'text', required: true },
					{ name: 'slug', type: 'text', unique: true },
				],
			},
			{
				slug: 'posts',
				labels: { singular: 'Post', plural: 'Posts' },
				admin: { useAsTitle: 'title' },
				fields: [
					{ name: 'title', type: 'text', required: true },
					{ name: 'slug', type: 'text', unique: true },
					{ name: 'category', type: 'relationship', relationTo: 'categories' },
					{ name: 'tags', type: 'relationship', relationTo: 'tags', hasMany: true },
				],
			},
			{
				slug: 'products',
				labels: { singular: 'Product', plural: 'Products' },
				admin: { useAsTitle: 'title' },
				versions: { drafts: true },
				fields: [
					{ name: 'title', type: 'text', required: true },
					{ name: 'slug', type: 'text', unique: true },
					{ name: 'enableVariants', type: 'checkbox', defaultValue: false },
					{
						name: 'categories',
						type: 'relationship',
						relationTo: 'categories',
						hasMany: true,
					},
					{
						name: 'variantTypes',
						type: 'relationship',
						relationTo: 'variantTypes',
						hasMany: true,
					},
					{
						name: 'variants',
						type: 'join',
						collection: 'variants',
						on: 'product',
						defaultLimit: 100,
						maxDepth: 1,
					},
				],
			},
			{
				slug: 'variantTypes',
				labels: { singular: 'Variant type', plural: 'Variant types' },
				admin: { useAsTitle: 'label' },
				fields: [
					{ name: 'label', type: 'text', required: true },
					{ name: 'name', type: 'text', required: true, unique: true },
					{
						name: 'options',
						type: 'join',
						collection: 'variantOptions',
						on: 'variantType',
						defaultLimit: 100,
						maxDepth: 2,
					},
				],
			},
			{
				slug: 'variantOptions',
				labels: { singular: 'Variant option', plural: 'Variant options' },
				admin: { useAsTitle: 'label' },
				fields: [
					{ name: 'label', type: 'text', required: true },
					{ name: 'value', type: 'text', required: true, unique: true },
					{ name: 'variantType', type: 'relationship', relationTo: 'variantTypes' },
				],
			},
			{
				slug: 'variants',
				labels: { singular: 'Variant', plural: 'Variants' },
				admin: { useAsTitle: 'title' },
				versions: { drafts: true },
				fields: [
					{ name: 'title', type: 'text' },
					{ name: 'sku', type: 'text', unique: true },
					{ name: 'product', type: 'relationship', relationTo: 'products' },
					{
						name: 'options',
						type: 'relationship',
						relationTo: 'variantOptions',
						hasMany: true,
					},
					{ name: 'inventory', type: 'number' },
				],
			},
		],
		globals: [
			{
				slug: 'site_settings',
				label: 'Site Settings',
				fields: [{ name: 'siteName', type: 'text' }],
			},
		],
	} as FlexiCmsConfig;
}

export type EvalFixtureKind = 'core' | 'template';

/**
 * Fixture `template` (golden flows de `specs/ecommerce/ai-product-flows/`):
 * colecciones canónicas y hooks reales de `templates/basic` (products,
 * variants, variantTypes, variantOptions, product_categories) para evaluar las
 * recipes app-level con la misma semántica que el Admin.
 */
export function templateEvalFixtureConfig(db: DatabaseAdapter): FlexiCmsConfig {
	return {
		name: 'flexicms-ai-evals-template',
		db,
		collections: [
			{
				slug: 'users',
				labels: { singular: 'User', plural: 'Users' },
				fields: [
					{ name: 'name', type: 'text' },
					{ name: 'email', type: 'text', unique: true },
				],
			},
			media,
			productCategories,
			products,
			variantTypes,
			variantOptions,
			variants,
		],
		globals: [],
	} as unknown as FlexiCmsConfig;
}

export function fixtureConfigFor(kind: EvalFixtureKind): FlexiCmsConfig {
	return kind === 'template' ? templateEvalFixtureConfig(new MemoryDatabase()) : evalFixtureConfig();
}

export type EvalFixtureBackend = 'memory' | 'postgres';

export interface EvalFixture {
	flexicms: FlexiCms;
	db: DatabaseAdapter;
	config: FlexiCmsConfig;
	user: EvalFixtureUser;
	kind: EvalFixtureKind;
	backend: EvalFixtureBackend;
	/** Limpieza del backend real (DROP de la base desechable); no-op en memory. */
	dispose?: () => Promise<void>;
}

/**
 * Backend real opcional para los live evals: con `EVAL_DATABASE_URL` cada
 * escenario usa una base PostgreSQL desechable (`flexicms_eval_<id>`, patrón
 * de `test/transactions/`/`test/migrations/`) que se elimina al terminar. Sin
 * la variable, el fixture sigue siendo `MemoryDatabase` (comportamiento
 * determinista por defecto y en CI).
 */
export function evalDatabaseUrl(): string | undefined {
	const url = process.env.EVAL_DATABASE_URL?.trim();
	return url && url.length > 0 ? url : undefined;
}

export function evalFixtureBackendLabel(): string {
	return evalDatabaseUrl() ? 'postgres' : 'memory';
}

const FIXTURE_USER_EMAIL = 'eval-admin@flexicms.test';

/**
 * Crea la instancia efímera del escenario con su usuario fixture. La
 * restauración post-escenario es trivial: la instancia se descarta entera
 * (decisión de `plan.md`, más simple y determinista que el borrado selectivo).
 * Con `EVAL_DATABASE_URL` el adapter es PostgreSQL real sobre una base
 * desechable por escenario; `dispose()` la elimina.
 */
export async function createEvalFixture(
	kind: EvalFixtureKind = 'core',
): Promise<EvalFixture> {
	const databaseUrl = evalDatabaseUrl();
	if (databaseUrl) return createPostgresEvalFixture(kind, databaseUrl);
	const db = new MemoryDatabase();
	const baseConfig = kind === 'template' ? templateEvalFixtureConfig(db) : evalFixtureConfig();
	const config = { ...baseConfig, db };
	const flexicms = createFlexicms(config);
	const user = await ensureFixtureUser(flexicms);
	return { flexicms, db, config, user, kind, backend: 'memory' };
}

async function createPostgresEvalFixture(
	kind: EvalFixtureKind,
	databaseUrl: string,
): Promise<EvalFixture> {
	const admin = new Pool({ connectionString: databaseUrl });
	const dbName = `flexicms_eval_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
	const base = new URL(databaseUrl);
	base.pathname = `/${dbName}`;
	await admin.query(`CREATE DATABASE "${dbName}"`);
	const dispose = async () => {
		// Margen de idle antes del DROP (mismo patrón que transactions/migrations).
		await new Promise((resolve) => setTimeout(resolve, 400));
		await admin.query(`DROP DATABASE IF EXISTS "${dbName}"`).catch(() => undefined);
		await admin.end().catch(() => undefined);
	};
	try {
		const adapter = postgresAdapter({
			pool: {
				connectionString: base.toString(),
				max: 8,
				idleTimeoutMillis: 300,
				allowExitOnIdle: true,
			},
			idType: 'uuid',
		});
		const baseConfig =
			kind === 'template' ? templateEvalFixtureConfig(adapter) : evalFixtureConfig();
		const config = { ...baseConfig, db: adapter };
		const flexicms = createFlexicms(config);
		const user = await ensureFixtureUser(flexicms);
		return {
			flexicms,
			db: adapter,
			config,
			user,
			kind,
			backend: 'postgres',
			dispose,
		};
	} catch (error) {
		await dispose();
		throw error;
	}
}

/** Usuario fixture idempotente: el sujeto de access de tools y asserts. */
export async function ensureFixtureUser(flexicms: FlexiCms): Promise<EvalFixtureUser> {
	const existing = await flexicms.find({
		collection: 'users',
		where: { email: { equals: FIXTURE_USER_EMAIL } },
		limit: 1,
		depth: 0,
	});
	const doc = (existing.docs[0] as EvalFixtureUser | undefined) ??
		((await flexicms.create({
			collection: 'users',
			data: { name: 'Eval Admin', email: FIXTURE_USER_EMAIL },
		})) as EvalFixtureUser);
	return { ...doc, collection: 'users' };
}

/**
 * Seed idempotente genérico (patrón "seed idempotente" de product-variations):
 * busca por `match` y reutiliza el documento existente; solo crea si no hay.
 * Dos corridas consecutivas no producen drift (meta-test R5.1).
 */
export async function seedDoc(
	flexicms: FlexiCms,
	collection: string,
	match: Record<string, unknown>,
	data: Record<string, unknown>,
): Promise<Record<string, unknown>> {
	const existing = await flexicms.find({
		collection,
		where: match as never,
		limit: 1,
		depth: 0,
	});
	if (existing.docs.length > 0) return existing.docs[0] as Record<string, unknown>;
	return (await flexicms.create({ collection, data: data as never })) as Record<string, unknown>;
}

/** Seed común del fixture: categorías jerárquicas, tags y catálogo de variantes. */
export async function seedBaseCatalog(ctx: SeedContext): Promise<Record<string, unknown>> {
	const { flexicms } = ctx;
	const ropa = await seedDoc(flexicms, 'categories', { name: { equals: 'Ropa' } }, { name: 'Ropa' });
	const camisetas = await seedDoc(
		flexicms,
		'categories',
		{ name: { equals: 'Camisetas' } },
		{ name: 'Camisetas', parent: ropa.id },
	);
	const tagCms = await seedDoc(
		flexicms,
		'tags',
		{ name: { equals: 'cms' } },
		{ name: 'cms', slug: 'cms' },
	);
	const talla = await seedDoc(
		flexicms,
		'variantTypes',
		{ name: { equals: 'talla' } },
		{ label: 'Talla', name: 'talla' },
	);
	const optionS = await seedDoc(
		flexicms,
		'variantOptions',
		{ value: { equals: 's' } },
		{ label: 'S', value: 's', variantType: talla.id },
	);
	const optionM = await seedDoc(
		flexicms,
		'variantOptions',
		{ value: { equals: 'm' } },
		{ label: 'M', value: 'm', variantType: talla.id },
	);
	const optionL = await seedDoc(
		flexicms,
		'variantOptions',
		{ value: { equals: 'l' } },
		{ label: 'L', value: 'l', variantType: talla.id },
	);
	const product = await seedDoc(
		flexicms,
		'products',
		{ slug: { equals: 'camiseta-base' } },
		{
			title: 'Camiseta base',
			slug: 'camiseta-base',
			enableVariants: true,
			variantTypes: [talla.id],
			categories: [camisetas.id],
		},
	);
	return {
		categoryRopaId: ropa.id,
		categoryCamisetasId: camisetas.id,
		tagCmsId: tagCms.id,
		variantTypeTallaId: talla.id,
		optionSId: optionS.id,
		optionMId: optionM.id,
		optionLId: optionL.id,
		productId: product.id,
	};
}
