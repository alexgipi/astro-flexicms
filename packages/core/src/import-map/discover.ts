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
	const admin = (field as {
		admin?: {
			components?: {
				Field?: string | false;
				beforeInput?: string | string[];
				afterInput?: string | string[];
				Cell?: string;
				Label?: string;
				Error?: string;
				Description?: string;
			};
		};
	}).admin;
	const comps = admin?.components;
	if (!comps) return;
	const add = (v: string | string[] | false | undefined, slot: string) => {
		if (!v) return;
		const arr = Array.isArray(v) ? v : [v];
		for (const item of arr) if (typeof item === 'string' && !out.has(item)) out.set(item, `${path}.admin.components.${slot}`);
	};
	add(comps.Field, 'Field');
	add(comps.beforeInput, 'beforeInput');
	add(comps.afterInput, 'afterInput');
	add(comps.Cell, 'Cell');
	add(comps.Label, 'Label');
	add(comps.Error, 'Error');
	add(comps.Description, 'Description');
}

function collectFromRootComponents(components: any, out: Map<string, string>) {
	if (!components) return;
	const add = (v: string | string[] | false | undefined, slot: string) => {
		if (!v) return;
		const arr = Array.isArray(v) ? v : [v];
		for (const item of arr) if (typeof item === 'string' && !out.has(item)) out.set(item, `admin.components.${slot}`);
	};
	const insertionSlots = ['actions', 'afterDashboard', 'afterLogin', 'afterNavLinks', 'beforeDashboard', 'beforeLogin', 'beforeNavLinks', 'header', 'settingsMenu'];
	for (const slot of insertionSlots) add(components[slot], slot);
	add(components.Nav, 'Nav');
	if (components.graphics) {
		add(components.graphics.Icon, 'graphics.Icon');
		add(components.graphics.Logo, 'graphics.Logo');
	}
	if (components.logout) {
		add(components.logout.Button, 'logout.Button');
	}
	add(components.providers, 'providers');
}

function collectFromAdminChat(chat: any, out: Map<string, string>) {
	const widgets = chat?.toolWidgets;
	if (!widgets || typeof widgets !== 'object' || Array.isArray(widgets)) return;
	for (const [toolName, ref] of Object.entries(widgets)) {
		if (typeof ref === 'string' && ref.trim() !== '' && !out.has(ref)) {
			out.set(ref, `admin.chat.toolWidgets.${toolName}`);
		}
	}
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

	collectFromRootComponents((config as any).admin?.components, refs);
	collectFromAdminChat((config as any).admin?.chat, refs);

	const result: DiscoveredComponent[] = [];
	const seen = new Set<string>();
	for (const [raw, location] of refs) {
		let n;
		try { n = normalizeRef(raw); } catch (e) {
			throw new Error(`${(e as Error).message}\n  -> ${location}`);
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