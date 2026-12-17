<script lang="ts">
	import { onMount, setContext, untrack } from 'svelte';
	import { provideTranslation } from '../../svelte-i18n.svelte';
	import { provideLocale } from '../../svelte-locale.svelte';
	import type { AdminI18nClientConfig } from '../../i18n';
	import type { AdminLocaleClientConfig } from '../../localization';
	import { Toaster, toast } from 'svelte-sonner';
	import {
		collectErrors,
		effectiveFields,
		formatDraftValue,
		preserveDraftKeys,
		serializeDraftValue,
		validationFieldErrorsFromResponse,
		type DraftFmt,
	} from '@flexicms/core/admin/field-form';
	import { isSerializedFieldFunction, rehydrateFieldFunction } from '@flexicms/core/flexi/field-functions';
	import { defaultSlugify } from '@flexicms/core/slugify';
	import type { FormFieldMeta } from '@flexicms/core/admin/form-meta';
	import { isFieldDisabled, isFieldRenderable } from '@flexicms/core/admin/field-access';
	import FieldRenderer from './FieldRenderer.svelte';
	import FormDrawer from './FormDrawer.svelte';
	import type { FormDrawerOpenRequest, OpenFormDrawer } from '@flexicms/core/admin/form-drawer';
	import { AUTOSAVE_REVISION_HEADER } from '@flexicms/core/versions/rest';
	import { resolveConfiguredLabel } from '@flexicms/core/flexi/labels';
import type { ConfiguredLabel, LivePreviewBreakpoint } from '@flexicms/core/flexi/types';
import { adminDocumentStatus, autosaveFingerprint, isUnchangedPublished, shouldScheduleAutosave } from '@flexicms/core/versions/admin-state';
	import type { DocumentLockState } from '@flexicms/core/locks';
	import DocumentLockBanner from './DocumentLockBanner.svelte';
	import { isLockConflict, startLockSession } from '../../locks-client';
	import { fetchPreviewUrl } from '../../lib/preview-client';
	import { createLivePreviewEmitter, type LivePreviewEmitter } from '../../lib/live-preview-emitter';
	import { livePreviewKey } from '@flexicms/core/preferences';
	import LivePreview from './LivePreview/LivePreview.svelte';
	import LivePreviewToggler from './LivePreview/LivePreviewToggler.svelte';

	let {
		i18n,
		localeConfig = null,
		slug,
		label,
		description = undefined,
		fields = [],
		initial = null,
		previewEnabled = false,
		previewURL = null,
		livePreviewEnabled = false,
		livePreviewInitiallyOpen = false,
		livePreviewURL = null,
		livePreviewBreakpoints = [],
		versionsHref = null,
		versionsCount = 0,
		draftsEnabled = false,
		draftsValidate = false,
		schedulePublishEnabled = false,
		autosaveOptions = { enabled: false, interval: 800, showSaveDraftButton: false },
		slugLocks = {},
		revertVersionId = null,
		canUpdate = true,
		lockState = null,
		lockEndpoint = '',
		lockListURL = '/admin',
		lockDuration = 300,
	}: {
		slug: string;
		label: string;
		description?: ConfiguredLabel;
		fields: FormFieldMeta[];
		initial?: Record<string, unknown> | null;
		/** admin/preview: config declara `admin.preview` para este global. */
		previewEnabled?: boolean;
		/** URL inicial resuelta en SSR con el global guardado (null la oculta). */
		previewURL?: string | null;
		/** live-preview: el global tiene `admin.livePreview` habilitado. */
		livePreviewEnabled?: boolean;
		/** Preferencia persistida por global (cookie), resuelta en SSR. */
		livePreviewInitiallyOpen?: boolean;
		/** URL inicial del iframe resuelta en SSR. */
		livePreviewURL?: string | null;
		/** Breakpoints efectivos (merge root→entity). */
		livePreviewBreakpoints?: LivePreviewBreakpoint[];
		versionsHref?: string | null;
		versionsCount?: number;
		draftsEnabled?: boolean;
		draftsValidate?: boolean;
		/** V4.11: mostrar los controles de publicación programada. */
		schedulePublishEnabled?: boolean;
		autosaveOptions?: { enabled: boolean; interval: number; showSaveDraftButton: boolean };
		slugLocks?: Record<string, boolean>;
		revertVersionId?: string | null;
		canUpdate?: boolean;
		/** admin/locked-documents: estado del lock del global resuelto en SSR. */
		lockState?: DocumentLockState | null;
		lockEndpoint?: string;
		lockListURL?: string;
		lockDuration?: number;
		i18n: AdminI18nClientConfig;
		/** Config de localización de contenido (localization/spec R8); null sin `localization`. */
		localeConfig?: AdminLocaleClientConfig | null;
	} = $props();
	const translation = provideTranslation(i18n);
	const { t } = translation;
	const resolvedDescription = $derived(
		resolveConfiguredLabel(description, translation.i18n.language, translation.i18n.fallbackLanguage, ''),
	);
	const localeContext = localeConfig ? provideLocale(localeConfig) : undefined;
	const activeLocale = $derived(localeContext ? localeContext.locale.activeLocale : '');

	setContext('flexicms:ownerGlobal', () => slug);
	let relatedDrawer = $state<FormDrawerOpenRequest | null>(null);
	const openFormDrawer: OpenFormDrawer = (next) => {
		relatedDrawer = {
			...next,
			returnFocus: next.returnFocus ?? (typeof document !== 'undefined' ? document.activeElement as HTMLElement : undefined),
		};
	};
	setContext('flexicms:openFormDrawer', openFormDrawer);

	const fmt: DraftFmt = {
		stringify: stringifyDefault,
		resolveDefault: resolveDefaultValue,
	};

	function stringifyDefault(def: unknown): string {
		if (def === null || def === undefined) return '';
		if (typeof def === 'string') return def;
		try {
			return JSON.stringify(def, null, 2);
		} catch {
			return String(def);
		}
	}

	function resolveDefaultValue(def: unknown): string {
		const value = isSerializedFieldFunction(def)
			? (rehydrateFieldFunction<() => unknown>(def)?.() ?? null)
			: def;
		return stringifyDefault(value);
	}

	function formatDraft(source: Record<string, unknown>, locale: string = ''): Record<string, unknown> {
		const d: Record<string, unknown> = {};
		for (const field of effectiveFields(fields)) {
			let value = source[field.name];
			// R8.2: con `locale=all` el servidor entrega mapas por locale; se edita el locale activo.
			if (
				locale &&
				field.localized === true &&
				value &&
				typeof value === 'object' &&
				!Array.isArray(value)
			) {
				const byLocale = value as Record<string, unknown>;
				value = Object.hasOwn(byLocale, locale) ? byLocale[locale] : undefined;
			}
			d[field.name] = formatDraftValue(field, value, 'edit', fmt, true);
		}
		return d;
	}

	let doc = $state<Record<string, unknown>>(initial ?? {});
	let slugUnlocked = $state<Record<string, boolean>>(
		Object.fromEntries(Object.entries(slugLocks).map(([name, locked]) => [name, !locked])),
	);
	let currentVersionsCount = $state(versionsCount);
	let draft = $state<Record<string, unknown>>(formatDraft(doc, activeLocale));
	let error = $state('');
	let message = $state('');
	let fieldErrors = $state<Record<string, string>>({});
	let autosaveReady = $state(false);
	let autosaveStatus = $state<'idle' | 'saving' | 'saved' | 'error'>('idle');
	let lockReadOnly = $state(false);
	let lockLost = $state(false);
	let lockSession: ReturnType<typeof startLockSession> | null = null;
	const lockDisabled = $derived(lockReadOnly || lockLost);
	let lastSavedAt = $state<string | null>(typeof doc.updatedAt === 'string' ? doc.updatedAt : null);
	let activeSave = $state(false);
	let scheduleDate = $state('');
	let scheduleBusy = $state(false);
	// R8.2: huellas de autosave por locale — mismo arreglo que DocForm.
	let lastAutosaveFingerprints = $state<Record<string, string>>({});
	let lastFailedAutosaveFingerprints = $state<Record<string, string>>({});
	const lastAutosaveFingerprint = $derived(lastAutosaveFingerprints[activeLocale] ?? '');
	const lastFailedAutosaveFingerprint = $derived(lastFailedAutosaveFingerprints[activeLocale] ?? '');
	let lastAutosaveRevision = 0;

	// Localización de contenido (localization/spec R8)
	const activeRtl = $derived(localeContext?.locale.rtl === true);
	const localizedStatus = $derived.by(() => {
		if (!localeContext || !draftsEnabled) return false;
		const status = doc._status;
		return Boolean(status && typeof status === 'object' && !Array.isArray(status));
	});
	const effectiveStatus = $derived.by(() => {
		const status = doc._status;
		if (localizedStatus && status && typeof status === 'object' && !Array.isArray(status)) {
			const byLocale = status as Record<string, unknown>;
			const value = byLocale[activeLocale];
			return typeof value === 'string' ? value : 'draft';
		}
		return status;
	});

	/** Borradores por locale en memoria (R8.2), con aviso de cambios sin guardar. */
	let draftsByLocale: Record<string, Record<string, unknown>> = {};
	let savedDraftFingerprints: Record<string, string> = {};
	let lastLocale = localeContext ? localeContext.locale.activeLocale : '';

	function markDraftSaved(locale: string): void {
		if (!locale) return;
		// Huella de contenido (sin `_status`): el status lo gestionan las
		// acciones publish/unpublish, no las ediciones del borrador.
		savedDraftFingerprints[locale] = autosaveFingerprint(draft);
		delete draftsByLocale[locale];
	}

	$effect(() => {
		if (!localeContext) return;
		const next = localeContext.locale.activeLocale;
		if (next === lastLocale) return;
		untrack(() => {
			const dirty =
				lastLocale !== '' &&
				autosaveFingerprint(draft) !== (savedDraftFingerprints[lastLocale] ?? '');
			// Con autosave operativo no se interrumpe el cambio de locale con el
			// aviso: el contenido se persiste solo y el borrador pendiente queda
			// en memoria (R8.2).
			const autosaveCoversLocale = draftsEnabled && autosaveOptions.enabled;
			if (dirty) {
				if (!autosaveCoversLocale && !confirm(t('form.unsavedLocaleChanges', { locale: lastLocale }))) {
					localeContext.locale.setLocale(lastLocale);
					return;
				}
				draftsByLocale[lastLocale] = { ...draft };
			}
			lastLocale = next;
			const cachedDraft = draftsByLocale[next];
			const freshDraft = formatDraft(doc, next);
			// El `_status` del select es estado derivado del servidor; al
			// restaurar un borrador en memoria se re-sincroniza con el status
			// persistido del locale, conservando el contenido no guardado.
			draft = cachedDraft ? { ...cachedDraft, _status: freshDraft._status } : freshDraft;
			// Cada locale parte de su propio snapshot; una primera visita no es un
			// cambio sin guardar. `_status` queda fuera de la huella.
			savedDraftFingerprints[next] ??= autosaveFingerprint(draft);
			// Sin línea base de autosave/persist, el cambio de locale parecería
			// una edición y programaría un autosave espurio (R8.2).
			if (!Object.hasOwn(lastAutosaveFingerprints, next)) {
				lastAutosaveFingerprints[next] = autosaveFingerprint(toBody());
			}
			if (!Object.hasOwn(lastPersistedFingerprints, next)) {
				lastPersistedFingerprints[next] = autosaveFingerprint(toBody());
			}
		});
	});

	/** Fusiona en `doc` solo los campos localizados de un global entregado con `locale=all`. */
	function mergeLocalizedDoc(fetched: Record<string, unknown>): void {
		const merged: Record<string, unknown> = { ...doc };
		for (const field of effectiveFields(fields)) {
			if (field.localized === true) merged[field.name] = fetched[field.name];
		}
		doc = merged;
	}

	/** Recarga los mapas por locale completos tras escribir (R8.2). */
	async function refreshLocalizedDoc(): Promise<boolean> {
		if (!localeContext) return false;
		try {
			const res = await fetch(`/api/globals/${slug}${draftsEnabled ? '?draft=true&' : '?'}locale=all`);
			if (!res.ok) return false;
			const data: unknown = await res.json();
			if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
			mergeLocalizedDoc(data as Record<string, unknown>);
			return true;
		} catch {
			return false;
		}
	}

	function initDraft() {
		draft = formatDraft(doc, activeLocale);
	}

	function syncDraftFromServer() {
		const serverDraft = formatDraft(doc, activeLocale);
		for (const field of effectiveFields(fields)) {
			draft[field.name] = preserveDraftKeys(field, draft[field.name], serverDraft[field.name]);
		}
	}

	function resetMessage() {
		message = '';
	}

	function toBody(source: Record<string, unknown> = draft): Record<string, unknown> {
		const body: Record<string, unknown> = {};
		for (const field of effectiveFields(fields)) {
			body[field.name] = serializeDraftValue(field, source[field.name]);
			if (field.autogenName) body[field.autogenName] = !(slugUnlocked[field.name] ?? true);
		}
		return body;
	}

	/**
	 * R8.4/R6.5: body para publicar/despublicar todos los locales en globals.
	 * Los campos `localized` viajan como mapas completos por locale
	 * (`locale: 'all'`, R7.3): estado persistido + borrador del locale activo +
	 * borradores en memoria de los demás locales (R8.2). Sin esto, la acción
	 * solo cambiaba el `_status` y la fila principal conservaba el contenido
	 * anterior.
	 */
	function allLocalesBody(): Record<string, unknown> {
		const body = toBody(draft);
		if (!localeContext) return body;
		// El borrador activo manda sobre un stash previo del mismo locale.
		const localeDrafts: Record<string, Record<string, unknown>> = {
			...draftsByLocale,
			[activeLocale]: draft,
		};
		for (const field of effectiveFields(fields)) {
			if (field.localized !== true || field.name === '_status') continue;
			const serverValue = doc[field.name];
			const map: Record<string, unknown> = {};
			if (serverValue && typeof serverValue === 'object' && !Array.isArray(serverValue)) {
				Object.assign(map, serverValue as Record<string, unknown>);
			} else if (serverValue !== undefined && serverValue !== null) {
				map[localeContext.locale.defaultLocale] = serverValue;
			}
			for (const [code, localeDraft] of Object.entries(localeDrafts)) {
				map[code] = serializeDraftValue(field, localeDraft[field.name]);
			}
			body[field.name] = map;
		}
		return body;
	}

	/**
	 * Tras publicar/despublicar todos los locales, las líneas base de todos
	 * los locales reconocen el contenido promocionado (sin autosaves espurios
	 * ni valores antiguos al volver a un locale).
	 */
	function markAllLocalesSaved(): void {
		if (!localeContext) return;
		for (const option of localeContext.locale.locales) {
			const code = option.code;
			const localeDraft = code === activeLocale ? draft : formatDraft(doc, code);
			savedDraftFingerprints[code] = autosaveFingerprint(localeDraft);
			const fingerprint = autosaveFingerprint(toBody(localeDraft));
			lastAutosaveFingerprints[code] = fingerprint;
			lastPersistedFingerprints[code] = fingerprint;
			delete draftsByLocale[code];
		}
	}

	function slugifyValue(field: FormFieldMeta, source: string): string {
		const custom = rehydrateFieldFunction<
			(args: { valueToSlugify: string; data: Record<string, unknown> }) => string
		>(field.slugify);
		if (custom) {
			try {
				return custom({ valueToSlugify: source, data: draft });
			} catch {
				// Un slugify custom que falla en el cliente no debe romper el formulario.
			}
		}
		return defaultSlugify(source);
	}

	function regenerateSlug(field: FormFieldMeta): void {
		if (field.useAsSlug) draft[field.name] = slugifyValue(field, String(draft[field.useAsSlug] ?? ''));
	}

	// Baseline por locale, inicializado durante SSR para evitar el flash de
	// Publish activo; cada locale compara contra su propia huella.
	let lastPersistedFingerprints = $state<Record<string, string>>({
		[activeLocale]: autosaveFingerprint(toBody()),
	});
	const lastPersistedFingerprint = $derived(lastPersistedFingerprints[activeLocale] ?? '');
	const publishUnchanged = $derived(
		draftsEnabled && isUnchangedPublished(effectiveStatus, toBody(), lastPersistedFingerprint),
	);

	function nextAutosaveRevision(): number {
		lastAutosaveRevision = Math.max(Date.now() * 1000, lastAutosaveRevision + 1);
		return lastAutosaveRevision;
	}

	async function refreshVersionsCount() {
		if (!versionsHref) return;
		try {
			const response = await fetch(`/api/globals/${encodeURIComponent(slug)}/versions?limit=1`);
			if (!response.ok) return;
			const result: unknown = await response.json();
			if (result && typeof result === 'object' && 'totalDocs' in result &&
				typeof result.totalDocs === 'number') {
				currentVersionsCount = result.totalDocs;
			}
		} catch {
			// A failed count refresh must not turn a successful global save into an error.
		}
	}

	async function load() {
		resetMessage();
		try {
			const res = await fetch(`/api/globals/${slug}${draftsEnabled ? '?draft=true' : ''}`);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			doc = (await res.json()) as Record<string, unknown>;
			error = '';
			// R8.2: bootstrapea los mapas por locale completos (R7.3).
			await refreshLocalizedDoc();
			initDraft();
			if (activeLocale) markDraftSaved(activeLocale);
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}

	async function save(action: 'default' | 'draft' | 'publish' | 'unpublish' | 'autosave' = 'default') {
		const saveAction = action === 'default' && draftsEnabled ? 'publish' : action;
		// R8.2: locale capturado al iniciar el guardado; una respuesta tardía no
		// debe actualizar las huellas del locale que quedó activo.
		const saveLocale = activeLocale;
		if (activeSave) return;
		if (lockDisabled) return;
		if (saveAction === 'publish' && publishUnchanged) return;
		resetMessage();
		if (draftsEnabled && !draftsValidate && (saveAction === 'draft' || saveAction === 'autosave')) {
			fieldErrors = {};
		} else {
			const nextErrors = collectErrors(fields, draft, {
				mode: 'edit',
				root: draft,
				event: 'submit',
			});
			fieldErrors = nextErrors;
			if (Object.keys(nextErrors).length > 0) {
				error = t('validation.correctFormErrors');
				return;
			}
		}
		const body = toBody();
		const inputFingerprint = JSON.stringify(body);
		const autosaveInputFingerprint = saveAction === 'autosave' ? autosaveFingerprint(body) : '';
		if (draftsEnabled) {
			if (saveAction === 'publish') body._status = 'published';
			else if (saveAction === 'draft' || saveAction === 'autosave' || saveAction === 'unpublish') body._status = 'draft';
		}
		activeSave = true;
		const autosaveRevision = saveAction === 'autosave' ? nextAutosaveRevision() : undefined;
		if (saveAction === 'autosave') autosaveStatus = 'saving';
		try {
			const query = saveAction === 'autosave'
				? '?draft=true&autosave=true'
				: draftsEnabled && (saveAction === 'draft' || saveAction === 'publish') ? '?draft=true' : '';
			// R7.2/R8.2: la escritura persiste los campos `localized` solo en el locale activo.
			const localeQuery = activeLocale
				? `${query ? '&' : '?'}locale=${encodeURIComponent(activeLocale)}`
				: '';
			const headers: Record<string, string> = { 'Content-Type': 'application/json' };
			if (autosaveRevision !== undefined) headers[AUTOSAVE_REVISION_HEADER] = String(autosaveRevision);
			const res = await fetch(`/api/globals/${slug}${query}${localeQuery}`, {
				method: 'POST',
				headers,
				body: JSON.stringify(body),
			});
			if (!res.ok) {
				let msg = `HTTP ${res.status}`;
				if (isLockConflict(res.status)) {
					lockLost = true;
					lockReadOnly = true;
					lockSession?.stop();
					toast.error(t('form.lockLost'));
				}
				try {
					const errBody: unknown = await res.json();
					if (saveAction !== 'autosave') {
						const serverFieldErrors = validationFieldErrorsFromResponse(errBody);
						if (Object.keys(serverFieldErrors).length > 0) fieldErrors = serverFieldErrors;
					}
					if (errBody && typeof errBody === 'object') {
						const record = errBody as Record<string, unknown>;
						const first = Array.isArray(record.errors)
							? (record.errors[0] as Record<string, unknown> | undefined)
							: undefined;
						if (first && typeof first.message === 'string') msg = first.message;
						else if (typeof record.error === 'string') msg = record.error;
					}
				} catch {
					// si el body no es JSON, quedamos con el mensaje HTTP
				}
				throw new Error(msg);
			}
			const updatedDoc = (await res.json()) as Record<string, unknown>;
			const formUnchanged = JSON.stringify(toBody()) === inputFingerprint;
			doc = updatedDoc;
			// Tras escribir un locale se recargan los mapas completos (R8.2).
			await refreshLocalizedDoc();
			if (formUnchanged) {
				if (saveAction === 'autosave') {
					syncDraftFromServer();
					// El contenido autosavado está persistido: la línea base del
					// locale debe reconocerlo (sin avisos en falso al cambiar).
					markDraftSaved(saveLocale);
				} else {
					initDraft();
					markDraftSaved(activeLocale);
				}
			}
			lastSavedAt = typeof updatedDoc.updatedAt === 'string'
				? updatedDoc.updatedAt
				: new Date().toISOString();
			if (formUnchanged) {
				const fingerprint = autosaveFingerprint(toBody());
				lastAutosaveFingerprints[saveLocale] = fingerprint;
				lastPersistedFingerprints[saveLocale] = fingerprint;
			}
			await refreshVersionsCount();
			if (
				livePreviewEnabled &&
				(saveAction === 'draft' || saveAction === 'autosave' || saveAction === 'publish' || saveAction === 'unpublish')
			) {
				void livePreviewEmitter.sendDocumentEvent(saveAction);
			}
			if (saveAction === 'autosave') {
				delete lastFailedAutosaveFingerprints[saveLocale];
				autosaveStatus = 'saved';
			}
			message = saveAction === 'autosave' ? '' : saveAction === 'draft' ? t('notifications.draftSaved') : t('notifications.saved');
			error = '';
			if (saveAction !== 'autosave') toast.success(message);
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
			if (saveAction === 'autosave') {
				lastFailedAutosaveFingerprints[saveLocale] = autosaveInputFingerprint;
				autosaveStatus = 'error';
			}
			toast.error(error);
		} finally {
			activeSave = false;
		}
	}

	/** R8.4: acción equivalente a `publishAllLocales`/`unpublishAllLocales` en globals (R6.5/R6.8). */
	async function saveStatusAllLocales(publish: boolean) {
		if (activeSave || !localizedStatus) return;
		activeSave = true;
		try {
			const body = allLocalesBody();
			body._status = publish ? 'published' : 'draft';
			const res = await fetch(`/api/globals/${slug}?draft=true&${publish ? 'publish-all-locales' : 'unpublish-all-locales'}=true&locale=all`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(body),
			});
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const updatedDoc = (await res.json()) as Record<string, unknown>;
			doc = updatedDoc;
			await refreshLocalizedDoc();
			// Refresca el borrador del locale activo y las líneas base de todos
			// los locales: el contenido promocionado es el estado persistido.
			draft = formatDraft(doc, activeLocale);
			markAllLocalesSaved();
			lastSavedAt = typeof updatedDoc.updatedAt === 'string' ? updatedDoc.updatedAt : new Date().toISOString();
			await refreshVersionsCount();
			message = t('notifications.saved');
			toast.success(message);
		} catch (e) {
			const reason = e instanceof Error ? e.message : String(e);
			error = reason;
			toast.error(reason);
		} finally {
			activeSave = false;
		}
	}

	/** V4.11: encola publish/unpublish futuro del global; el worker lo ejecuta al vencer. */
	async function scheduleStatus(status: 'published' | 'draft') {
		if (!scheduleDate) {
			error = t('form.scheduleDateRequired');
			toast.error(error);
			return;
		}
		scheduleBusy = true;
		try {
			const res = await fetch('/api/flexicms-jobs/schedule-publish', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					global: slug,
					status,
					waitUntil: new Date(scheduleDate).toISOString(),
					allLocales: localizedStatus,
				}),
			});
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			message = t('form.scheduled');
			toast.success(message);
			scheduleDate = '';
		} catch (e) {
			const reason = e instanceof Error ? e.message : String(e);
			error = reason;
			toast.error(reason);
		} finally {
			scheduleBusy = false;
		}
	}

	async function revertToPublished() {
		if (!revertVersionId || !confirm(t('form.revertConfirm'))) return;
		try {
			const response = await fetch(`/api/globals/${encodeURIComponent(slug)}/versions/${encodeURIComponent(revertVersionId)}`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
			});
			if (!response.ok) throw new Error(`HTTP ${response.status}`);
			toast.success(t('notifications.revertedToPublished'));
			window.location.reload();
		} catch (e) {
			const message = e instanceof Error ? e.message : String(e);
			error = message;
			toast.error(message);
		}
	}

	onMount(() => {
		let cancelled = false;
		void (async () => {
			if (!initial) await load();
			// Los datos de las páginas de Admin llegan localizados desde SSR; no
			// hace falta una petición cliente que cambie el estado de los botones.
			if (cancelled) return;
			lastAutosaveFingerprints[activeLocale] = autosaveFingerprint(toBody());
			lastPersistedFingerprints[activeLocale] = autosaveFingerprint(toBody());
			if (lastLocale) markDraftSaved(lastLocale);
			if (typeof doc.updatedAt === 'string') lastSavedAt = doc.updatedAt;
			autosaveReady = true;
		})();
		if (lockState?.enabled && lockEndpoint) {
			lockSession = startLockSession({
				endpoint: lockEndpoint,
				initial: lockState,
				durationSeconds: lockDuration,
				onAcquired: () => { lockLost = false; },
				onLost: () => {
					lockLost = true;
					lockReadOnly = true;
					toast.error(t('form.lockLost'));
				},
			});
			window.addEventListener('pagehide', releaseLock);
		}
		return () => {
			cancelled = true;
			autosaveReady = false;
			if (lockSession) {
				window.removeEventListener('pagehide', releaseLock);
				lockSession.release();
				lockSession = null;
			}
		};
	});

	function releaseLock() {
		lockSession?.release();
	}

	$effect(() => {
		const fingerprint = autosaveFingerprint(toBody());
		if (!shouldScheduleAutosave({
			enabled: draftsEnabled && autosaveOptions.enabled && !lockDisabled,
			ready: autosaveReady,
			saving: activeSave,
			fingerprint,
			lastSavedFingerprint: lastAutosaveFingerprint,
			lastFailedFingerprint: lastFailedAutosaveFingerprint,
		})) return;
		const timer = window.setTimeout(() => { void save('autosave'); }, autosaveOptions.interval);
		return () => window.clearTimeout(timer);
	});

	// admin/preview R3.2–R3.4: URL inicial de SSR y re-evaluación debounced del
	// global sin guardar contra el endpoint interno, con el locale activo.
	let previewUrl = $state<string | null>(previewURL);
	let previewRequestID = 0;
	let previewInitialized = false;
	$effect(() => {
		if (!previewEnabled || lockDisabled) return;
		const doc = toBody();
		const locale = activeLocale || undefined;
		if (!previewInitialized) {
			previewInitialized = true;
			return;
		}
		const timer = window.setTimeout(() => {
			const requestID = ++previewRequestID;
			void fetchPreviewUrl({
				global: slug,
				id: (initial?.id ?? doc.id) as string | number | undefined,
				doc,
				...(locale ? { locale } : {}),
			}).then((url) => {
				if (requestID === previewRequestID) previewUrl = url;
			});
		}, autosaveOptions.interval);
		return () => window.clearTimeout(timer);
	});

	// live-preview Fase 4: mismo estado de popup y emisor que DocForm, para globals.
	let livePreviewOpen = $state(livePreviewInitiallyOpen);
	let livePreviewPopupWindow: Window | null = null;
	let livePreviewPopupOpen = $state(false);
	let livePreviewFrame: HTMLIFrameElement | null = null;
	let livePreviewUrl = $state<string | null>(livePreviewURL);
	const livePreviewPanelOpen = $derived(
		livePreviewOpen && !livePreviewPopupOpen && Boolean(livePreviewUrl),
	);

	const livePreviewEmitter: LivePreviewEmitter = createLivePreviewEmitter({
		getDocument: () => doc,
		getTarget: () =>
			livePreviewPopupOpen ? livePreviewPopupWindow : livePreviewFrame?.contentWindow ?? null,
		getURL: () => livePreviewUrl,
		isActive: () => livePreviewOpen && Boolean(livePreviewUrl),
		payload: () => ({
			global: slug,
			id: (doc.id ?? initial?.id) as string | number | undefined,
			doc,
			...(activeLocale ? { locale: activeLocale } : {}),
		}),
		setURL: (url) => { livePreviewUrl = url; },
	});

	$effect(() => {
		const onMessage = (event: MessageEvent) => livePreviewEmitter.handleMessage(event);
		window.addEventListener('message', onMessage);
		return () => window.removeEventListener('message', onMessage);
	});

	$effect(() => {
		if (!livePreviewPopupOpen) return;
		const timer = window.setInterval(() => {
			if (!livePreviewPopupWindow || livePreviewPopupWindow.closed) {
				window.clearInterval(timer);
				livePreviewPopupWindow = null;
				livePreviewPopupOpen = false;
			}
		}, 500);
		return () => window.clearInterval(timer);
	});

	$effect(() => {
		if (!livePreviewOpen && livePreviewPopupOpen) closeLivePreviewPopup();
	});

	$effect(() => {
		const onUnload = () => closeLivePreviewPopup();
		window.addEventListener('beforeunload', onUnload);
		return () => window.removeEventListener('beforeunload', onUnload);
	});

	function closeLivePreviewPopup(): void {
		const popup = livePreviewPopupWindow;
		livePreviewPopupWindow = null;
		livePreviewPopupOpen = false;
		if (popup && !popup.closed) popup.close();
	}

	function persistLivePreview(open: boolean): void {
		fetch('/api/admin/preferences', {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ key: livePreviewKey(slug), value: open }),
		}).catch(() => {});
	}

	// live-preview R5.1: form state sin guardar, inmediato (coalescido a un
	// envío por frame). Solo aplica en modo client-side: el emisor ignora los
	// envíos en modo server (allí el refresco lo dispara save/autosave).
	let livePreviewClientInitialized = false;
	$effect(() => {
		if (!livePreviewEnabled || lockDisabled) return;
		toBody();
		if (!livePreviewClientInitialized) {
			livePreviewClientInitialized = true;
			return;
		}
		if (typeof window.requestAnimationFrame !== 'function') {
			void livePreviewEmitter.sendFormState();
			return;
		}
		const frame = window.requestAnimationFrame(() => {
			void livePreviewEmitter.sendFormState();
		});
		return () => window.cancelAnimationFrame(frame);
	});
</script>

<section class="admin-global" class:collection-edit--is-live-previewing={livePreviewPanelOpen} gutter--left gutter--right>
	<Toaster position="bottom-right" richColors />
	{#if lockState?.enabled}
		<DocumentLockBanner
			{lockState}
			{label}
			listURL={lockListURL}
			endpoint={lockEndpoint}
			readOnly={lockReadOnly}
			lost={lockLost}
			onReadOnly={() => { lockReadOnly = true; }}
			onTakeOver={() => { lockLost = false; }}
		/>
	{/if}
	<h1 class="admin-global-title">{label}</h1>
	{#if resolvedDescription}<p class="custom-view-description">{resolvedDescription}</p>{/if}
	<div class="admin-global-actions" aria-live="polite">
		<span>{t('form.status')} {adminDocumentStatus(draftsEnabled ? effectiveStatus : undefined, Boolean(revertVersionId)) === 'Draft' ? t('form.statusDraft') : adminDocumentStatus(draftsEnabled ? effectiveStatus : undefined, Boolean(revertVersionId)) === 'Changed' ? t('form.statusChanged') : t('form.statusPublished')}</span>
		{#if autosaveOptions.enabled}<span>{autosaveStatus === 'saving' ? t('form.saving') : autosaveStatus === 'error' ? t('form.saveError') : lastSavedAt ? t('form.savedAt', { time: new Date(lastSavedAt).toLocaleTimeString(translation.i18n.language) }) : t('form.pending')}</span>{/if}
		{#if versionsHref}<a href={versionsHref}>{t('form.versions', { count: currentVersionsCount })}</a>{/if}
	</div>

	<div class="admin-global-layout">
	<form
		novalidate
		class="admin-global-form"
		dir={activeRtl ? 'rtl' : undefined}
		onsubmit={(e) => {
			e.preventDefault();
			if (lockDisabled) return;
			save();
		}}
	>
		{#each fields as field, i (field.name || `layout-frame-${i}`)}
			{#if isFieldRenderable(field, 'edit')}
				<FieldRenderer
					field={field}
					path={field.name}
					value={draft[field.name]}
					initialValue={doc[field.name]}
					data={draft}
					sibling={draft}
					errors={fieldErrors}
					mode="edit"
					disabled={isFieldDisabled(field, 'edit') || lockDisabled}
					autogenActive={slugUnlocked[field.name] ?? true}
					onAutogenToggle={(unlocked) => { slugUnlocked[field.name] = unlocked; }}
					onRegenerate={field.autogenName && field.useAsSlug ? () => regenerateSlug(field) : undefined}
				onJoinRefresh={(path, value) => { draft[path] = value; }}
					{draftsEnabled}
					oninput={(path, value) => {
						draft[path] = value;
					}}
				/>
			{/if}
		{/each}
		<div class="admin-global-actions__buttons">
			{#if draftsEnabled && (!autosaveOptions.enabled || autosaveOptions.showSaveDraftButton)}<button type="button" onclick={() => save('draft')} disabled={!canUpdate || activeSave || lockDisabled}>{t('form.saveAsDraft')}</button>{/if}
			{#if draftsEnabled && effectiveStatus === 'published'}<button type="button" onclick={() => save('unpublish')} disabled={!canUpdate || activeSave || lockDisabled}>{t('form.unpublish')}</button>{/if}
			{#if effectiveStatus === 'draft' && revertVersionId}<button type="button" onclick={revertToPublished} disabled={!canUpdate || activeSave || lockDisabled}>{t('form.revertToPublished')}</button>{/if}
			{#if localizedStatus && canUpdate}
				<button type="button" onclick={() => saveStatusAllLocales(true)} disabled={activeSave || lockDisabled}>{t('form.publishAllLocales')}</button>
				{#if effectiveStatus === 'published'}
					<button type="button" onclick={() => saveStatusAllLocales(false)} disabled={activeSave || lockDisabled}>{t('form.unpublishAllLocales')}</button>
				{/if}
			{/if}
			{#if schedulePublishEnabled && canUpdate}
				<input type="datetime-local" aria-label={t('form.scheduleDate')} bind:value={scheduleDate} disabled={scheduleBusy || lockDisabled} />
				<button type="button" onclick={() => scheduleStatus('published')} disabled={scheduleBusy || lockDisabled || !scheduleDate}>{t('form.schedulePublish')}</button>
				<button type="button" onclick={() => scheduleStatus('draft')} disabled={scheduleBusy || lockDisabled || !scheduleDate}>{t('form.scheduleUnpublish')}</button>
			{/if}
			{#if livePreviewEnabled && livePreviewUrl}
				<LivePreviewToggler bind:open={livePreviewOpen} onToggle={persistLivePreview} label={t('form.livePreview')} exitLabel={t('form.exitLivePreview')} />
			{/if}
			{#if previewEnabled && previewUrl}
				<a
					aria-label={t('form.preview')}
					class="preview-btn"
					href={previewUrl}
					id="preview-button"
					target="_blank"
					title={t('form.preview')}
					rel="noopener noreferrer"
				>
					<svg class="icon icon--externalLink" viewBox="0 0 20 20" xmlns="http://www.w3.org/2000/svg">
						<path class="stroke" d="M16 10.6667V14.6667C16 15.0203 15.8595 15.3594 15.6095 15.6095C15.3594 15.8595 15.0203 16 14.6667 16H5.33333C4.97971 16 4.64057 15.8595 4.39052 15.6095C4.14048 15.3594 4 15.0203 4 14.6667V5.33333C4 4.97971 4.14048 4.64057 4.39052 4.39052C4.64057 4.14048 4.97971 4 5.33333 4H9.33333M16 4L10 10M16 4H12M16 4V8" stroke-linecap="square"></path>
					</svg>
				</a>
			{/if}
			<button type="submit" disabled={!canUpdate || activeSave || lockDisabled || publishUnchanged}>{draftsEnabled ? t('form.publish') : t('general.save')}</button>
		</div>
	</form>
	{#if livePreviewPanelOpen}
		<LivePreview
			open={livePreviewPanelOpen}
			url={livePreviewUrl}
			breakpoints={livePreviewBreakpoints}
			onPopupOpen={(popup) => {
				if (!popup) return;
				livePreviewPopupWindow = popup;
				livePreviewPopupOpen = true;
			}}
			onFrameLoad={(frame) => { livePreviewFrame = frame; }}
		/>
	{/if}
	</div>

	{#if error}<p class="admin-global-error">{error}</p>{/if}
	{#if message}<p class="admin-global-ok">{message}</p>{/if}
	{#if relatedDrawer}<FormDrawer request={relatedDrawer} onClose={() => (relatedDrawer = null)} />{/if}
</section>

<style>
	.admin-global {
		padding-block: var(--admin-space-4);
	}

	.admin-global-layout {
		display: flex;
		align-items: flex-start;
	}

	.admin-global-layout > .admin-global-form {
		flex: 1;
		min-width: 0;
	}

	.admin-global.collection-edit--is-live-previewing .admin-global-form {
		width: 40%;
	}

	.admin-global-form {
		display: grid;
		gap: var(--admin-space-3);
		max-width: 40rem;
	}

	.admin-global-title {
		margin: 0 0 var(--admin-space-3);
		font-size: 1.5rem;
	}

	.admin-global-form button[type='submit'] {
		justify-self: start;
		padding: var(--admin-space-2) var(--admin-space-3);
		border: none;
		border-radius: var(--admin-radius-sm);
		background: var(--admin-accent);
		color: var(--admin-accent-fg);
		font-weight: 600;
		cursor: pointer;
	}
	.admin-global-actions, .admin-global-actions__buttons { display: flex; align-items: center; gap: .75rem; flex-wrap: wrap; }
	.admin-global-actions { margin: 0 0 var(--admin-space-3); color: var(--admin-fg-muted); font-size: .9rem; }

	.admin-global-form button[type='submit']:hover {
		filter: brightness(1.08);
	}

	.admin-global-error {
		margin-block: var(--admin-space-2);
		color: #cf222e;
	}

	.admin-global-ok {
		margin-block: var(--admin-space-2);
		color: var(--admin-accent);
	}
</style>
