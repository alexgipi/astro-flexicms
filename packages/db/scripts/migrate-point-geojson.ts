import { MongoClient } from 'mongodb';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

import { flattenContainerFields } from '@flexicms/core/layout';
import { pointValidatorSpec } from '@flexicms/db/mongo';


/**
 * Migración de storage de campos `point` (specs/fields/point, geo-operators R5):
 * convierte los valores almacenados como arrays `[lng, lat]` a GeoJSON
 * `{ type: 'Point', coordinates: [lng, lat] }` y actualiza el validator de la
 * colección (`collMod`) para que acepte el nuevo formato.
 *
 * Solo usa el adapter Mongo real (NO es idempotente por colección si un campo
 * ya está en GeoJSON: se salta puntos `{type:'Point'}`).
 *
 *  RUN: pnpm tsx scripts/migrate-point-geojson.ts
 */
const URI = process.env.MONGO_URI ?? 'mongodb://127.0.0.1:27017';
const DB = process.env.MONGO_DB ?? 'flexicms';

const isLegacyArrayPoint = (value: unknown): boolean =>
	Array.isArray(value) &&
	value.length === 2 &&
	value.every((n) => typeof n === 'number' && Number.isFinite(n));

async function main(): Promise<void> {
	const cfgPath = path.join(process.cwd(), 'flexicms.config.ts');
	const mod = await import(pathToFileURL(cfgPath).href);
	const config = mod.default ?? mod;
	const client = new MongoClient(URI);
	await client.connect();
	try {
		const db = client.db(DB);

		const pointFields = new Map<string, string[]>();
		for (const col of config.collections ?? []) {
			const names = flattenContainerFields(col.fields)
				.filter((f) => f.type === 'point')
				.map((f) => f.name);
			if (names.length > 0) pointFields.set(col.slug, names);
		}
		if (pointFields.size === 0) {
			console.log('Ningún campo point en la config; nada que migrar.');
			return;
		}

		for (const [slug, fields] of pointFields) {
			const exists = await db
				.listCollections({ name: slug })
				.toArray()
				.then((list) => list.length > 0);
			if (!exists) {
				console.log(`- [${slug}] no existe como colección; skip`);
				continue;
			}
			const coll = db.collection(slug);

			let converted = 0;
			for (const field of fields) {
				const cursor = coll.find({ [field]: { $type: 'array' } });
				for await (const doc of cursor) {
					const value = (doc as Record<string, unknown>)[field];
					if (!isLegacyArrayPoint(value)) continue;
					const [lng, lat] = value as [number, number];
					await coll.updateOne(
						{ _id: doc._id },
						{ $set: { [field]: { type: 'Point', coordinates: [lng, lat] } } },
					);
					converted += 1;
				}
			}
			console.log(`- [${slug}] campos point ${fields.join(', ')}: ${converted} puntos convertidos`);

			const info = await db.command({ listCollections: 1, filter: { name: slug } });
			const schema = (info.cursor?.firstBatch?.[0] as
				| { options?: { validator?: { $jsonSchema?: { required?: string[]; properties?: Record<string, unknown> } } } }
				| undefined)?.options?.validator?.$jsonSchema;
			const properties = schema?.properties ?? {};
			let changed = false;
			for (const field of fields) {
				if (JSON.stringify(properties[field]) !== JSON.stringify(pointValidatorSpec())) {
					properties[field] = pointValidatorSpec();
					changed = true;
				}
			}
			if (changed) {
				await db.command({
					collMod: slug,
					validator: {
						$jsonSchema: {
							bsonType: 'object',
							required: schema?.required ?? ['id'],
							properties,
						},
					},
				});
				console.log(`  validator ${slug} actualizado para campos point`);
			}
		}

		console.log('Migración GeoJSON de puntos completada.');
	} finally {
		await client.close();
	}
}

void main().catch((error) => {
	console.error(error);
	process.exit(1);
});