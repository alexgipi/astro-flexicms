import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { compile } from 'svelte/compiler';
import {
	documentApiViewUrl,
	documentItemUrl,
} from '../../../packages/astro/src/lib/admin/document-endpoints';
import {
	buildApiViewSearchParams,
	buildApiViewUrl,
	initialApiViewLocale,
} from '../../../packages/astro/src/lib/admin/api-view';
import type { AdminLocaleClientConfig } from '../../../packages/astro/src/localization';

describe('admin API view', () => {
	it('builds the API URL with Payload parameter order and entity rules', () => {
		const collection = { entity: 'collection' as const, slug: 'products', id: 'abc-123' };
		const urls = buildApiViewUrl(collection, 'http://localhost:4321', {
			depth: 2,
			draft: false,
			locale: 'es',
			trash: false,
		});
		expect(urls.path).toBe('/api/products/abc-123?depth=2&draft=false&locale=es&trash=false');
		expect(urls.absoluteUrl).toBe(
			'http://localhost:4321/api/products/abc-123?depth=2&draft=false&locale=es&trash=false',
		);

		expect(
			buildApiViewUrl(collection, 'http://localhost:4321', {
				depth: 0,
				draft: true,
				locale: '',
				trash: false,
			}).path,
		).toBe('/api/products/abc-123?depth=0&draft=true&trash=false');

		expect(
			buildApiViewUrl({ entity: 'global', slug: 'header' }, 'http://localhost:4321', {
				depth: 3,
				draft: false,
				locale: 'en',
			}).path,
		).toBe('/api/globals/header?depth=3&draft=false&locale=en');
		expect(buildApiViewSearchParams({ depth: -2, draft: true }).toString()).toBe(
			'depth=0&draft=true',
		);
	});

	it('builds the admin API page route for collections and globals', () => {
		expect(documentApiViewUrl({ entity: 'collection', slug: 'products', id: 'abc-123' })).toBe(
			'/admin/c/products/abc-123/api',
		);
		expect(documentApiViewUrl({ entity: 'global', slug: 'header' })).toBe('/admin/g/header/api');
		expect(documentItemUrl({ entity: 'collection', slug: 'products', id: 'abc-123' })).toBe(
			'/api/products/abc-123',
		);
	});

	it('resolves the initial locale from the admin locale config', () => {
		const config = {
			activeLocale: 'es',
			defaultLocale: 'en',
			locales: [{ code: 'en' }, { code: 'es' }],
			instanceId: 'test',
		} satisfies AdminLocaleClientConfig;
		expect(initialApiViewLocale(config)).toBe('es');
		expect(initialApiViewLocale({ ...config, activeLocale: 'fr' })).toBe('en');
		expect(initialApiViewLocale({ ...config, activeLocale: 'fr', defaultLocale: 'de' })).toBe('en');
		expect(initialApiViewLocale(null)).toBe('');
	});

	it('wires API pages, header state, DocForm and routes', () => {
		const collectionPage = readFileSync(
			'../packages/astro/src/pages/admin/c/[collection]/[id]/api.astro',
			'utf8',
		);
		const globalPage = readFileSync('../packages/astro/src/pages/admin/g/[global]/api.astro', 'utf8');
		for (const page of [collectionPage, globalPage]) {
			expect(page).toContain("import ApiView from");
			expect(page).toContain('<DocumentHeader');
			expect(page).toContain('active="api"');
			expect(page).toContain('overrideAccess: false');
			expect(page).toContain('initialJson={initialJson}');
			expect(page).toContain('defaultDepth');
			expect(page).toContain('localeConfig={adminLocaleClientConfig}');
			expect(page).toContain('draftsEnabled={draftsEnabled}');
			expect(page).toContain('client:load');
		}
		expect(collectionPage).toContain("from '../../../../../lib/admin/api-view'");
		expect(collectionPage).toContain('buildApiViewUrl(target, Astro.url.origin');
		expect(globalPage).toContain('buildApiViewUrl(target, Astro.url.origin');

		const apiView = readFileSync(
			'../packages/astro/src/components/admin/ApiView.svelte',
			'utf8',
		);
		expect(apiView).toContain("from '@flexicms/json-tree-viewer'");
		expect(apiView).toContain('<JSONTreeViewer json={json} />');
		expect(apiView).toContain('id="field-draft"');
		expect(apiView).toContain('id="field-authenticated"');
		expect(apiView).toContain('id="field-locale"');
		expect(apiView).toContain('id="field-depth"');
		expect(apiView).toContain("credentials: withAuthentication ? 'include' : 'omit'");
		expect(apiView).toContain("t('queryInspector.apiUrl')");
		expect(apiView).toContain('copy-to-clipboard');
		expect(apiView).toContain("from '@floating-ui/dom'");
		expect(apiView).toContain('computePosition(reference, floating');
		expect(apiView).toContain('autoUpdate(reference, floating');
		expect(apiView).toContain("copied ? t('general.copied') : t('queryInspector.copy')");
		expect(apiView).toContain('role="tooltip"');
		expect(apiView).toContain('COPY_TOOLTIP_DELAY_MS = 500');
		expect(apiView).toContain('onmouseenter={handleCopyMouseEnter}');
		expect(apiView).toContain('onmouseleave={handleCopyMouseLeave}');
		expect(apiView).toContain('if (copyPointerInside) copyHoverTooltipVisible = true');
		expect(apiView).toContain('if (!copyPointerInside)');
		expect(apiView).toContain('onclick={copyUrl}');
		expect(apiView).toContain('query-inspector--fullscreen');
		const adminCss = readFileSync('../packages/astro/src/styles/admin.css', 'utf8');
		expect(adminCss).not.toContain('.query-inspector--fullscreen {\n\tpadding-left: 0;');
		expect(adminCss).toContain('.query-inspector__copy-tooltip');
		expect(apiView).toContain('{#if draftsEnabled}');
		expect(apiView).toContain('{#if localeConfig && localeOptions.length > 0}');
		expect(
			compile(apiView, { filename: 'ApiView.svelte', generate: 'server' }).js.code.length,
		).toBeGreaterThan(0);
		expect(
			compile(apiView, { filename: 'ApiView.svelte', generate: 'client' }).js.code.length,
		).toBeGreaterThan(0);

		const documentHeader = readFileSync(
			'../packages/astro/src/components/admin/DocumentHeader.astro',
			'utf8',
		);
		expect(documentHeader).toContain("active?: 'edit' | 'versions' | 'api'");
		expect(documentHeader).toContain("active === 'api' ?");
		expect(documentHeader).toContain('aria-current="page"');
		expect(documentHeader).not.toContain('target="_blank"');

		const docForm = readFileSync('../packages/astro/src/components/admin/DocForm.svelte', 'utf8');
		expect(docForm).toContain('documentApiViewUrl(documentTarget)');
		expect(docForm).toContain('href={apiTabHref}');

		const injector = readFileSync('../packages/astro/src/injector/admin.ts', 'utf8');
		expect(injector).toContain("'/admin/c/[collection]/[id]/api'");
		expect(injector).toContain("'/admin/g/[global]/api'");

		for (const file of [
			'../packages/astro/src/pages/admin/c/[collection]/[id]/versions.astro',
			'../packages/astro/src/pages/admin/g/[global]/versions.astro',
			'../packages/astro/src/pages/admin/c/[collection]/[id]/versions/[versionId].astro',
			'../packages/astro/src/pages/admin/g/[global]/versions/[versionId].astro',
		]) {
			expect(readFileSync(file, 'utf8')).toContain('documentApiViewUrl');
		}
	});
});
