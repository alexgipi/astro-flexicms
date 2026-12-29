import assert from 'node:assert/strict';
import { it } from 'vitest';
import { PUT as savePreference } from '../../../packages/astro/src/pages/api/admin/preferences';
import { setFlexicmsConfig as setCoreConfig } from '@flexicms/core/collections';
import { setFlexicmsConfig } from '@flexicms/config';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
import {
    isLivePreviewKey,
    livePreviewKey,
    LIVE_PREVIEW_KEY_PREFIX,
    sanitizeLivePreview,
} from '@flexicms/core/preferences';

/** Config mínima para que el endpoint valide el slug `pages`. */
setCoreConfig({
    collections: [{ slug: 'pages', fields: [{ name: 'title', type: 'text' }] }],
    globals: [],
} as unknown as FlexiCmsConfig);
setFlexicmsConfig({
    collections: [{ slug: 'pages', fields: [{ name: 'title', type: 'text' }] }],
    globals: [],
} as unknown as FlexiCmsConfig);

/**
 * spec `specs/live-preview/` Fase 0.5 — la preferencia de panel abierto se
 * persiste por colección con la misma cookie + endpoint que el resto del
 * Admin (`NAV_OPEN_KEY`), leída en SSR para evitar flicker.
 */

it('live-preview preference keys are per-collection and boolean', () => {
    assert.equal(livePreviewKey('pages'), 'flexicms-admin-live-preview-pages');
    assert.ok(isLivePreviewKey(livePreviewKey('pages')));
    assert.ok(!isLivePreviewKey('flexicms-admin-nav-open'));
    assert.ok(LIVE_PREVIEW_KEY_PREFIX === 'flexicms-admin-live-preview-');
    assert.equal(sanitizeLivePreview(true), true);
    assert.equal(sanitizeLivePreview('true'), false);
});

it('live-preview preference endpoint persists the boolean cookie by slug', async () => {
    const saved: Array<[string, string]> = [];
    const response = await savePreference({
        request: new Request('http://localhost/api/admin/preferences', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ key: livePreviewKey('pages'), value: true }),
        }),
        cookies: { set: (key: string, value: string) => saved.push([key, value]) },
        session: undefined,
    } as any);
    assert.equal(response.status, 200);
    assert.deepEqual(saved, [['flexicms-admin-live-preview-pages', 'true']]);
});

it('live-preview preference endpoint validates slug and value', async () => {
    const unknown = await savePreference({
        request: new Request('http://localhost/api/admin/preferences', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ key: livePreviewKey('does-not-exist'), value: true }),
        }),
        cookies: { set: () => {} },
        session: undefined,
    } as any);
    assert.equal(unknown.status, 404);

    const invalid = await savePreference({
        request: new Request('http://localhost/api/admin/preferences', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ key: livePreviewKey('pages'), value: 'true' }),
        }),
        cookies: { set: () => {} },
        session: undefined,
    } as any);
    assert.equal(invalid.status, 400);
});
