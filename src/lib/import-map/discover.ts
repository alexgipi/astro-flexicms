import type { Collection, CollectionField, FlexiCmsConfig, Global } from '../flexi/types';
import { flattenContainerFields } from '../layout';
import { normalizeRef } from './normalize';

export interface DiscoveredComponent {
	raw: string;
	normalizedKey: string;
	modulePath: string;
	exportName: string;
}

function collectFromField(field: CollectionField, out: Map<string, string>, path: string) {
	const admin = (field as { admin?: { components?: { Field?: string; beforeInput?: string | string[]; afterInput?: string | string[] } } }).admin;
	const comps = admin?.components;
	if (!comps) return;
	const add = (v: string | string[] | undefined, slot: string) => {
		if (!v) return;
		const arr = Array.isArray(v) ? v : [v];
		for (const item of arr) if (typeof item === 'string' && !out.has(item)) out.set(item, `${path}.admin.components.${slot}`);
	};
	add(comps.Field, 'Field');
	add(comps.beforeInput, 'beforeInput');
	add(comps.afterInput, 'afterInput');
}

export function discoverComponents(config: FlexiCmsConfig): DiscoveredComponent[] {
	const refs = new Map<string, string>();

	const walkFields = (fields: CollectionField[] | undefined, basePath: string) => {
		if (!fields) return;
		for (const f of fields) {
			const fieldPath = `${basePath}.${(f as { name?: string }).name ?? 'field'}`;
			collectFromField(f, refs, fieldPath);
			const nested = (f as { fields?: CollectionField[] }).fields;
			if (nested) walkFields(nested, fieldPath);
			const tabs = (f as { tabs?: { fields?: CollectionField[] }[] }).tabs;
			if (tabs) for (const t of tabs) walkFields(t.fields, fieldPath);
			const blocks = (f as { blocks?: { fields?: CollectionField[] }[] }).blocks;
			if (blocks) for (const b of blocks) walkFields(b.fields, fieldPath);
		}
	};

	for (const c of config.collections ?? []) {
		walkFields(c.fields as CollectionField[], c.slug);
	}
	for (const g of config.globals ?? []) {
		walkFields(g.fields as CollectionField[], g.slug);
	}

	const result: DiscoveredComponent[] = [];
	const seen = new Set<string>();
	for (const [raw, location] of refs) {
		let n;
		try { n = normalizeRef(raw); } catch (e) {
			const loc = location; // e.g. variants.options.admin.components.Field
		const parts = loc.split('.');
		const collection = parts[0];
		const field = parts[1];
		const slot = parts.slice(2).join('.');
		throw new Error(`${(e as Error).message}\n  -> Collection: ${collection}, Field: ${field}, Slot: ${slot}`);
		}
		if (seen.has(n.key)) continue;
		seen.add(n.key);
		result.push({
			raw,
			normalizedKey: n.key,
			modulePath: n.modulePath,
			exportName: n.exportName,
		});
	}
	return result.sort((a, b) => a.normalizedKey.localeCompare(b.normalizedKey));
}