import { describe, expect, it } from 'vitest';
import { isLivePreviewEnabled } from '@flexicms/core/flexi/config-helpers';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';

/**
 * spec `specs/live-preview/` Fase 0.5 (R1.6 mínima): la entidad muestra el
 * botón de Live Preview cuando tiene override propio (`admin.livePreview`,
 * salvo `false` explícito) o cuando su slug está listado en la config raíz
 * `admin.livePreview.collections`/`.globals`. El resto de R1 (validación,
 * merge root→entity completo) llega con la Fase 1.
 */

function makeConfig(overrides: {
	root?: FlexiCmsConfig['admin'];
	collectionAdmin?: { livePreview?: boolean | Record<string, unknown> };
	globalAdmin?: { livePreview?: boolean | Record<string, unknown> };
} = {}): FlexiCmsConfig {
	return {
		name: 'Live preview enabled test',
		collections: [{
			slug: 'posts',
			labels: { singular: 'Post', plural: 'Posts' },
			fields: [{ name: 'title', type: 'text' }],
			admin: overrides.collectionAdmin,
		}],
		globals: [{
			slug: 'settings',
			fields: [{ name: 'tagline', type: 'text' }],
			admin: overrides.globalAdmin,
		}],
		admin: overrides.root,
		db: {} as FlexiCmsConfig['db'],
	} as FlexiCmsConfig;
}

describe('isLivePreviewEnabled (live-preview Fase 0.5, R1.6 mínima)', () => {
	it('sin config raíz ni override no se habilita', () => {
		expect(isLivePreviewEnabled(makeConfig(), 'posts')).toBe(false);
	});

	it('el listado raíz collections habilita la colección listada', () => {
		const config = makeConfig({ root: { livePreview: { url: '/preview', collections: ['posts'] } } });
		expect(isLivePreviewEnabled(config, 'posts')).toBe(true);
		expect(isLivePreviewEnabled(config, 'settings')).toBe(false);
	});

	it('el listado raíz globals habilita el global listado', () => {
		const config = makeConfig({ root: { livePreview: { url: '/preview', globals: ['settings'] } } });
		expect(isLivePreviewEnabled(config, 'settings')).toBe(true);
		expect(isLivePreviewEnabled(config, 'posts')).toBe(false);
	});

	it('el override de entidad habilita aunque no esté listado en la raíz', () => {
		const config = makeConfig({ collectionAdmin: { livePreview: true } });
		expect(isLivePreviewEnabled(config, 'posts')).toBe(true);
	});

	it('el override de entidad con shape objeto también habilita', () => {
		const config = makeConfig({ collectionAdmin: { livePreview: { url: '/preview' } } });
		expect(isLivePreviewEnabled(config, 'posts')).toBe(true);
	});

	it('el override false explícito deshabilita aunque esté listado en la raíz', () => {
		const config = makeConfig({
			root: { livePreview: { url: '/preview', collections: ['posts'] } },
			collectionAdmin: { livePreview: false },
		});
		expect(isLivePreviewEnabled(config, 'posts')).toBe(false);
	});
});
