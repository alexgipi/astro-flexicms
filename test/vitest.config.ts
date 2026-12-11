import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
	resolve: {
		alias: {
			'@flexicms/config': path.resolve(import.meta.dirname, '__helpers__/flexicms-config.ts'),
		},
	},
	test: {
		watch: false,
		projects: [
			{
				test: {
					name: 'unit',
					environment: 'node',
					include: ['**/*unit.spec.ts', '**/*unit.test.ts'],
					exclude: ['**/node_modules/**', '**/__helpers__/**', '**/config.ts'],
				},
			},
			{
				test: {
					name: 'int',
					environment: 'node',
					include: ['**/*int.spec.ts', '**/*int.test.ts'],
					exclude: ['**/node_modules/**', '**/__helpers__/**', '**/config.ts'],
					fileParallelism: false,
					hookTimeout: 90000,
					testTimeout: 90000,
					setupFiles: ['./vitest.setup.ts'],
				},
			},
			{
				test: {
					name: 'ssr',
					environment: 'node',
					include: ['astro/**/*.spec.ts', 'astro/**/*.test.ts'],
					exclude: ['**/node_modules/**', '**/__helpers__/**', '**/config.ts'],
				},
			},
		],
	},
});
