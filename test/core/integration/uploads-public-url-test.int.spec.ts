import { it } from 'vitest';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import type { Collection, FlexiCmsConfig, UploadFileInput, UploadStorageAdapter } from '@flexicms/core/flexi';
import { createFlexicms } from '@flexicms/core/local-api';
import { addUploadURL, adminThumbnailURL, externalURLAdapter } from '@flexicms/core/uploads/runtime';
import { serveUploadFile } from '@flexicms/core/uploads/endpoint';
import { MemoryDatabase } from '../../__helpers/memory-db';

const file = (name: string, value: string): UploadFileInput => {
	const data = new TextEncoder().encode(value);
	return { name, size: data.byteLength, mimeType: 'text/plain', data };
};

/** Store en memoria con el contrato mínimo de `UploadStorageAdapter`. */
class BaseAdapter implements UploadStorageAdapter {
	name = 'base';
	protected objects = new Map<string, string>();

	async put(args: { collection: string; key: string; file: UploadFileInput }): Promise<void> {
		this.objects.set(args.key, new TextDecoder().decode(args.file.data));
	}

	async get(args: { collection: string; key: string }): Promise<{ stream: ReadableStream<Uint8Array>; contentType?: string } | null> {
		const body = this.objects.get(args.key);
		if (body === undefined) return null;
		return {
			stream: new ReadableStream<Uint8Array>({
				start(controller) {
					controller.enqueue(new TextEncoder().encode(body));
					controller.close();
				},
			}),
			contentType: 'text/plain',
		};
	}

	async delete(args: { collection: string; key: string }): Promise<void> {
		this.objects.delete(args.key);
	}

}

/** Adapter de solo bytes: no implementa `generateURL`. */
class NoURLAdapter extends BaseAdapter {
	name = 'no-url';
}

/** Adapter que publica los objetos en un dominio propio. */
class PublicURLAdapter extends BaseAdapter {
	name = 'public-cdn';
	generated: string[] = [];

	generateURL(args: { collection: string; id: string | number; key: string }): string | Promise<string> {
		this.generated.push(args.key);
		return `https://cdn.test/${args.collection}/${args.key}`;
	}
}

/** Adapter cuyo `generateURL` es asíncrono (firmas de CDN reales). */
class AsyncURLAdapter extends BaseAdapter {
	name = 'async-cdn';

	async generateURL(args: { collection: string; id: string | number; key: string }): Promise<string> {
		await Promise.resolve();
		return `https://async.cdn.test/${args.collection}/${args.key}`;
	}
}

async function main(): Promise<void> {
	const root = await mkdtemp(join(tmpdir(), 'flexicms-public-url-'));
	try {
		const db = new MemoryDatabase();
		const adapter = new PublicURLAdapter();
		const plainAdapter = new NoURLAdapter();
		const asyncAdapter = new AsyncURLAdapter();
		const config: FlexiCmsConfig = {
			name: 'public-url-test',
			db,
			collections: [
				{ slug: 'public-media', labels: { singular: 'Public Media', plural: 'Public Media' }, access: { read: () => true }, upload: { adapter, disableAccessControl: true }, fields: [] },
				{ slug: 'optin-media', labels: { singular: 'Opt-in Media', plural: 'Opt-in Media' }, access: { read: () => true }, upload: { adapter }, fields: [] },
				{ slug: 'off-media', labels: { singular: 'Off Media', plural: 'Off Media' }, access: { read: () => true }, upload: { adapter, disableAccessControl: false }, fields: [] },
				{ slug: 'private-media', labels: { singular: 'Private Media', plural: 'Private Media' }, upload: { adapter, disableAccessControl: true }, fields: [] },
				{ slug: 'nourl-media', labels: { singular: 'No URL Media', plural: 'No URL Media' }, access: { read: () => true }, upload: { adapter: plainAdapter, disableAccessControl: true }, fields: [] },
				{ slug: 'local-media', labels: { singular: 'Local Media', plural: 'Local Media' }, access: { read: () => true }, upload: { staticDir: join(root, 'local'), disableAccessControl: true }, fields: [] },
				{ slug: 'async-media', labels: { singular: 'Async Media', plural: 'Async Media' }, access: { read: () => true }, 			upload: { adapter: asyncAdapter, disableAccessControl: true, imageSizes: { thumbnail: { width: 10, height: 10 } } }, fields: [] },
			],
		};
		const flexicms = createFlexicms(config);
		const collection = (slug: string) => config.collections.find((entry) => entry.slug === slug)!;
		const rawOf = (slug: string) => (id: unknown) => db.get(slug, String(id));
		const request = (path: string) => new Request(`http://localhost${path}`);

		const publicDoc = await flexicms.create({ collection: 'public-media', data: {}, file: file('public.txt', 'public body') });
		const publicRaw = await rawOf('public-media')(publicDoc.id);
		const publicKey = String(publicRaw?.storageKey);
		const expectedURL = `https://cdn.test/public-media/${publicKey}`;

		assert.equal(externalURLAdapter(collection('public-media'))?.name, 'public-cdn', 'con disableAccessControl el adapter expone generateURL');
		assert.equal(publicDoc.url, expectedURL, 'doc.url usa la URL externa con disableAccessControl: true');
		assert.equal(publicDoc.url?.includes('proxy'), false);

		const publicRead = await flexicms.findByID({ collection: 'public-media', id: String(publicDoc.id) });
		assert.equal(publicRead?.url, expectedURL, 'findByID mantiene la URL externa');

		const reRead = await flexicms.findByID({ collection: 'public-media', id: String(publicDoc.id), showHiddenFields: true });
		assert.equal(reRead?.url, expectedURL, 'la URL externa no depende de showHiddenFields');
		assert.equal('storageKey' in (reRead ?? {}), true, 'showHiddenFields sigue exponiendo las claves internas');

		const served = await serveUploadFile({
			collection: collection('public-media'), config, flexicms, id: String(publicDoc.id), filename: 'public.txt',
			request: request(String(publicDoc.url ?? '/api/public-media/x/file/public.txt')), user: null,
		});
		assert.equal(served.status, 302, 'el proxy redirige a la URL externa');
		assert.equal(served.headers.get('location'), expectedURL);

		const staleName = await serveUploadFile({
			collection: collection('public-media'), config, flexicms, id: String(publicDoc.id), filename: 'old.txt',
			request: request(`/api/public-media/${publicDoc.id}/file/old.txt`), user: null,
		});
		assert.equal(staleName.status, 308, 'un filename obsoleto canonicaliza con 308 hacia la URL externa');
		assert.equal(staleName.headers.get('location'), expectedURL);

		const privateDoc = await flexicms.create({ collection: 'private-media', data: {}, file: file('private.txt', 'private body') });
		const privateServed = await serveUploadFile({
			collection: collection('private-media'), config, flexicms, id: String(privateDoc.id), filename: 'private.txt',
			request: request(`/api/private-media/${privateDoc.id}/file/private.txt`), user: null,
		});
		assert.equal(privateServed.status, 403, 'disableAccessControl no salta el access read del proxy');

		const optinDoc = await flexicms.create({ collection: 'optin-media', data: {}, file: file('optin.txt', 'optin body') });
		assert.equal(externalURLAdapter(collection('optin-media')), undefined, 'sin opt-in no hay adapter de URL externa');
		assert.equal(optinDoc.url, `/api/optin-media/${optinDoc.id}/file/optin.txt`, 'sin opt-in se conserva la ruta proxy');
		const optinServed = await serveUploadFile({
			collection: collection('optin-media'), config, flexicms, id: String(optinDoc.id), filename: 'optin.txt',
			request: request(String(optinDoc.url)), user: null,
		});
		assert.equal(optinServed.status, 200, 'sin opt-in el proxy sigue sirviendo bytes');
		assert.equal(await optinServed.text(), 'optin body');

		const offDoc = await flexicms.create({ collection: 'off-media', data: {}, file: file('off.txt', 'off body') });
		assert.equal(externalURLAdapter(collection('off-media')), undefined, 'disableAccessControl: false explícito no habilita URL externa');
		assert.equal(offDoc.url, `/api/off-media/${offDoc.id}/file/off.txt`);

		const nourlDoc = await flexicms.create({ collection: 'nourl-media', data: {}, file: file('nourl.txt', 'nourl body') });
		assert.equal(externalURLAdapter(collection('nourl-media')), undefined, 'sin generateURL no hay URL externa aunque haya opt-in');
		assert.equal(nourlDoc.url, `/api/nourl-media/${nourlDoc.id}/file/nourl.txt`);

		const localDoc = await flexicms.create({ collection: 'local-media', data: {}, file: file('local.txt', 'local body') });
		assert.equal(externalURLAdapter(collection('local-media')), undefined, 'el storage local no puede publicar URLs');
		assert.equal(localDoc.url, `/api/local-media/${localDoc.id}/file/local.txt`);

		const thumbCollection: Collection = {
			...collection('public-media'),
			upload: { adapter, disableAccessControl: true },
		};
		const thumbURL = await adminThumbnailURL(
			thumbCollection,
			{ ...publicRaw, id: publicDoc.id, mimeType: 'image/png' } as Record<string, unknown>,
			config,
		);
		assert.equal(thumbURL, expectedURL, 'adminThumbnail hereda la URL externa del original');

		const proxyThumbCollection: Collection = {
			...collection('optin-media'),
			upload: { adapter },
		};
		const proxyThumb = await adminThumbnailURL(
			proxyThumbCollection,
			{ id: optinDoc.id, storageKey: `optin-media/${optinDoc.id}.txt`, filename: 'optin.txt', mimeType: 'image/png' },
			config,
		);
		assert.equal(proxyThumb, `/api/optin-media/${optinDoc.id}/file/optin.txt`, 'adminThumbnail sin opt-in conserva la ruta proxy');

		const asyncDoc = await flexicms.create({ collection: 'async-media', data: {}, file: file('async.txt', 'async body') });
		const asyncRaw = await rawOf('async-media')(asyncDoc.id);
		const asyncKey = String(asyncRaw?.storageKey);
		assert.equal(asyncDoc.url, `https://async.cdn.test/async-media/${asyncKey}`, 'generateURL asíncrono se resuelve sin bloquear');
		const asyncServed = await serveUploadFile({
			collection: collection('async-media'), config, flexicms, id: String(asyncDoc.id), filename: 'async.txt',
			request: request(`/api/async-media/${asyncDoc.id}/file/async.txt`), user: null,
		});
		assert.equal(asyncServed.status, 302, 'el proxy redirige también con generateURL asíncrono');
		assert.equal(asyncServed.headers.get('location'), `https://async.cdn.test/async-media/${asyncKey}`);

		const sizedDoc = await addUploadURL(
			collection('public-media'),
			{
				id: publicDoc.id,
				filename: 'public.txt',
				storageKey: publicKey,
				sizes: {
					thumbnail: { filename: 'public-320x240.txt', storageKey: `${publicKey.replace(/\.txt$/, '-320x240.txt')}` },
					card: { filename: 'public-640x480.txt', storageKey: `${publicKey.replace(/\.txt$/, '-640x480.txt')}`, url: `https://cdn.test/legacy/${publicKey}` },
				},
			} as Record<string, unknown>,
			config,
		);
		const sized = sizedDoc.sizes as Record<string, Record<string, string>>;
		assert.equal(sized.thumbnail.url, `https://cdn.test/public-media/${publicKey.replace(/\.txt$/, '-320x240.txt')}`, 'las variantes también se resuelven contra la URL externa');
		assert.equal(sized.thumbnail.filename, 'public-thumbnail.txt', 'el nombre público de la variante deriva del sizeName');
		assert.equal('storageKey' in sized.thumbnail, false, 'las claves internas no se exponen en variantes');
		assert.equal(sized.card.url, `https://cdn.test/public-media/${publicKey.replace(/\.txt$/, '-640x480.txt')}`, 'generateURL tiene prioridad sobre un url persistido');

		const generatedCalls = adapter.generated.length;
		await flexicms.findByID({ collection: 'public-media', id: String(publicDoc.id) });
		assert.ok(adapter.generated.length > generatedCalls, 'generateURL se invoca al materializar la URL');

		await flexicms.delete({ collection: 'public-media', id: String(publicDoc.id) });
		await flexicms.delete({ collection: 'private-media', id: String(privateDoc.id) });
		await flexicms.delete({ collection: 'optin-media', id: String(optinDoc.id) });
		await flexicms.delete({ collection: 'off-media', id: String(offDoc.id) });
		await flexicms.delete({ collection: 'nourl-media', id: String(nourlDoc.id) });
		await flexicms.delete({ collection: 'local-media', id: String(localDoc.id) });
		await flexicms.delete({ collection: 'async-media', id: String(asyncDoc.id) });

		console.log('Public URL / disableAccessControl checks passed.');
	} finally {
		await rm(root, { recursive: true, force: true });
	}
}

it('uploads: public URL y disableAccessControl', async () => {
	await main();
});
