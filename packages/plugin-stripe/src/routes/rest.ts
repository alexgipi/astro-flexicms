import { buildAccessRequest, resolveAccess } from '@flexicms/core/access';
import { addDataAndFileToRequest } from '@flexicms/core/api/custom-endpoints';
import type { FlexiCmsRequest } from '@flexicms/core/flexi/types';

import type { SanitizedStripePluginConfig } from '../types';
import { stripeProxy } from '../utilities/stripeProxy';

const parseRequestData = async (req: FlexiCmsRequest): Promise<void> => {
	const method = req.method?.toUpperCase();
	const contentTypeHeader = req.headers.get('content-type') || '';
	const [contentType] = contentTypeHeader.split(';', 1);

	if (
		method &&
		['POST', 'PATCH', 'PUT'].includes(method) &&
		req.body !== null &&
		contentType === 'application/json'
	) {
		const text = await req.text();
		const data = text ? JSON.parse(text) : {};
		req.data = data;
		// Attach parsed JSON back to the request like Payload's addDataAndFileToRequest.
		(req as unknown as { json: () => Promise<unknown> }).json = () => Promise.resolve(data);
		return;
	}

	if (contentTypeHeader.includes('multipart/')) {
		await addDataAndFileToRequest(req);
	}
};

export const stripeREST = async (args: {
	pluginConfig: SanitizedStripePluginConfig;
	req: FlexiCmsRequest;
}): Promise<Response> => {
	const { pluginConfig, req } = args;

	try {
		await parseRequestData(req);
	} catch (err) {
		return unexpectedErrorResponse({ err, pluginConfig, req });
	}

	if (!req.user) {
		return errorResponse({ message: 'Unauthorized', status: 401 });
	}

	if (!pluginConfig.rest) {
		return unexpectedErrorResponse({
			err: new Error('Stripe REST handler called while disabled'),
			pluginConfig,
			req,
		});
	}

	let hasAccess: boolean;

	if (pluginConfig.rest.access) {
		try {
			hasAccess = await pluginConfig.rest.access({ req });
		} catch (err) {
			return unexpectedErrorResponse({ err, pluginConfig, req });
		}
	} else {
		try {
			hasAccess = await hasAdminAccess({ req });
		} catch (err) {
			return unexpectedErrorResponse({ err, pluginConfig, req });
		}
	}

	if (!hasAccess) {
		return errorResponse({ message: 'Forbidden', status: 403 });
	}

	const { stripeArgs, stripeMethod } = req.data ?? {};

	if (typeof stripeMethod !== 'string' || stripeMethod.trim().length === 0) {
		return errorResponse({ message: 'Invalid request', status: 400 });
	}

	if (!pluginConfig.rest.allowedMethods.includes(stripeMethod)) {
		return errorResponse({ message: 'Invalid request', status: 400 });
	}

	if (!Array.isArray(stripeArgs)) {
		return errorResponse({ message: 'Invalid request', status: 400 });
	}

	try {
		const responseJSON = await stripeProxy({
			stripeArgs,
			stripeMethod,
			stripeSecretKey: pluginConfig.stripeSecretKey,
		});

		return Response.json(responseJSON, { status: responseJSON.status });
	} catch (err) {
		return unexpectedErrorResponse({ err, pluginConfig, req });
	}
};

const hasAdminAccess = async ({ req }: { req: FlexiCmsRequest }): Promise<boolean> => {
	const config = req.config ?? req.flexicms?.config;
	const incomingUserSlug =
		typeof req.user?.collection === 'string' ? req.user.collection : undefined;
	const adminUserSlug = config?.admin?.user ?? config?.collections?.find((c) => c.auth)?.slug;

	if (!config || !adminUserSlug) return false;

	if (incomingUserSlug) {
		const incomingCollection = config.collections?.find((c) => c.slug === incomingUserSlug);

		if (incomingCollection?.access?.admin) {
			const accessReq = buildAccessRequest(
				incomingCollection,
				req.user ?? null,
				config,
				undefined,
				req.flexicms,
			);
			const canAccess = await resolveAccess({
				owner: incomingCollection,
				operation: 'admin',
				req: accessReq,
			});
			return Boolean(canAccess);
		}

		return adminUserSlug === incomingUserSlug;
	}

	const adminCollection = config.collections?.find((c) => c.slug === adminUserSlug);
	if (!adminCollection) return false;

	const accessReq = buildAccessRequest(
		adminCollection,
		req.user ?? null,
		config,
		undefined,
		req.flexicms,
	);
	const canAccess = await resolveAccess({
		owner: adminCollection,
		operation: 'admin',
		req: accessReq,
	});
	return Boolean(canAccess);
};

const errorResponse = ({ message, status }: { message: string; status: number }): Response =>
	Response.json({ message }, { status });

const redactSecrets = (value: unknown, pluginConfig: SanitizedStripePluginConfig): string => {
	let text = value instanceof Error ? value.message : String(value);
	for (const secret of [pluginConfig.stripeSecretKey, pluginConfig.stripeWebhooksEndpointSecret]) {
		if (typeof secret === 'string' && secret.length > 0) {
			text = text.split(secret).join('[REDACTED]');
		}
	}
	return text;
};

const unexpectedErrorResponse = ({
	err,
	pluginConfig,
}: {
	err: unknown;
	pluginConfig: SanitizedStripePluginConfig;
	req: FlexiCmsRequest;
}): Response => {
	console.error(
		'An unexpected error occurred in the Stripe plugin REST handler.',
		redactSecrets(err, pluginConfig),
	);

	return errorResponse({ message: 'Internal server error', status: 500 });
};
