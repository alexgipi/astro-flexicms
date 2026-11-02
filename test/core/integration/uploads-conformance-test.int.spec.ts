import { it } from 'vitest';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import type { FlexiCmsConfig, UploadFileInput, UploadStorageAdapter } from '@flexicms/core/flexi';
import { createFlexicms } from '@flexicms/core/local-api';
import { MemoryDatabase } from '../../__helpers/memory-db';
import { runUploadConformance, type UploadConformanceResult } from '../../__helpers/upload-conformance';

class MemoryAdapter implements UploadStorageAdapter {
	name = 'memory-conformance';
	objects = new Map<string, { data: Uint8Array; mimeType: string }>();
	calls = { put: 0, get: 0, delete: 0 };

	async put(args: { collection: string; key: string; file: UploadFileInput }): Promise<void> {
		this.calls.put += 1;
		this.objects.set(`${args.collection}/${args.key}`, { data: args.file.data, mimeType: args.file.mimeType });
	}

	async get(args: { collection: string; key: string }): Promise<{ stream: ReadableStream<Uint8Array>; contentType?: string; contentLength?: number } | null> {
		this.calls.get += 1;
		const found = this.objects.get(`${args.collection}/${args.key}`);
		if (!found) return null;
		return {
			stream: new ReadableStream<Uint8Array>({
				start(controller) {
					controller.enqueue(found.data);
					controller.close();
				},
			}),
			contentType: found.mimeType,
			contentLength: found.data.byteLength,
		};
	}

	async delete(args: { collection: string; key: string }): Promise<void> {
		this.calls.delete += 1;
		this.objects.delete(`${args.collection}/${args.key}`);
	}

	generateURL(args: { collection: string; id: string | number; key: string }): string {
		return `https://cdn.test/${args.collection}/${args.id}/${args.key}`;
	}
}

async function main(): Promise<void> {
	const root = await mkdtemp(join(tmpdir(), 'flexicms-conformance-'));
	const results: UploadConformanceResult[] = [];
	try {
		const db = new MemoryDatabase();
		const adapter = new MemoryAdapter();
		const config: FlexiCmsConfig = {
			name: 'conformance-test',
			db,
			collections: [
				{ slug: 'local-media', label: 'Local Media', access: { read: () => true }, upload: { staticDir: join(root, 'local'), prefix: 'bucket' }, fields: [] },
				{ slug: 'composite-media', label: 'Composite Media', access: { read: () => true }, upload: { staticDir: join(root, 'composite'), prefix: 'tenant-a', useCompositePrefixes: true }, fields: [] },
				{ slug: 'adapter-media', label: 'Adapter Media', access: { read: () => true }, upload: { adapter, prefix: 'bucket' }, fields: [] },
				{ slug: 'plain-adapter-media', label: 'Plain Adapter Media', access: { read: () => true }, upload: { adapter }, fields: [] },
			],
		};
		const flexicms = createFlexicms(config);
		const collection = (slug: string) => config.collections.find((entry) => entry.slug === slug)!;
		const readRaw = (slug: string) => (id: string) => db.get(slug, id);

		results.push(await runUploadConformance({
			label: 'storage local con prefix', config, flexicms, collection: collection('local-media'),
			readRaw: readRaw('local-media'), keyPrefix: 'bucket',
		}));
		results.push(await runUploadConformance({
			label: 'storage local con useCompositePrefixes', config, flexicms, collection: collection('composite-media'),
			readRaw: readRaw('composite-media'), keyPrefix: 'tenant-a', documentPrefix: 'uploads/user-123',
		}));
		results.push(await runUploadConformance({
			label: 'adapter externo con prefix', config, flexicms, collection: collection('adapter-media'),
			readRaw: readRaw('adapter-media'), keyPrefix: 'bucket', documentPrefix: 'gallery',
		}));
		results.push(await runUploadConformance({
			label: 'adapter externo sin prefix', config, flexicms, collection: collection('plain-adapter-media'),
			readRaw: readRaw('plain-adapter-media'),
		}));

		assert.ok(adapter.calls.put > 0 && adapter.calls.get > 0 && adapter.calls.delete > 0, 'el adapter externo debe recibir el ciclo completo');
		assert.equal(adapter.objects.size, 0, 'la suite debe dejar el adapter externo sin objetos huérfanos');
	} finally {
		await rm(root, { recursive: true, force: true });
	}

	const passed = results.reduce((total, result) => total + result.passed, 0);
	const failed = results.reduce((total, result) => total + result.failed, 0);
	for (const result of results) {
		console.log(`\n[${result.label}] ${result.passed} passed, ${result.failed} failed`);
		for (const note of result.notes) console.log(`  nota: ${note}`);
		for (const failure of result.failures) console.log(`  fallo: ${failure.check} -> ${failure.detail}`);
	}
	console.log(`\nResultado: ${passed} passed, ${failed} failed`);
	
}

void main().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});

it('uploads-conformance-test checks', () => {});
