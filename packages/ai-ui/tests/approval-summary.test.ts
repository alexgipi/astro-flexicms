import { describe, expect, it } from 'vitest';
import { summarizeApprovalInput } from '../src/approval-summary';

describe('summarizeApprovalInput (agent-flows R6.5)', () => {
	it('resume createMany por documento con título/campos clave y nunca JSON crudo', () => {
		const summary = summarizeApprovalInput('content_createMany', {
			collection: 'tags',
			docs: [
				{ name: 'beta', slug: 'beta', internal: { nested: true } },
				{ title: 'Gamma', slug: 'gamma' },
			],
		});
		expect(summary?.title).toContain('tags');
		expect(summary?.rows).toEqual([
			'#1: beta (slug: beta)',
			'#2: Gamma (slug: gamma)',
		]);
		expect(JSON.stringify(summary)).not.toContain('nested');
	});

	it('resume updateMany con id y resumen de data; deleteMany con ids', () => {
		expect(
			summarizeApprovalInput('content_updateMany', {
				collection: 'posts',
				updates: [{ id: 'p1', data: { title: 'Nuevo', slug: 'nuevo' } }],
			}),
		).toEqual({
			title: "Update 1 document(s) in 'posts'",
			rows: ['#1: p1 → Nuevo (slug: nuevo)'],
		});
		expect(
			summarizeApprovalInput('content_deleteMany', {
				collection: 'tags',
				ids: ['a', 'b'],
			}),
		).toEqual({
			title: "Delete 2 document(s) from 'tags'",
			rows: ['#1: a', '#2: b'],
		});
	});

	it('content_updateMany con status resume publish/unpublish', () => {
		const summary = summarizeApprovalInput('content_updateMany', {
			collection: 'variants',
			updates: [{ id: 'v1', data: {} }],
			status: 'published',
		});
		expect(summary).toEqual({
			title: "Publish 1 document(s) in 'variants' (status: published)",
			rows: ['#1: v1 → status: published'],
		});
	});

	it('devuelve null para tools no batch o inputs inválidos', () => {
		expect(summarizeApprovalInput('content_create', { collection: 'tags', data: {} })).toBeNull();
		expect(summarizeApprovalInput('content_createMany', null)).toBeNull();
	});
});
