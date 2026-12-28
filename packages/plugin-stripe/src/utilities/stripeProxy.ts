import type Stripe from 'stripe';

import { createStripeClient } from '../stripeClient';
import type { StripeProxy } from '../types';

const APP_INFO = {
	name: 'FlexiCMS Stripe Plugin',
};

const getPath = (target: unknown, path: string): unknown => {
	let current: any = target;
	for (const part of path.split('.')) {
		if (current === null || current === undefined) return undefined;
		current = current[part];
	}
	return current;
};

export const stripeProxy: StripeProxy = async ({ stripeArgs, stripeMethod, stripeSecretKey }) => {
	const stripe = createStripeClient(stripeSecretKey, APP_INFO);

	if (typeof stripeMethod === 'string') {
		const topLevelMethod = stripeMethod.split('.')[0] as keyof Stripe;
		const contextToBind = stripe[topLevelMethod];
		const target = getPath(stripe, stripeMethod);

		if (typeof target !== 'function') {
			throw Error(
				`The provided Stripe method of '${stripeMethod}' is not a part of the Stripe API.`,
			);
		}

		const foundMethod = target.bind(contextToBind);

		if (Array.isArray(stripeArgs)) {
			try {
				const stripeResponse = await foundMethod(...stripeArgs);
				return {
					data: stripeResponse,
					status: 200,
				};
			} catch (error: unknown) {
				return {
					message: `A Stripe API error has occurred: ${error}`,
					status: 404,
				};
			}
		}

		throw new Error(`Argument 'stripeArgs' must be an array.`);
	}

	throw Error('You must provide a Stripe method to call.');
};
