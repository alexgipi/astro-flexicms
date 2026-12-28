import type {
	Collection,
	DatabaseAdapter,
	FlexiCmsConfig,
	FlexiCmsRequest,
} from '@flexicms/core/flexi/types';
import type { FlexiCms } from '@flexicms/core/local-api/types';

export const API_KEY = 'sk_test_not_a_real_secret';
export const WEBHOOK_SECRET = 'whsec_test_signature_secret';

/** Adapter conforme mínimo (adapter-interface R1.1): no toca la BD. */
export const conformingDb: DatabaseAdapter = {
	async tableExists() {
		return false;
	},
	async createTable() {},
	async ensureColumns() {},
	async ensureIndexes() {},
	async list() {
		return [];
	},
	async get() {
		return null;
	},
	async count() {
		return 0;
	},
	async create() {
		return {};
	},
	async update() {
		return null;
	},
	async delete() {
		return null;
	},
};

export function makeCollection(overrides: Partial<Collection> = {}): Collection {
	return {
		slug: 'products',
		labels: { singular: 'Product', plural: 'Products' },
		fields: [{ name: 'name', type: 'text', label: 'Name' }],
		...overrides,
	};
}

export function makeConfig(overrides: Partial<FlexiCmsConfig> = {}): FlexiCmsConfig {
	return {
		name: 'stripe-plugin-test',
		db: conformingDb,
		collections: [makeCollection()],
		endpoints: [],
		...overrides,
	};
}

export function makeFlexicms(config: Partial<FlexiCmsConfig> = {}): FlexiCms {
	return { config: makeConfig(config) } as unknown as FlexiCms;
}

export function makeRequest(
	path: string,
	options: {
		body?: string;
		headers?: HeadersInit;
		method?: string;
		user?: Record<string, unknown> | null;
		config?: FlexiCmsConfig;
		flexicms?: FlexiCms;
	} = {},
): FlexiCmsRequest {
	const request = new Request(`https://cms.example/api${path}`, {
		method: options.method ?? 'POST',
		...(options.body !== undefined ? { body: options.body } : {}),
		headers: options.headers,
	});
	return Object.assign(request, {
		flexicms: options.flexicms ?? makeFlexicms(),
		user: options.user ?? null,
		routeParams: {},
		config: options.config ?? makeConfig(),
	}) as FlexiCmsRequest;
}

export function getEndpoint(
	config: FlexiCmsConfig,
	path: string,
	method: 'get' | 'post' = 'post',
) {
	const found = config.endpoints?.find(
		(candidate) => candidate.path === path && candidate.method === method,
	);
	if (!found) throw new Error(`Expected ${method.toUpperCase()} ${path} endpoint`);
	return found;
}
