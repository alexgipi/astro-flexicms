import assert from 'node:assert/strict';

import type { Collection, FlexiCmsConfig, UploadFileInput } from '@flexicms/core/flexi';
import type { FlexiCms } from '@flexicms/core/local-api';
import type { Document, UpdateResult } from '@flexicms/core/local-api';
import { serveUploadFile } from '@flexicms/core/uploads/endpoint';
import { externalURLAdapter, readUpload, removeUpload } from '@flexicms/core/uploads/runtime';

export interface UploadConformanceFixture {
	label: string;
	config: FlexiCmsConfig;
	flexicms: FlexiCms;
	collection: Collection;
	readRaw: (id: string) => Promise<Record<string, unknown> | null>;
	/** Prefijo de colección que todos los `storageKey` deben respetar (U2.7). */
	keyPrefix?: string;
	/** Prefijo de documento usado para verificar la composición (U2.7). */
	documentPrefix?: string;
}

export interface UploadConformanceResult {
	label: string;
	passed: number;
	failed: number;
	failures: { check: string; detail: string }[];
	notes: string[];
}

const encoder = new TextEncoder();

export const uploadConformanceFile = (name: string, value: string): UploadFileInput => {
	const data = encoder.encode(value);
	return { name, size: data.byteLength, mimeType: 'text/plain', data };
};

async function readAll(stream: ReadableStream<Uint8Array>): Promise<string> {
	const reader = stream.getReader();
	const chunks: Uint8Array[] = [];
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		if (value) chunks.push(value);
	}
	return new TextDecoder().decode(Buffer.concat(chunks));
}

function expectedCompositePrefix(fixture: UploadConformanceFixture): string {
	const collectionPrefix = fixture.keyPrefix ?? '';
	const documentPrefix = fixture.documentPrefix ?? '';
	if (!documentPrefix) return collectionPrefix;
	const composite = Boolean(
		fixture.collection.upload && typeof fixture.collection.upload === 'object' && fixture.collection.upload.useCompositePrefixes,
	);
	if (!collectionPrefix || composite) return [collectionPrefix, documentPrefix].filter(Boolean).join('/');
	if (documentPrefix === collectionPrefix || documentPrefix.startsWith(`${collectionPrefix}/`)) return documentPrefix;
	return `${collectionPrefix}/${documentPrefix}`;
}

/**
 * Suite de conformidad de `UploadStorageAdapter`: cualquier adapter (local o externo)
 * debe cumplir el mismo ciclo store/read/serve/replace/remove a través del runtime.
 */
export async function runUploadConformance(fixture: UploadConformanceFixture): Promise<UploadConformanceResult> {
	const { collection, config, flexicms, readRaw } = fixture;
	const slug = collection.slug;
	const adapter = collection.upload && typeof collection.upload === 'object' ? collection.upload.adapter : undefined;
	const result: UploadConformanceResult = { label: fixture.label, passed: 0, failed: 0, failures: [], notes: [] };

	const check = async (name: string, run: () => Promise<void> | void): Promise<void> => {
		try {
			await run();
			result.passed += 1;
			console.log(`  PASS ${name}`);
		} catch (error) {
			result.failed += 1;
			const detail = error instanceof Error ? error.message : String(error);
			result.failures.push({ check: name, detail });
			console.log(`  FAIL ${name} -> ${detail}`);
		}
	};

	const request = (path: string) => new Request(`http://localhost${path}`);
	const readText = async (key: string, storageAdapter?: string): Promise<string | null> => {
		const read = await readUpload({ collection, storageKey: key, storageAdapter });
		return read ? readAll(read.stream) : null;
	};
	const storageKeyOf = async (id: unknown): Promise<{ key: string; adapter?: string }> => {
		const raw = await readRaw(String(id));
		return { key: String(raw?.storageKey), adapter: typeof raw?.storageAdapter === 'string' ? raw.storageAdapter : undefined };
	};
	const asDoc = (result: Document | UpdateResult): Document => result as Document;

	const created = await flexicms.create({
		collection: slug, data: { alt: 'conformance' }, file: uploadConformanceFile('conformance.txt', 'conformance body'),
	});
	const createdRaw = await readRaw(String(created.id));
	const createdKey = String(createdRaw?.storageKey);

	await check('create persiste el objeto y no filtra storageKey', () => {
		assert.equal('storageKey' in created, false);
		assert.equal('storageAdapter' in created, false);
		assert.equal(created.url, `/api/${slug}/${created.id}/file/conformance.txt`);
		assert.equal(typeof createdRaw?.storageKey, 'string');
		assert.equal(createdRaw?.storageAdapter, adapter?.name ?? 'local');
	});

	await check('readUpload devuelve los bytes, el contentType y el tamaño', async () => {
		const read = await readUpload({ collection, storageKey: createdKey, storageAdapter: String(createdRaw?.storageAdapter) });
		assert.ok(read, 'el objeto almacenado debe existir');
		assert.equal(read!.contentType ?? 'text/plain', 'text/plain');
		assert.equal(read!.contentLength ?? 'conformance body'.length, 'conformance body'.length);
		assert.equal(await readAll(read!.stream), 'conformance body');
	});

	await check('readUpload devuelve null para una key ausente', async () => {
		assert.equal(await readText(`missing/${createdKey}`), null);
	});

	await check('serving entrega el archivo con status 200', async () => {
		const response = await serveUploadFile({
			collection, config, flexicms, id: String(created.id), filename: 'conformance.txt',
			request: request(String(created.url)), user: null,
		});
		assert.equal(response.status, 200);
		assert.equal(await response.text(), 'conformance body');
	});

	await check('los storageKey respetan el prefijo configurado', async () => {
		if (!fixture.keyPrefix) return;
		assert.ok(createdKey.startsWith(`${fixture.keyPrefix}/`), `esperaba ${fixture.keyPrefix}/… y recibí ${createdKey}`);
	});

	await check('el prefijo de documento se compone según useCompositePrefixes', async () => {
		if (!fixture.keyPrefix || !fixture.documentPrefix) return;
		const compositeDoc = await flexicms.create({
			collection: slug, data: { prefix: fixture.documentPrefix },
			file: uploadConformanceFile('composite.txt', 'composite body'),
		});
		const { key, adapter: compositeAdapter } = await storageKeyOf(compositeDoc.id);
		const expected = expectedCompositePrefix(fixture);
		assert.ok(key.startsWith(`${expected}/`), `esperaba ${expected}/… y recibí ${key}`);
		assert.equal(await readText(key, compositeAdapter), 'composite body');
		await flexicms.delete({ collection: slug, id: String(compositeDoc.id) });
	});

	await check('replace escribe una key nueva y elimina la anterior', async () => {
		const replaced = asDoc(await flexicms.update({
			collection: slug, id: String(created.id), data: {},
			file: uploadConformanceFile('conformance.txt', 'replaced body'),
		}));
		const { key, adapter: replacedAdapter } = await storageKeyOf(replaced.id);
		assert.notEqual(key, createdKey);
		assert.equal(await readText(createdKey, String(createdRaw?.storageAdapter)), null);
		assert.equal(await readText(key, replacedAdapter), 'replaced body');
	});

	await check('removeUploadFile borra el binario y conserva el documento', async () => {
		const target = await flexicms.create({ collection: slug, data: {}, file: uploadConformanceFile('remove.txt', 'remove me') });
		const { key, adapter: targetAdapter } = await storageKeyOf(target.id);
		const withoutFile = await flexicms.removeUploadFile({ collection: slug, id: String(target.id) });
		assert.equal((withoutFile as Record<string, unknown>).filename, null);
		assert.equal('storageKey' in (withoutFile as Record<string, unknown>), false);
		assert.ok(await readRaw(String(target.id)), 'el documento debe sobrevivir');
		assert.equal(await readText(key, targetAdapter), null);
	});

	await check('removeUpload es idempotente ante objetos ausentes', async () => {
		await removeUpload({ collection, storageKey: 'does/not/exist.txt' });
	});

	await check('borrar el documento elimina el objeto', async () => {
		const target = await flexicms.create({ collection: slug, data: {}, file: uploadConformanceFile('cascade.txt', 'cascade') });
		const { key, adapter: targetAdapter } = await storageKeyOf(target.id);
		await flexicms.delete({ collection: slug, id: String(target.id) });
		assert.equal(await readText(key, targetAdapter), null);
	});

	await check('un storageAdapter ajeno exige migración explícita', async () => {
		await assert.rejects(
			readUpload({ collection, storageKey: createdKey, storageAdapter: 'otro-adapter' }),
			/migrat|configured/i,
		);
	});

	if (!adapter) {
		result.notes.push('storage local: generateURL no aplica');
	} else if (typeof adapter.generateURL !== 'function') {
		result.notes.push(`${adapter.name} no declara generateURL: sin opt-in la URL pública es la ruta proxy`);
	} else {
		await check('generateURL devuelve una URL estable que referencia el objeto', async () => {
			const args = { collection: slug, id: String(created.id), key: createdKey };
			const url = await adapter.generateURL!(args);
			assert.equal(typeof url, 'string');
			assert.ok(url.length > 0, 'generateURL no puede devolver una URL vacía');
			assert.ok(url.includes(createdKey.split('/').pop()!), `la URL debe referenciar el objeto: ${url}`);
			assert.equal(await adapter.generateURL!(args), url);
		});
		await check('generateURL solo se usa con disableAccessControl: true', async () => {
			assert.equal(externalURLAdapter(collection), undefined, 'sin opt-in el runtime no publica URLs externas');
			assert.equal(externalURLAdapter({ ...collection, upload: { adapter, disableAccessControl: true } })?.name, adapter.name);
		});
		result.notes.push('generateURL declarado: se consume con disableAccessControl: true, con redirect 302/308 en el proxy');
	}

	await check('la suite deja el storage sin objetos huérfanos', async () => {
		const { key, adapter: orphanAdapter } = await storageKeyOf(created.id);
		await flexicms.delete({ collection: slug, id: String(created.id) });
		assert.equal(await readText(key, orphanAdapter), null);
	});

	return result;
}
