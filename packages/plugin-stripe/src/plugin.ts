import Stripe from 'stripe';

import type { FlexiCmsPlugin } from '../../../src/lib/flexi/types';
import type { Endpoint, FlexiCmsRequest } from '../../../src/lib/flexi/types';
import { resolveStripeMethod } from './stripe-api';
import {
	createStripeSyncHooks,
	handleStripeSyncWebhook,
	stripeManagedFields,
	validateStripeSyncConfig,
	type StripeSyncConfig,
	type StripeSyncPluginSettings,
} from './sync';

export type { StripeSyncConfig, StripeSyncFieldMapping, StripeSyncResourceType } from './sync';

export interface StripeWebhookContext {
	event: Stripe.Event;
	stripe: Stripe;
	req: FlexiCmsRequest;
}

export type StripeWebhookHandler = (args: StripeWebhookContext) => void | Promise<void>;

export interface StripeWebhooksOptions {
	/** Signing secret from the Stripe webhook endpoint. */
	endpointSecret: string;
	/** Endpoint path relative to `/api`; defaults to `/stripe/webhooks`. */
	path?: string;
	/** Handler for all verified events. Event-specific handlers take precedence. */
	handler?: StripeWebhookHandler;
	/** Optional handlers indexed by exact Stripe event type. */
	handlers?: Record<string, StripeWebhookHandler>;
}

export interface StripeRestAccessArgs {
	req: FlexiCmsRequest;
}

export interface StripeRestOptions {
	/** Non-empty, exact Stripe SDK method names, for example `subscriptions.list`. */
	allowedMethods: string[];
	/** Required authorization check, run for every proxy request. */
	access: (args: StripeRestAccessArgs) => boolean | Promise<boolean>;
	/** Endpoint path relative to `/api`; defaults to `/stripe/rest`. */
	path?: string;
}

export interface StripePluginOptions {
	enabled?: boolean;
	/** Server-side Stripe API key. Never added to the effective FlexiCMS config. */
	stripeSecretKey?: string;
	/** Enables safe operational logs. Request bodies, mapped values and credentials are never logged. */
	logs?: boolean;
	/** Override test/live dashboard mode; otherwise inferred from the server-only key prefix. */
	isTestKey?: boolean;
	webhooks?: StripeWebhooksOptions;
	rest?: StripeRestOptions;
	/** Optional two-way sync. Currently supports Stripe customers and products. */
	sync?: StripeSyncConfig[];
}

type StripeClientFactory = (secretKey: string) => Stripe;

/** Internal factory seam keeps REST tests offline without exposing a client override publicly. */
export function createStripePlugin(
	options: StripePluginOptions,
	createClient: StripeClientFactory = (secretKey) => new Stripe(secretKey),
): FlexiCmsPlugin {
	return (config) => {
		if (options.enabled === false) return config;
		if (options.logs !== undefined && typeof options.logs !== 'boolean') {
			throw new Error('[flexicms:plugin-stripe] logs debe ser boolean');
		}
		if (options.isTestKey !== undefined && typeof options.isTestKey !== 'boolean') {
			throw new Error('[flexicms:plugin-stripe] isTestKey debe ser boolean');
		}
		const syncConfigs = options.sync ?? [];
		if (!Array.isArray(syncConfigs)) {
			throw new Error('[flexicms:plugin-stripe] sync debe ser una lista de configuraciones');
		}
		validateStripeSyncConfig(config.collections, syncConfigs);

		// Keep a credential-free probe so consumers can smoke-test plugin registration.
		const additions: Endpoint[] = [{
			path: '/stripe/hello',
			method: 'get',
			handler: () => new Response('Hello stripe', {
				headers: { 'content-type': 'text/plain; charset=utf-8' },
			}),
		}];

		if (options.sync?.length && !options.webhooks) {
			throw new Error('[flexicms:plugin-stripe] sync requiere webhooks.endpointSecret');
		}
		if (options.webhooks?.handler !== undefined && typeof options.webhooks.handler !== 'function') {
			throw new Error('[flexicms:plugin-stripe] webhooks.handler debe ser una función');
		}
		if (options.webhooks?.handlers !== undefined) {
			if (!options.webhooks.handlers || typeof options.webhooks.handlers !== 'object' || Array.isArray(options.webhooks.handlers)) {
				throw new Error('[flexicms:plugin-stripe] webhooks.handlers debe ser un mapa de handlers');
			}
			for (const [eventName, handler] of Object.entries(options.webhooks.handlers)) {
				if (typeof handler !== 'function') {
					throw new Error(`[flexicms:plugin-stripe] Handler inválido para el evento '${eventName}'`);
				}
			}
		}

		const settings: StripeSyncPluginSettings = {
			logs: options.logs === true,
			isTestKey: options.isTestKey ?? /^(?:sk|rk)_test_/.test(options.stripeSecretKey ?? ''),
		};
		let collections = config.collections;

		if (options.webhooks || options.rest || syncConfigs.length > 0) {
			const secretKey = requireNonEmpty(options.stripeSecretKey, 'stripeSecretKey');
			if (options.webhooks || syncConfigs.length > 0) {
				requireNonEmpty(options.webhooks?.endpointSecret, 'webhooks.endpointSecret');
			}

			const stripe = createClient(secretKey);
			if (syncConfigs.length > 0) {
				for (const sync of syncConfigs) {
					for (const methodName of ['create', 'update', 'del']) {
						try {
							resolveStripeMethod(stripe, `${sync.stripeResourceType}.${methodName}`);
						} catch {
							throw new Error(`[flexicms:plugin-stripe] Sync requiere ${sync.stripeResourceType}.${methodName} en Stripe SDK`);
						}
					}
				}
				collections = config.collections.map((collection) => {
					const sync = syncConfigs.find((candidate) => candidate.collection === collection.slug);
					if (!sync) return collection;
					const hooks = createStripeSyncHooks({ sync, stripe, settings });
					return {
						...collection,
						fields: [...collection.fields, ...stripeManagedFields(sync, settings)],
						hooks: {
							...collection.hooks,
							beforeChange: [...(collection.hooks?.beforeChange ?? []), ...hooks.beforeChange],
							afterChange: [...(collection.hooks?.afterChange ?? []), ...hooks.afterChange],
							afterDelete: [...(collection.hooks?.afterDelete ?? []), ...hooks.afterDelete],
						},
					};
				});
			}

			if (options.webhooks || syncConfigs.length > 0) {
				const path = normalizePath(options.webhooks?.path ?? '/stripe/webhooks', 'webhooks.path');
				additions.push({
					path,
					method: 'post',
					handler: (req) => handleWebhook(req, stripe, options.webhooks, syncConfigs, settings),
				});
			}

			if (options.rest) {
				const restOptions = options.rest;
				if (!Array.isArray(restOptions.allowedMethods) || restOptions.allowedMethods.length === 0) {
					throw new Error('[flexicms:plugin-stripe] rest.allowedMethods debe ser una lista no vacía');
				}
				if (typeof restOptions.access !== 'function') {
					throw new Error('[flexicms:plugin-stripe] rest.access es obligatorio');
				}

				const allowedMethods = new Set<string>();
				for (const methodName of restOptions.allowedMethods) {
					if (typeof methodName !== 'string' || methodName.trim() === '') {
						throw new Error('[flexicms:plugin-stripe] rest.allowedMethods solo admite nombres de método no vacíos');
					}
					if (allowedMethods.has(methodName)) {
						throw new Error(`[flexicms:plugin-stripe] Método repetido en rest.allowedMethods: '${methodName}'`);
					}
					try {
						resolveStripeMethod(stripe, methodName);
					} catch {
						throw new Error(`[flexicms:plugin-stripe] Método Stripe desconocido: '${methodName}'`);
					}
					allowedMethods.add(methodName);
				}

				const path = normalizePath(restOptions.path ?? '/stripe/rest', 'rest.path');
				additions.push({
					path,
					method: 'post',
					handler: (req) => handleRestProxy(req, stripe, restOptions, allowedMethods, settings.logs),
				});
			}
		}

		assertNoEndpointCollisions(config, additions);
		return { ...config, collections, endpoints: [...(config.endpoints ?? []), ...additions] };
	};
}

async function handleWebhook(
	req: FlexiCmsRequest,
	stripe: Stripe,
	options: StripeWebhooksOptions | undefined,
	syncConfigs: readonly StripeSyncConfig[],
	settings: StripeSyncPluginSettings,
): Promise<Response> {
	const endpointSecret = options?.endpointSecret;
	if (!endpointSecret) return jsonError('Webhook signing is not configured', 503);
	const signature = req.headers.get('stripe-signature');
	if (!signature) return jsonError('Missing Stripe-Signature header', 400);

	let rawBody: string;
	try {
		rawBody = await req.text();
	} catch {
		return jsonError('Invalid webhook body', 400);
	}

	let event: Stripe.Event;
	try {
		event = stripe.webhooks.constructEvent(rawBody, signature, endpointSecret);
	} catch {
		if (settings.logs) console.warn('[flexicms:plugin-stripe] Rejected webhook: invalid signature or payload');
		return jsonError('Invalid webhook signature or payload', 400);
	}

	try {
		if (syncConfigs.length > 0) {
			await handleStripeSyncWebhook({ event, flexicms: req.flexicms, syncConfigs, settings });
		}
		const mappedHandler = options?.handlers && Object.prototype.hasOwnProperty.call(options.handlers, event.type)
			? options.handlers[event.type]
			: undefined;
		const handler = mappedHandler ?? options?.handler;
		if (handler) await handler({ event, stripe, req });
	} catch {
		// A 5xx asks Stripe to retry; never expose handler errors or secrets in the response.
		if (settings.logs) console.error(`[flexicms:plugin-stripe] Webhook processing failed for ${event.type}`);
		return jsonError('Webhook handler failed', 500);
	}
	if (settings.logs) console.info(`[flexicms:plugin-stripe] Processed webhook ${event.type}`);

	return Response.json({ received: true });
}

async function handleRestProxy(
	req: FlexiCmsRequest,
	stripe: Stripe,
	options: StripeRestOptions,
	allowedMethods: Set<string>,
	logs: boolean,
): Promise<Response> {
	let authorized: boolean;
	try {
		authorized = await options.access({ req });
	} catch {
		return restError('Stripe request is not authorized', 403);
	}
	if (!authorized) return restError('Stripe request is not authorized', 403);

	let body: unknown;
	try {
		body = await req.json();
	} catch {
		return restError('Invalid JSON body', 400);
	}
	if (!body || typeof body !== 'object' || Array.isArray(body)) {
		return restError('Invalid Stripe request', 400);
	}

	const input = body as { stripeMethod?: unknown; stripeArgs?: unknown };
	if (typeof input.stripeMethod !== 'string' || !allowedMethods.has(input.stripeMethod)) {
		return restError('Stripe method is not allowed', 400);
	}
	if (input.stripeArgs !== undefined && !Array.isArray(input.stripeArgs)) {
		return restError('stripeArgs must be an array', 400);
	}
	const args = (input.stripeArgs ?? []) as unknown[];
	if (args.some(hasForbiddenRequestOptions)) {
		return restError('Stripe request options cannot be supplied by the client', 400);
	}

	try {
		const { resource, method } = resolveStripeMethod(stripe, input.stripeMethod);
		const result = await method.apply(resource, args);
		if (logs) console.info(`[flexicms:plugin-stripe] REST ${input.stripeMethod} succeeded`);
		return Response.json({ status: 200, data: result }, { status: 200 });
	} catch {
		if (logs) console.error(`[flexicms:plugin-stripe] REST ${input.stripeMethod} failed`);
		return restError('Stripe request failed', 502);
	}
}

function assertNoEndpointCollisions(config: Parameters<FlexiCmsPlugin>[0], additions: Endpoint[]): void {
	const existing: Array<{ method: string; path: string }> = (config.endpoints ?? []).map(({ method, path }) => ({ method, path }));
	for (const collection of config.collections) {
		for (const endpoint of collection.endpoints ?? []) {
			existing.push({ method: endpoint.method, path: `/${collection.slug}${endpoint.path}` });
		}
	}
	for (const global of config.globals ?? []) {
		for (const endpoint of global.endpoints ?? []) {
			existing.push({ method: endpoint.method, path: `/globals/${global.slug}${endpoint.path}` });
		}
	}

	const accepted: Array<{ method: string; path: string }> = [...existing];
	for (const addition of additions) {
		const conflict = accepted.find(
			(candidate) => candidate.method === addition.method && routesOverlap(candidate.path, addition.path),
		);
		if (conflict) {
			throw new Error(
				`[flexicms:plugin-stripe] Colisión de endpoint ${addition.method.toUpperCase()} ${addition.path}`,
			);
		}
		accepted.push(addition);
	}
}

function routesOverlap(left: string, right: string): boolean {
	const leftParts = left.split('/').filter(Boolean);
	const rightParts = right.split('/').filter(Boolean);
	if (leftParts.length !== rightParts.length) return false;
	return leftParts.every((part, index) => part.startsWith(':') || rightParts[index].startsWith(':') || part === rightParts[index]);
}

const FORBIDDEN_REQUEST_OPTION_KEYS = new Set([
	'apiKey',
	'agent',
	'baseUrl',
	'extraHeaders',
	'fetch',
	'headers',
	'host',
	'hostname',
	'httpClient',
	'idempotencyKey',
	'maxNetworkRetries',
	'port',
	'protocol',
	'stripeAccount',
	'stripeContext',
	'stripeVersion',
	'timeout',
]);

function hasForbiddenRequestOptions(value: unknown): boolean {
	if (!value || typeof value !== 'object') return false;
	if (Array.isArray(value)) return value.some(hasPrototypePollutionKey);
	return Object.keys(value).some((key) => FORBIDDEN_REQUEST_OPTION_KEYS.has(key)) || hasPrototypePollutionKey(value);
}

function hasPrototypePollutionKey(value: unknown): boolean {
	if (!value || typeof value !== 'object') return false;
	if (Array.isArray(value)) return value.some(hasPrototypePollutionKey);
	return Object.entries(value).some(
		([key, child]) =>
			['__proto__', 'prototype', 'constructor'].includes(key) || hasPrototypePollutionKey(child),
	);
}

function normalizePath(path: string, option: string): string {
	if (!path.startsWith('/') || path.includes('?') || path.includes('#') || path.includes('\\')) {
		throw new Error(`[flexicms:plugin-stripe] ${option} debe ser una ruta relativa que empiece con '/'`);
	}
	const normalized = `/${path.split('/').filter(Boolean).join('/')}`;
	if (normalized === '/') throw new Error(`[flexicms:plugin-stripe] ${option} no puede ser la ruta raíz`);
	return normalized;
}

function requireNonEmpty(value: string | undefined, option: string): string {
	if (typeof value !== 'string' || value.trim() === '') {
		throw new Error(`[flexicms:plugin-stripe] '${option}' es obligatorio cuando la capacidad está habilitada`);
	}
	return value;
}

function jsonError(message: string, status: number): Response {
	return Response.json({ error: message }, { status });
}

function restError(message: string, status: number): Response {
	return Response.json({ status, message }, { status });
}
