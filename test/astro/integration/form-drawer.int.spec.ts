import { describe, expect, it } from 'vitest';
import type { DatabaseAdapter, ListOptions, Where } from '@flexicms/db';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { ensureSchema, setFlexicmsConfig as setCoreConfig } from '@flexicms/core/collections';
import { getFlexicms } from '@flexicms/core/local-api';
import { setFlexicmsConfig } from '@flexicms/config';
import { POST as relatedForm } from '../../../packages/astro/src/pages/api/admin/related-form';

/**
 * form-drawer — prueba de integración del endpoint `/api/admin/related-form`:
 * fallback `drafts.validate` (sin crear documento ni selección prematura) y
 * ciclo polimórfico completo (create/edit por cada target permitido).
 */

class MemoryAdapter implements DatabaseAdapter {
	readonly rows = new Map<string, Record<string, unknown>[]>();
	readonly fields = new Map<string, unknown[]>();
	async tableExists(name: string) { return this.rows.has(name); }
	async createTable(name: string) { if (!this.rows.has(name)) this.rows.set(name, []); }
	async ensureColumns(name: string, fields: unknown[]) { this.fields.set(name, fields); }
	async ensureVersionStore(name: string) { if (!this.rows.has(name)) this.rows.set(name, []); }
	getVersionsTableName(slug: string, scope: 'collection' | 'global') {
		return `${scope === 'global' ? '_global_' : '_'}${slug}_versions`;
	}
	async ensureIndexes() {}
	async listColumns() { return []; }
	async dropColumn() {}
	async list(name: string, options: ListOptions = {}) {
		let rows = [...(this.rows.get(name) ?? [])].filter((row) => this.matches(row, options.where));
		for (const key of [...(options.sort ?? [])].reverse()) {
			rows.sort((a, b) => {
				const left = String(a[key.field] ?? '');
				const right = String(b[key.field] ?? '');
				return (left === right ? 0 : left < right ? -1 : 1) * (key.direction === 'desc' ? -1 : 1);
			});
		}
		if (options.offset) rows = rows.slice(options.offset);
		if (options.limit && options.limit > 0) rows = rows.slice(0, options.limit);
		return rows;
	}
	async get(name: string, id: string | number) {
		return (this.rows.get(name) ?? []).find((row) => String(row.id) === String(id)) ?? null;
	}
	async count(name: string, where?: Where) { return (await this.list(name, { where })).length; }
	async create(name: string, data: Record<string, unknown>) {
		const rows = this.rows.get(name) ?? [];
		const now = new Date();
		const row = { id: `row-${rows.length + 1}`, ...data, createdAt: now, updatedAt: now };
		rows.push(row);
		this.rows.set(name, rows);
		return row;
	}
	async update(name: string, id: string | number, data: Record<string, unknown>) {
		const rows = this.rows.get(name) ?? [];
		const index = rows.findIndex((row) => String(row.id) === String(id));
		if (index < 0) return null;
		rows[index] = { ...rows[index], ...data, updatedAt: new Date() };
		return rows[index];
	}
	async delete(name: string, id: string | number) {
		const rows = this.rows.get(name) ?? [];
		const index = rows.findIndex((row) => String(row.id) === String(id));
		return index < 0 ? null : rows.splice(index, 1)[0];
	}
	private matches(row: Record<string, unknown>, where?: Where): boolean {
		if (!where) return true;
		if (where.and && !where.and.every((part) => this.matches(row, part))) return false;
		if (where.or && !where.or.some((part) => this.matches(row, part))) return false;
		return Object.entries(where).every(([field, raw]) => {
			if (field === 'and' || field === 'or') return true;
			const value = row[field];
			if (!raw || typeof raw !== 'object') return String(value) === String(raw);
			const filter = raw as Record<string, unknown>;
			if ('equals' in filter) return String(value) === String(filter.equals);
			if ('exists' in filter) return (value !== undefined && value !== null) === filter.exists;
			if ('in' in filter) return (filter.in as unknown[]).some((item) => String(item) === String(value));
			return true;
		});
	}
}

const openAccess = {
	read: () => true,
	create: () => true,
	update: () => true,
	delete: () => true,
	readVersions: () => true,
};

const db = new MemoryAdapter();
const config = {
	name: 'form-drawer-test',
	db,
	collections: [
		{
			slug: 'projects',
			labels: { singular: 'Project', plural: 'Projects' },
			fields: [
				{ name: 'title', type: 'text' },
				{ name: 'notes', type: 'join', collection: 'notes', on: 'project' },
				{ name: 'label', type: 'relationship', relationTo: 'labels' },
				{ name: 'taxonomy', type: 'relationship', relationTo: ['labels', 'topics'] },
			],
			access: openAccess,
		},
		{
			slug: 'notes',
			labels: { singular: 'Note', plural: 'Notes' },
			fields: [
				{ name: 'title', type: 'text', required: true },
				{ name: 'project', type: 'relationship', relationTo: 'projects', required: true },
			],
			versions: { drafts: { validate: true } },
			access: openAccess,
		},
		{
			slug: 'labels',
			labels: { singular: 'Label', plural: 'Labels' },
			fields: [{ name: 'title', type: 'text', required: true }],
			versions: { drafts: { validate: true } },
			access: openAccess,
		},
		{
			slug: 'topics',
			labels: { singular: 'Topic', plural: 'Topics' },
			fields: [{ name: 'title', type: 'text' }],
			versions: { drafts: true },
			access: openAccess,
		},
	],
} as unknown as FlexiCmsConfig;

setFlexicmsConfig(config);
setCoreConfig(config);
await ensureSchema(config);
const flexicms = getFlexicms({ config });
const admin = { id: 'admin-1', email: 'admin@example.com', role: 'admin' };
const project = await flexicms.create({
	collection: 'projects',
	data: { title: 'Proyecto QA' },
	overrideAccess: true,
});

const callRelatedForm = async (body: Record<string, unknown>) => {
	const response = await relatedForm({
		request: new Request('http://x/api/admin/related-form', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(body),
		}),
		locals: { user: admin },
		cookies: { get: () => undefined },
	} as never);
	return { status: response.status, body: (await response.json()) as Record<string, any> };
};

describe('form-drawer: fallback drafts.validate y ciclo polimórfico', () => {
	it('Join create con drafts.validate=true no crea un draft vacío y devuelve create-form', async () => {
		const before = (db.rows.get('notes') ?? []).length;
		const result = await callRelatedForm({
			ownerCollection: 'projects',
			ownerId: String(project.id),
			ownerMode: 'edit',
			fieldPath: 'notes',
			fieldType: 'join',
			targetCollection: 'notes',
			action: 'create',
			data: { id: String(project.id) },
			siblingData: { id: String(project.id) },
		});
		expect(result.status).toBe(200);
		expect(result.body.mode).toBe('create');
		expect(result.body.draftsEnabled).toBe(true);
		expect(result.body.draftsValidate).toBe(true);
		expect(result.body.initial?.id).toBeUndefined();
		const prefilledProject =
			typeof result.body.initial?.project === 'object'
				? result.body.initial.project.id
				: result.body.initial?.project;
		expect(String(prefilledProject)).toBe(String(project.id));
		expect(result.body.fields.some((field: { name: string; required?: boolean }) =>
			field.name === 'title' && field.required === true)).toBe(true);
		expect((db.rows.get('notes') ?? []).length).toBe(before);

		// Completar el formulario crea el documento con el prefill y el editor lo reabre.
		const created = await flexicms.create({
			collection: 'notes',
			data: { title: 'Nota válida', project: String(project.id) },
			draft: true,
			user: admin,
			overrideAccess: false,
		});
		const editForm = await callRelatedForm({
			ownerCollection: 'projects',
			ownerId: String(project.id),
			ownerMode: 'edit',
			fieldPath: 'notes',
			fieldType: 'join',
			targetCollection: 'notes',
			action: 'edit',
			targetId: String(created.id),
			data: { id: String(project.id) },
			siblingData: { id: String(project.id) },
		});
		expect(editForm.status).toBe(200);
		expect(editForm.body.mode).toBe('edit');
		expect(editForm.body.initial?.id).toBe(String(created.id));
		const editProject =
			typeof editForm.body.initial?.project === 'object'
				? editForm.body.initial.project.id
				: editForm.body.initial?.project;
		expect(String(editProject)).toBe(String(project.id));
	});

	it('Relationship create con drafts.validate=true no crea documento ni selección prematura', async () => {
		const before = (db.rows.get('labels') ?? []).length;
		const result = await callRelatedForm({
			ownerCollection: 'projects',
			ownerId: String(project.id),
			ownerMode: 'edit',
			fieldPath: 'label',
			fieldType: 'relationship',
			targetCollection: 'labels',
			action: 'create',
			data: { id: String(project.id) },
			siblingData: { id: String(project.id) },
		});
		expect(result.status).toBe(200);
		expect(result.body.mode).toBe('create');
		expect(result.body.draftsEnabled).toBe(true);
		expect(result.body.draftsValidate).toBe(true);
		expect(result.body.initial?.id).toBeUndefined();
		expect((db.rows.get('labels') ?? []).length).toBe(before);
	});

	it('Relationship polimórfica: create/edit permitidos por target y rechazo de ajeno', async () => {
		const base = {
			ownerCollection: 'projects',
			ownerId: String(project.id),
			ownerMode: 'edit',
			fieldPath: 'taxonomy',
			fieldType: 'relationship',
			data: { id: String(project.id) },
			siblingData: { id: String(project.id) },
		};

		// Target sin drafts.validate: create-form estándar.
		const labelCreate = await callRelatedForm({
			...base,
			targetCollection: 'labels',
			action: 'create',
		});
		expect(labelCreate.status).toBe(200);
		expect(labelCreate.body.mode).toBe('create');

		// Target con Drafts permisivos: bootstrap crea el draft y abre edit.
		const topicCreate = await callRelatedForm({
			...base,
			targetCollection: 'topics',
			action: 'create',
		});
		expect(topicCreate.status).toBe(200);
		expect(topicCreate.body.mode).toBe('edit');
		const topicId = String(topicCreate.body.initial?.id ?? '');
		expect(topicId).not.toBe('');
		expect((await db.get('topics', topicId))?._status).toBe('draft');

		// Edit para ambos targets polimórficos.
		const label = await flexicms.create({
			collection: 'labels',
			data: { title: 'Etiqueta' },
			user: admin,
			overrideAccess: false,
		});
		for (const [targetCollection, targetId, title] of [
			['labels', String(label.id), 'Etiqueta'],
			['topics', topicId, ''],
		] as const) {
			const edit = await callRelatedForm({
				...base,
				targetCollection,
				action: 'edit',
				targetId,
			});
			expect(edit.status).toBe(200);
			expect(edit.body.mode).toBe('edit');
			expect(edit.body.initial?.id).toBe(targetId);
			if (title) expect(edit.body.initial?.title).toBe(title);
		}

		// Un target fuera de relationTo se rechaza.
		const foreign = await callRelatedForm({
			...base,
			targetCollection: 'notes',
			action: 'create',
		});
		expect(foreign.status).toBe(400);
	});
});
