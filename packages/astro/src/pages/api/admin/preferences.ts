import type { APIRoute } from 'astro';
import { getCollection } from '@flexicms/core/collections';
import { jsonError } from '@flexicms/core/api/errors';
import { collectionViewKey, columnsKey, isCollectionViewKey, isColumnsKey, sanitizeColumns, SIDEBAR_KEY, NAV_OPEN_KEY, CHAT_OPEN_KEY, LANGUAGE_KEY, LOCALE_KEY, ADMIN_THEME_KEY, isAdminThemePreference, sanitizeCollectionView, LIVE_PREVIEW_KEY_PREFIX, livePreviewKey, isLivePreviewKey, sanitizeLivePreview } from '@flexicms/core/preferences';
import { localeCodes } from '@flexicms/core/localization/resolve';
import type { FlexiCmsConfig } from '@flexicms/core/flexi/types';
import { getAdminI18nConfig } from '../../../i18n';
import flexicmsConfig from '@flexicms/config';

export const prerender = false;

export const PUT: APIRoute = async ({ request, cookies, session }) => {
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return jsonError('Invalid JSON body', 400);
	}
	if (typeof body !== 'object' || body === null || Array.isArray(body)) {
		return jsonError('El body debe ser un objeto JSON', 400);
	}

	const { key, value } = body as { key?: unknown; value?: unknown };
	if (typeof key !== 'string' || key === '') {
		return jsonError('key requerido', 400);
	}

	if (isColumnsKey(key)) {
		const slug = key.slice('flexicms-admin-columns-'.length);
		const collection = getCollection(slug);
		if (!collection || !slug) {
			return jsonError(`Unknown collection: ${slug}`, 404);
		}
		const record = value as { visible?: unknown } | null;
		if (record === null || typeof record !== 'object' || !Array.isArray(record.visible)) {
			return jsonError('value debe ser { visible: string[] }', 400);
		}
		const visible = sanitizeColumns(record.visible, collection.fields);
		await session?.set(columnsKey(collection.slug), { visible });
		return new Response(JSON.stringify({ ok: true }), {
			headers: { 'Content-Type': 'application/json' },
		});
	}

	if (isCollectionViewKey(key)) {
		const slug = key.slice('flexicms-admin-view-'.length);
		const collection = getCollection(slug);
		if (!collection || !slug || !collection.upload) {
			return jsonError(`Unknown upload collection: ${slug}`, 404);
		}
		if (value !== 'list' && value !== 'grid') {
			return jsonError('value debe ser "list" o "grid"', 400);
		}
		const view = sanitizeCollectionView(value);
		await session?.set(collectionViewKey(collection.slug), view);
		return new Response(JSON.stringify({ ok: true }), {
			headers: { 'Content-Type': 'application/json' },
		});
	}

	if (key === SIDEBAR_KEY) {
		const record = value as { collections?: unknown; globals?: unknown; groups?: unknown } | null;
		if (record === null || typeof record !== 'object') {
			return jsonError('value debe ser un objeto con preferencias del sidebar', 400);
		}
		const collectionsOpen =
			record.collections === true || record.collections === false ? record.collections : true;
		const globalsOpen = record.globals === true || record.globals === false ? record.globals : true;
		const groups = typeof record.groups === 'object' && record.groups !== null && !Array.isArray(record.groups)
			? Object.fromEntries(Object.entries(record.groups).filter((entry): entry is [string, boolean] =>
				typeof entry[0] === 'string' && entry[1] === false))
			: {};
		cookies.set(SIDEBAR_KEY, JSON.stringify({ collections: collectionsOpen, globals: globalsOpen, groups }), {
			path: '/',
			maxAge: 60 * 60 * 24 * 365,
		});
		return new Response(JSON.stringify({ ok: true }), {
			headers: { 'Content-Type': 'application/json' },
		});
	}

	if (key === NAV_OPEN_KEY || key === CHAT_OPEN_KEY) {
		if (value !== true && value !== false) {
			return jsonError('value debe ser true o false', 400);
		}
		cookies.set(key, JSON.stringify(value), {
			path: '/',
			maxAge: 60 * 60 * 24 * 365,
		});
		return new Response(JSON.stringify({ ok: true }), {
			headers: { 'Content-Type': 'application/json' },
		});
	}

	if (isLivePreviewKey(key)) {
		const slug = key.slice(LIVE_PREVIEW_KEY_PREFIX.length);
		const collection = getCollection(slug);
		if (!collection || !slug) {
			return jsonError(`Unknown collection: ${slug}`, 404);
		}
		if (value !== true && value !== false) {
			return jsonError('value debe ser true o false', 400);
		}
		cookies.set(livePreviewKey(collection.slug), JSON.stringify(sanitizeLivePreview(value)), {
			path: '/',
			maxAge: 60 * 60 * 24 * 365,
		});
		return new Response(JSON.stringify({ ok: true }), {
			headers: { 'Content-Type': 'application/json' },
		});
	}

	if (key === LANGUAGE_KEY) {
		if (typeof value !== 'string') {
			return jsonError('value debe ser un código de idioma habilitado', 400);
		}
		const config = flexicmsConfig;
		const { supportedLanguages } = getAdminI18nConfig(config);
		if (!Object.hasOwn(supportedLanguages, value)) {
			return jsonError('El idioma no está habilitado para el Admin', 400);
		}
		cookies.set(LANGUAGE_KEY, value, {
			path: '/',
			sameSite: 'lax',
			maxAge: 60 * 60 * 24 * 365,
			httpOnly: true,
		});
		return new Response(JSON.stringify({ ok: true }), {
			headers: { 'Content-Type': 'application/json' },
		});
	}

	if (key === LOCALE_KEY) {
		if (typeof value !== 'string') {
			return jsonError('value debe ser un código de locale configurado', 400);
		}
		const config = flexicmsConfig as FlexiCmsConfig | undefined;
		if (!config?.localization || !localeCodes(config).has(value)) {
			return jsonError('El locale no está configurado en localization.locales', 400);
		}
		cookies.set(LOCALE_KEY, value, {
			path: '/',
			sameSite: 'lax',
			maxAge: 60 * 60 * 24 * 365,
			httpOnly: true,
		});
		return new Response(JSON.stringify({ ok: true }), {
			headers: { 'Content-Type': 'application/json' },
		});
	}

	if (key === ADMIN_THEME_KEY) {
		if (!isAdminThemePreference(value)) {
			return jsonError('value debe ser automatic, light o dark', 400);
		}
		cookies.set(ADMIN_THEME_KEY, value, {
			path: '/',
			sameSite: 'lax',
			maxAge: 60 * 60 * 24 * 365,
			httpOnly: true,
		});
		return new Response(JSON.stringify({ ok: true }), {
			headers: { 'Content-Type': 'application/json' },
		});
	}

	return jsonError('key no permitida', 400);
};
