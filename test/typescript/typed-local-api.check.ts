/**
 * Verificación compile-time del cableado `GeneratedTypes` ↔ Local API
 * (typescript/generating-types R7). No se ejecuta: `tsc -p test/typescript`
 * comprueba los tipos y las aserciones `@ts-expect-error`.
 */
import type { FlexiCms } from '@flexicms/core/flexi';
import type { Collection, RelationshipFieldType, UploadFieldType } from '@flexicms/core/flexi/types';
import type { Generated } from './fixtures/flexicms-types';
import './fixtures/flexicms-types';

declare const flexicms: FlexiCms;

async function checkCollections(): Promise<void> {
	const found = await flexicms.find({ collection: 'posts' });
	const first = found.docs[0];
	if (first) {
		const title: { en?: string; es?: string } = first.title;
		const author: string | { id: string } | undefined = first.author;
		void title;
		void author;
	}
	const created = await flexicms.create({ collection: 'posts', data: { title: { en: 'Hi' }, author: 'u-1' } });
	const typedTitle: { en?: string; es?: string } = created.title;
	void typedTitle;
	// @ts-expect-error `title` es un mapa por locale, no un número
	await flexicms.create({ collection: 'posts', data: { title: 42 } });
	// @ts-expect-error `coords` es una tupla [lng, lat]
	await flexicms.update({ collection: 'posts', data: { coords: 'bad' } });
}

async function checkGlobalsAndJobs(): Promise<void> {
	const settings = await flexicms.findGlobal({ slug: 'settings' });
	const theme: string | undefined = settings.theme;
	void theme;
	const emailInput: Generated['tasks']['send-email']['input'] = { to: 'a@example.com' };
	const emailOutput: Generated['tasks']['send-email']['output'] = { sent: true };
	const nightlyInput: Generated['workflows']['nightly']['input'] = { date: '2026-12-12' };
	void emailInput;
	void emailOutput;
	void nightlyInput;
	// @ts-expect-error `to` debe ser email (string)
	const invalid: Generated['tasks']['send-email']['input'] = { to: 42 };
	void invalid;
}

function checkRelationToTargets(): void {
	const validSingle: RelationshipFieldType = { name: 'author', type: 'relationship', relationTo: 'posts' };
	const validMany: RelationshipFieldType = {
		name: 'related',
		type: 'relationship',
		relationTo: ['posts', 'users'],
		hasMany: true,
	};
	const validUpload: UploadFieldType = { name: 'cover', type: 'upload', relationTo: 'posts' };
	void validSingle;
	void validMany;
	void validUpload;

	// @ts-expect-error `caca` no existe en las colecciones generadas
	const invalidSingle: RelationshipFieldType = { name: 'related', type: 'relationship', relationTo: 'caca' };
	// @ts-expect-error `caca` no existe en las colecciones generadas
	const invalidMany: RelationshipFieldType = { name: 'related', type: 'relationship', relationTo: ['posts', 'caca'] };
	// @ts-expect-error el destino de upload también debe ser una colección generada
	const invalidUpload: UploadFieldType = { name: 'cover', type: 'upload', relationTo: ['users', 'caca'] };
	void invalidSingle;
	void invalidMany;
	void invalidUpload;

	const collection: Collection = {
		slug: 'posts',
		fields: [
			{ name: 'related', type: 'relationship', relationTo: ['posts', 'users'] },
			// @ts-expect-error `caca` no existe en las colecciones generadas
			{ name: 'broken', type: 'relationship', relationTo: ['posts', 'caca'] },
		],
	};
	void collection;
}

void checkCollections;
void checkGlobalsAndJobs;
void checkRelationToTargets;
