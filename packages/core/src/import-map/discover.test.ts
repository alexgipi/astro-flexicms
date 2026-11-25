import { describe, expect, it } from 'vitest';

import { discoverComponents } from './discover';

describe('discoverComponents root components', () => {
	it('discovers insertion slots, nested graphics/logout, Nav and providers', () => {
		const config: any = {
			name: 'test',
			db: {} as any,
			collections: [],
			admin: {
				components: {
					actions: ['/src/admin/Action.svelte'],
					beforeDashboard: ['/src/admin/Before.svelte', '/src/admin/After.svelte'],
					graphics: { Icon: '/src/admin/Icon.svelte', Logo: '/src/admin/Logo.svelte' },
					logout: { Button: '/src/admin/Logout.svelte' },
					Nav: '/src/admin/Nav.svelte',
					providers: ['/src/admin/Provider.svelte'],
				},
			},
		};
		const discovered = discoverComponents(config);
		const keys = discovered.map((d) => d.normalizedKey);
		expect(keys).toContain('/src/admin/Action.svelte');
		expect(keys).toContain('/src/admin/Before.svelte');
		expect(keys).toContain('/src/admin/After.svelte');
		expect(keys).toContain('/src/admin/Icon.svelte');
		expect(keys).toContain('/src/admin/Logo.svelte');
		expect(keys).toContain('/src/admin/Logout.svelte');
		expect(keys).toContain('/src/admin/Nav.svelte');
		expect(keys).toContain('/src/admin/Provider.svelte');
	});

	it('deduplicates repeated refs across root and fields', () => {
		const config: any = {
			name: 'test',
			db: {} as any,
			collections: [],
			admin: {
				components: {
					header: ['/src/admin/Shared.svelte'],
					afterLogin: ['/src/admin/Shared.svelte'],
				},
			},
		};
		const discovered = discoverComponents(config);
		expect(discovered.filter((d) => d.normalizedKey === '/src/admin/Shared.svelte')).toHaveLength(1);
	});

	it('returns empty when no root components configured', () => {
		const config: any = { name: 'test', db: {} as any, collections: [] };
		expect(discoverComponents(config)).toEqual([]);
	});
});