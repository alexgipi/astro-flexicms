import { describe, expect, it } from 'vitest';

import { defineConfig } from '@flexicms/core/flexi';
import { stripePlugin } from '../src/index';
import { sanitizeStripeRESTConfig } from '../src/utilities/sanitizeStripeRESTConfig';
import { API_KEY, WEBHOOK_SECRET, makeCollection, makeConfig, getEndpoint } from './test-helpers';

const MIGRATION_ERROR =
	'The Stripe REST endpoint now requires an object with a non-empty allowedMethods array of exact method names.';

describe('sanitizeStripeRESTConfig', () => {
	it('disables rest for undefined or false', () => {
		expect(sanitizeStripeRESTConfig({ rest: undefined })).toBeUndefined();
		expect(sanitizeStripeRESTConfig({ rest: false })).toBeUndefined();
	});

	it('rejects legacy boolean true and malformed configs with the exact Payload message', () => {
		const invalidValues = [
			true,
			1,
			null,
			[],
			{},
			{ allowedMethods: 'products.list' },
			{ allowedMethods: [] },
			{ allowedMethods: [''] },
			{ allowedMethods: ['   '] },
			{ allowedMethods: ['products.*'] },
			{ allowedMethods: ['products.list', 3] },
			{ allowedMethods: ['products.list'], access: 'yes' },
		];
		for (const rest of invalidValues) {
			expect(() => sanitizeStripeRESTConfig({ rest })).toThrow(MIGRATION_ERROR);
		}
	});

	it('deduplicates and freezes allowedMethods and preserves access', () => {
		const access = () => true;
		const result = sanitizeStripeRESTConfig({
			rest: { allowedMethods: ['subscriptions.list', 'subscriptions.list', 'products.list'], access },
		});
		expect(result).toEqual({
			allowedMethods: ['subscriptions.list', 'products.list'],
			access,
		});
		expect(Object.isFrozen(result?.allowedMethods)).toBe(true);
		expect('access' in (sanitizeStripeRESTConfig({
			rest: { allowedMethods: ['products.list'] },
		}) ?? {})).toBe(false);
	});
});

describe('stripePlugin transform', () => {
	it('always registers POST /stripe/webhooks and adds rest only when configured', () => {
		const existing = { path: '/health', method: 'get' as const, handler: () => new Response('ok') };
		const input = makeConfig({ endpoints: [existing] });
		const effective = stripePlugin({
			stripeSecretKey: API_KEY,
			stripeWebhooksEndpointSecret: WEBHOOK_SECRET,
		})(input);

		expect(effective.endpoints?.map(({ method, path }) => ({ method, path }))).toEqual([
			{ method: 'get', path: '/health' },
			{ method: 'post', path: '/stripe/webhooks' },
		]);
		expect(effective.endpoints?.[0]).toBe(existing);
		expect(input.endpoints).toEqual([existing]);
		expect(getEndpoint(effective, '/stripe/webhooks').handler).toBeTypeOf('function');

		const withRest = stripePlugin({
			stripeSecretKey: API_KEY,
			rest: { allowedMethods: ['products.list'] },
		})(makeConfig());
		expect(withRest.endpoints?.map(({ path }) => path)).toEqual([
			'/stripe/webhooks',
			'/stripe/rest',
		]);

		const disabledRest = stripePlugin({
			stripeSecretKey: API_KEY,
			rest: false as never,
		})(makeConfig());
		expect(disabledRest.endpoints?.map(({ path }) => path)).toEqual(['/stripe/webhooks']);
	});

	it('preserves secrets outside the serialized effective config', () => {
		const effective = defineConfig({
			...makeConfig(),
			plugins: [
				stripePlugin({
					stripeSecretKey: API_KEY,
					stripeWebhooksEndpointSecret: WEBHOOK_SECRET,
					rest: { allowedMethods: ['products.list'] },
				}),
			],
		});
		const serialized = JSON.stringify(effective);
		expect(serialized.includes(API_KEY)).toBe(false);
		expect(serialized.includes(WEBHOOK_SECRET)).toBe(false);
		expect('plugins' in effective).toBe(false);
	});

	it('adds managed fields and appended hooks without mutating input collections', () => {
		const existingHook = () => undefined;
		const collection = makeCollection({
			fields: [
				{ name: 'name', type: 'text' },
				{ name: 'details', type: 'group', fields: [{ name: 'summary', type: 'textarea' }] },
			],
			hooks: { beforeChange: [existingHook] },
		});
		const input = makeConfig({ collections: [collection] });
		const effective = stripePlugin({
			isTestKey: true,
			stripeSecretKey: API_KEY,
			sync: [
				{
					collection: 'products',
					stripeResourceType: 'products',
					stripeResourceTypeSingular: 'product',
					fields: [
						{ fieldPath: 'name', stripeProperty: 'name' },
						{ fieldPath: 'details.summary', stripeProperty: 'description' },
					],
				},
			],
		})(input);

		const transformed = effective.collections[0];
		expect(transformed).not.toBe(collection);
		expect(collection.fields.map((field) => ('name' in field ? field.name : ''))).toEqual([
			'name',
			'details',
		]);
		expect(transformed.fields.map((field) => ('name' in field ? field.name : ''))).toEqual([
			'name',
			'details',
			'stripeID',
			'skipSync',
			'docUrl',
		]);

		const stripeIDField = transformed.fields.find(
			(field) => 'name' in field && field.name === 'stripeID',
		) as any;
		expect(stripeIDField).toMatchObject({
			type: 'text',
			label: 'Stripe ID',
			saveToJWT: true,
			admin: { position: 'sidebar', readOnly: true },
		});
		expect(stripeIDField.access.create({} as never)).toBe(false);
		expect(stripeIDField.access.update({} as never)).toBe(false);

		const skipSyncField = transformed.fields.find(
			(field) => 'name' in field && field.name === 'skipSync',
		) as any;
		expect(skipSyncField).toMatchObject({
			type: 'checkbox',
			label: 'Skip Sync',
			admin: { position: 'sidebar', readOnly: true },
		});
		expect(skipSyncField.access.create({} as never)).toBe(false);
		expect(skipSyncField.access.update({} as never)).toBe(false);

		const docUrlField = transformed.fields.find(
			(field) => 'name' in field && field.name === 'docUrl',
		) as any;
		expect(docUrlField).toMatchObject({
			type: 'ui',
			admin: {
				position: 'sidebar',
				link: {
					valuePath: 'stripeID',
					hrefPrefix: 'https://dashboard.stripe.com/test/products/',
					label: 'View in Stripe',
				},
			},
		});

		expect(transformed.hooks?.beforeChange?.[0]).toBe(existingHook);
		expect(transformed.hooks?.beforeChange?.length).toBe(2);
		expect(transformed.hooks?.beforeValidate?.length).toBe(1);
		expect(transformed.hooks?.afterDelete?.length).toBe(1);
	});

	it('uses live dashboard prefix when isTestKey is not set', () => {
		const effective = stripePlugin({
			stripeSecretKey: API_KEY,
			sync: [
				{
					collection: 'products',
					stripeResourceType: 'products',
					stripeResourceTypeSingular: 'product',
					fields: [{ fieldPath: 'name', stripeProperty: 'name' }],
				},
			],
		})(makeConfig());
		const docUrlField = effective.collections[0].fields.find(
			(field) => 'name' in field && field.name === 'docUrl',
		) as any;
		expect(docUrlField.admin.link.hrefPrefix).toBe(
			'https://dashboard.stripe.com/products/',
		);
	});

	it('ignores sync entries for collections that do not exist', () => {
		const effective = stripePlugin({
			stripeSecretKey: API_KEY,
			sync: [
				{
					collection: 'missing',
					stripeResourceType: 'customers',
					stripeResourceTypeSingular: 'customer',
					fields: [],
				},
			],
		})(makeConfig());
		expect(effective.collections[0].fields).toEqual(makeCollection().fields);
	});
});
