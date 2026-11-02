import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		watch: false,
		projects: [
			{
				test: {
					name: 'unit',
					environment: 'node',
					include: ['**/*unit.spec.ts', '**/*unit.test.ts'],
					exclude: ['**/node_modules/**', '**/__helpers__/**', '**/config.ts'],
					passWithNoTests: true,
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
					passWithNoTests: true,
				},
			},
			{
				test: {
					name: 'ssr',
					environment: 'node',
					include: ['astro/**/*.spec.ts', 'astro/**/*.test.ts'],
					exclude: ['**/node_modules/**', '**/__helpers__/**', '**/config.ts'],
					passWithNoTests: true,
				},
			},
		],
	},
});
