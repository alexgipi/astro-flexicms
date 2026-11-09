import { it, expect } from 'vitest';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import type { Collection, FlexiCmsConfig, UploadFileInput } from '@flexicms/core/flexi';
import { APIError, createFlexicms } from '@flexicms/core/local-api';
import { flattenContainerFields } from '@flexicms/core/layout';
import { injectUploadFields } from '@flexicms/core/uploads/runtime';
import { createUploadKey, normalizeUploadPrefix, readLocalUpload, resolveUploadPrefix } from '@flexicms/core/uploads/storage';
import { MemoryDatabase } from '../../__helpers/memory-db';
import type { Document, UpdateResult } from '@flexicms/core/local-api';

it('uploads: prefijos de clave por colección y documento', async () => {


/** Aserción con nombre: el fallo lo reporta Vitest, no un contador propio. */
function ok(name: string, condition: boolean, detail = ''): void {
	expect(condition, detail === '' ? name : `${name} — ${detail}`).toBe(true);
}

function throws(name: string, run: () => unknown, pattern: RegExp): void {
	try {
		run();
		ok(name, false, 'no lanzo');
	} catch (error) {
		ok(name, pattern.test(error instanceof Error ? error.message : String(error)), error instanceof Error ? error.message : String(error));
	}
}

const encoder = new TextEncoder();
const file = (name: string, value: string): UploadFileInput => {
	const data = encoder.encode(value);
	return { name, size: data.byteLength, mimeType: 'text/plain', data };
};

function normalizeChecks(): void {
	ok('normalizeUploadPrefix: undefined y vacio producen cadena vacia', normalizeUploadPrefix(undefined) === '' && normalizeUploadPrefix('') === '');
	ok('normalizeUploadPrefix: colapsa separadores redundantes', normalizeUploadPrefix('media//images/') === 'media/images');
	ok('normalizeUploadPrefix: normaliza NFKC y sanea separadores no permitidos', normalizeUploadPrefix('\ufb01les/á b/%41') === 'files/á_b/_41');
	throws('normalizeUploadPrefix: rechaza rutas absolutas', () => normalizeUploadPrefix('/etc/passwd'), /relative paths/);
	throws('normalizeUploadPrefix: rechaza separadores Windows', () => normalizeUploadPrefix('media\\images'), /relative paths/);
	throws('normalizeUploadPrefix: rechaza NUL', () => normalizeUploadPrefix('media\0images'), /relative paths/);
	throws('normalizeUploadPrefix: rechaza traversal', () => normalizeUploadPrefix('media/../images'), /traversal/);
	throws('normalizeUploadPrefix: rechaza segmentos "."', () => normalizeUploadPrefix('media/./images'), /traversal/);
}

function resolveChecks(): void {
	ok('resolveUploadPrefix: sin prefixes devuelve vacio', resolveUploadPrefix() === '');
	ok('resolveUploadPrefix: solo coleccion', resolveUploadPrefix('media') === 'media');
	ok('resolveUploadPrefix: solo documento', resolveUploadPrefix(undefined, 'gallery') === 'gallery');
	ok('resolveUploadPrefix: anida el documento bajo la coleccion', resolveUploadPrefix('media', 'gallery') === 'media/gallery');
	ok('resolveUploadPrefix: un documento ya dentro de la coleccion se usa tal cual', resolveUploadPrefix('media', 'media/gallery') === 'media/gallery');
	ok('resolveUploadPrefix: documento igual a la coleccion no se duplica', resolveUploadPrefix('media', 'media') === 'media');
	ok('resolveUploadPrefix: useCompositePrefixes siempre combina', resolveUploadPrefix('media', 'media/gallery', true) === 'media/media/gallery');
	ok('resolveUploadPrefix: normaliza la coleccion antes de componer', resolveUploadPrefix('media/', 'gallery/') === 'media/gallery');
	ok('resolveUploadPrefix: documento vacio conserva la coleccion', resolveUploadPrefix('media', '') === 'media');
	throws('resolveUploadPrefix: propaga el rechazo de traversal del documento', () => resolveUploadPrefix('media', '../escape'), /traversal/);
}

function keyChecks(): void {
	const first = createUploadKey('photo.png', 'media/gallery');
	const second = createUploadKey('photo.png', 'media/gallery');
	ok('createUploadKey: antepone el prefijo normalizado', first.startsWith('media/gallery/') && first.endsWith('.png'), first);
	ok('createUploadKey: no reutiliza el nombre original como identidad', first !== second && !first.includes('photo'));
	ok('createUploadKey: descarta el nombre original con espacios', createUploadKey('payload.exe ', 'media').endsWith('.exe'), createUploadKey('payload.exe ', 'media'));
	ok('createUploadKey: sin prefijo genera una key en la raiz', !createUploadKey('photo.png').includes('/'));
}

function injectionChecks(): void {
	const withPrefix = injectUploadFields({ slug: 'media', labels: { singular: 'Media', plural: 'Media' }, upload: { prefix: 'media' }, fields: [] } as Collection);
	const withComposite = injectUploadFields({ slug: 'media', labels: { singular: 'Media', plural: 'Media' }, upload: { useCompositePrefixes: true }, fields: [] } as Collection);
	const withoutPrefix = injectUploadFields({ slug: 'media', labels: { singular: 'Media', plural: 'Media' }, upload: { staticDir: 'uploads' }, fields: [] } as Collection);
	const names = (collection: Collection) => flattenContainerFields(collection.fields).map((field) => field.name);
	ok('injectUploadFields: anade la columna prefix con upload.prefix', names(withPrefix).includes('prefix'));
	ok('injectUploadFields: anade la columna prefix con useCompositePrefixes', names(withComposite).includes('prefix'));
	ok('injectUploadFields: omite prefix cuando no hay prefixes configurados', !names(withoutPrefix).includes('prefix'));
	ok('injectUploadFields: prefix es un campo de texto editable', names(withPrefix).includes('filename') && flattenContainerFields(withPrefix.fields).find((field) => field.name === 'prefix')?.type === 'text');
}

async function runtimeChecks(root: string): Promise<void> {
	const db = new MemoryDatabase();
	const localDir = join(root, 'prefixed');
	const config: FlexiCmsConfig = {
		name: 'prefix-test',
		db,
		collections: [
			{ slug: 'prefixed-media', labels: { singular: 'Prefixed Media', plural: 'Prefixed Media' }, access: { read: () => true }, upload: { staticDir: localDir, prefix: 'media' }, fields: [] },
			{ slug: 'nested-media', labels: { singular: 'Nested Media', plural: 'Nested Media' }, access: { read: () => true }, upload: { staticDir: join(root, 'nested'), prefix: 'media/images' }, fields: [] },
			{ slug: 'sized-media', labels: { singular: 'Sized Media', plural: 'Sized Media' }, access: { read: () => true }, upload: { staticDir: join(root, 'sized'), prefix: 'media', imageSizes: { thumbnail: { width: 4, height: 4 } } }, fields: [] },
		],
	};
	const flexicms = createFlexicms(config);
	const collection = (slug: string) => config.collections.find((entry) => entry.slug === slug)!;
	const storageKey = async (slug: string, id: unknown) => String((await db.get(slug, String(id)))?.storageKey);
	const asDoc = (result: Document | UpdateResult) => result as Document;

	const legacy = await flexicms.create({ collection: 'prefixed-media', data: { prefix: 'legacy/place' }, file: file('legacy.txt', 'legacy') });
	const legacyKey = await storageKey('prefixed-media', legacy.id);
	ok('runtime: el prefijo de documento se anida bajo el de coleccion', legacyKey.startsWith('media/legacy/place/'), legacyKey);
	ok('runtime: el prefijo se persiste normalizado en el documento', (await db.get('prefixed-media', String(legacy.id)))?.prefix === 'legacy/place');

	const withoutPrefix = await flexicms.create({ collection: 'prefixed-media', data: {}, file: file('plain.txt', 'plain') });
	const plainKey = await storageKey('prefixed-media', withoutPrefix.id);
	ok('runtime: sin prefijo de documento solo aplica el de coleccion', plainKey.startsWith('media/') && plainKey.split('/').length === 2, plainKey);

	const nested = await flexicms.create({ collection: 'nested-media', data: { prefix: 'media/images/inner' }, file: file('nested.txt', 'nested') });
	const nestedKey = await storageKey('nested-media', nested.id);
	ok('runtime: un documento ya dentro del prefijo no se duplica', nestedKey.startsWith('media/images/inner/') && !nestedKey.startsWith('media/images/media/'), nestedKey);

	const sized = await flexicms.create({ collection: 'sized-media', data: { prefix: 'gallery' }, file: file('sized.txt', 'sized') });
	const sizedRaw = await db.get('sized-media', String(sized.id));
	const sizedSizes = (sizedRaw?.sizes ?? {}) as Record<string, Record<string, unknown>>;
	ok('runtime: las variantes tambien respetan el prefijo', Object.values(sizedSizes).every((variant) => String(variant.storageKey).startsWith('media/gallery/')), JSON.stringify(Object.keys(sizedSizes)));

	let traversalError: unknown = null;
	try {
		await flexicms.create({ collection: 'prefixed-media', data: { prefix: '../escape' }, file: file('traversal.txt', 'nope') });
	} catch (error) {
		traversalError = error;
	}
	ok('runtime: un prefijo con traversal se rechaza al crear', traversalError instanceof APIError && /traversal/.test(traversalError.message), String(traversalError));
	ok('runtime: el rechazo de traversal no persiste documento', (await db.count('prefixed-media')) === 2, String(await db.count('prefixed-media')));

	collection('prefixed-media').upload = { staticDir: localDir, prefix: 'media-v2' };
	const servedAfterPrefixChange = await flexicms.findByID({ collection: 'prefixed-media', id: String(legacy.id) });
	ok('backward compat: el documento sigue legible tras cambiar upload.prefix', servedAfterPrefixChange?.filename === 'legacy.txt', String(servedAfterPrefixChange?.filename));
	const replaced = asDoc(await flexicms.update({ collection: 'prefixed-media', id: String(legacy.id), data: {}, file: file('legacy.txt', 'legacy v2') }));
	const replacedKey = await storageKey('prefixed-media', replaced.id);
	ok('backward compat: el reemplazo escribe bajo el prefijo vigente', replacedKey.startsWith('media-v2/'), replacedKey);
	ok('backward compat: el reemplazo limpia la ubicacion previa', replacedKey !== legacyKey);
	ok('backward compat: el objeto previo ya no existe en disco', (await readLocalUpload(legacyKey, { collectionSlug: 'prefixed-media', staticDir: localDir })) === null, legacyKey);
	ok('backward compat: el objeto nuevo si existe en disco', (await readLocalUpload(replacedKey, { collectionSlug: 'prefixed-media', staticDir: localDir })) !== null, replacedKey);

	await flexicms.delete({ collection: 'prefixed-media', id: String(legacy.id) });
	ok('backward compat: borrar el documento elimina el objeto con el prefijo vigente', (await readLocalUpload(replacedKey, { collectionSlug: 'prefixed-media', staticDir: localDir })) === null, replacedKey);
}

async function main(): Promise<void> {
	normalizeChecks();
	resolveChecks();
	keyChecks();
	injectionChecks();
	const root = await mkdtemp(join(tmpdir(), 'flexicms-prefixes-'));
	try {
		await runtimeChecks(root);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
	
}

void main().catch((error) => {
	console.error(error);
});
});
