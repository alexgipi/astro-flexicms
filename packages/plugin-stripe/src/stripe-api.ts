import Stripe from 'stripe';

export interface StripeProxyArgs {
	stripeSecretKey: string;
	stripeMethod: string;
	stripeArgs: unknown[];
}

export interface StripeProxyResult {
	status: number;
	data?: unknown;
	message?: string;
}

export type StripeProxy = (args: StripeProxyArgs) => Promise<StripeProxyResult>;

export type ResolvedStripeMethod = {
	resource: object;
	method: (...args: unknown[]) => unknown;
};

export type StripeClientFactory = (secretKey: string) => Stripe;

const FORBIDDEN_METHOD_SEGMENTS = new Set(['__proto__', 'prototype', 'constructor']);

/** Resolve an exact dotted Stripe API method, including nested resources such as checkout.sessions.create. */
export function resolveStripeMethod(stripe: Stripe, methodName: string): ResolvedStripeMethod {
	const parts = methodName.split('.');
	if (
		parts.length < 2 ||
		parts.some((part) => !part || part.startsWith('_') || FORBIDDEN_METHOD_SEGMENTS.has(part))
	) {
		throw new Error('Invalid Stripe method path');
	}

	let resource: unknown = stripe;
	for (const part of parts.slice(0, -1)) {
		if (!resource || typeof resource !== 'object') throw new Error('Unknown Stripe method path');
		resource = (resource as Record<string, unknown>)[part];
	}
	if (!resource || typeof resource !== 'object') throw new Error('Unknown Stripe method path');
	if (typeof (resource as { _makeRequest?: unknown })._makeRequest !== 'function') {
		throw new Error('Target is not a Stripe API resource');
	}

	const methodNamePart = parts[parts.length - 1];
	const method = (resource as Record<string, unknown>)[methodNamePart];
	if (typeof method !== 'function' || isObjectPrototypeMethod(resource, methodNamePart)) {
		throw new Error('Unknown Stripe API method');
	}

	return { resource, method: method as (...args: unknown[]) => unknown };
}

/** Server-only equivalent of Payload's `stripeProxy`; it never routes through an HTTP endpoint. */
export const stripeProxy: StripeProxy = async (args) => {
	return createStripeProxy(args, (secretKey) => new Stripe(secretKey));
};

/** Internal injection seam for offline tests. Not re-exported from the package entrypoint. */
export async function createStripeProxy(
	args: StripeProxyArgs,
	createClient: StripeClientFactory,
): Promise<StripeProxyResult> {
	if (!args.stripeSecretKey?.trim()) return { status: 400, message: 'stripeSecretKey is required' };
	if (typeof args.stripeMethod !== 'string' || !Array.isArray(args.stripeArgs)) {
		return { status: 400, message: 'Invalid Stripe proxy arguments' };
	}

	let resolved: ResolvedStripeMethod;
	try {
		resolved = resolveStripeMethod(createClient(args.stripeSecretKey), args.stripeMethod);
	} catch {
		return { status: 400, message: 'Unknown Stripe API method' };
	}

	try {
		return {
			status: 200,
			data: await resolved.method.apply(resolved.resource, args.stripeArgs),
		};
	} catch {
		return { status: 502, message: 'Stripe request failed' };
	}
}

function isObjectPrototypeMethod(resource: object, methodName: string): boolean {
	let prototype = Object.getPrototypeOf(resource) as object | null;
	while (prototype && prototype !== Object.prototype) {
		if (Object.prototype.hasOwnProperty.call(prototype, methodName)) return false;
		prototype = Object.getPrototypeOf(prototype) as object | null;
	}
	return Object.prototype.hasOwnProperty.call(Object.prototype, methodName);
}
