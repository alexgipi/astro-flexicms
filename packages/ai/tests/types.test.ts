import { describe, expect, it } from 'vitest';
import {
	AI_API_VERSION,
	PREDEFINED_TOOL_WIDGETS,
	getDefaultWidgetResponseInstructions,
	hasDefaultToolWidget,
	isCompatibleAdminChatDescriptor,
} from '../src';

describe('isCompatibleAdminChatDescriptor', () => {
	it('acepta descriptores con toolWidgets, disabledToolWidgets y capabilities', () => {
		expect(
			isCompatibleAdminChatDescriptor({
				apiVersion: AI_API_VERSION,
				endpoint: '/api/admin/ai/chat',
			}),
		).toBe(true);
		expect(
			isCompatibleAdminChatDescriptor({
				apiVersion: AI_API_VERSION,
				endpoint: '/api/admin/ai/chat',
				toolWidgets: { weather: '/src/ai/widgets/WeatherWidget.svelte' },
				disabledToolWidgets: ['content_find'],
				capabilities: { clientTools: true, adminContext: true },
			}),
		).toBe(true);
	});

	it('rechaza toolWidgets, disabledToolWidgets y capabilities inválidos', () => {
		expect(
			isCompatibleAdminChatDescriptor({
				apiVersion: AI_API_VERSION,
				endpoint: '/api/admin/ai/chat',
				toolWidgets: { weather: '' },
			}),
		).toBe(false);
		expect(
			isCompatibleAdminChatDescriptor({
				apiVersion: AI_API_VERSION,
				endpoint: '/api/admin/ai/chat',
				toolWidgets: [] as unknown as Record<string, string>,
			}),
		).toBe(false);
		expect(
			isCompatibleAdminChatDescriptor({
				apiVersion: AI_API_VERSION,
				endpoint: '/api/admin/ai/chat',
				disabledToolWidgets: ['content_find', 'content_find'],
			}),
		).toBe(false);
		expect(
			isCompatibleAdminChatDescriptor({
				apiVersion: AI_API_VERSION,
				endpoint: '/api/admin/ai/chat',
				capabilities: { clientTools: 'yes' },
			}),
		).toBe(false);
		expect(
			isCompatibleAdminChatDescriptor({
				apiVersion: AI_API_VERSION,
				endpoint: '/api/admin/ai/chat',
				capabilities: { unknown: true },
			}),
		).toBe(false);
	});
});

describe('manifiesto de widgets/instrucciones por defecto', () => {
	it('cubre las tools content_* y tiene instrucciones específicas distintas por tool', () => {
		for (const name of [
			'content_describe',
			'content_find',
			'content_findByID',
			'content_findGlobal',
			'content_count',
			'content_findDistinct',
			'content_create',
			'content_update',
			'content_updateGlobal',
			'content_delete',
			'content_createMany',
			'content_updateMany',
			'content_deleteMany',
		]) {
			expect(hasDefaultToolWidget(name)).toBe(true);
			expect(typeof getDefaultWidgetResponseInstructions(name)).toBe('string');
		}
		expect(hasDefaultToolWidget('admin_read_form_fields')).toBe(false);
		const instructions = Object.values(PREDEFINED_TOOL_WIDGETS).map(
			(entry) => entry.responseInstructions,
		);
		expect(new Set(instructions).size).toBe(instructions.length);
	});
});
