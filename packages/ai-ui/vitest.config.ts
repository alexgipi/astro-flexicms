import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
	resolve: {
		alias: {
			'@ai-sdk/svelte': path.resolve(
				import.meta.dirname,
				'node_modules/@ai-sdk/svelte/dist/index.js',
			),
		},
	},
	test: {
		environment: 'node',
		include: ['tests/**/*.test.ts'],
	},
});
