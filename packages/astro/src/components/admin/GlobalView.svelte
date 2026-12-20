<script lang="ts">
	import type { AdminI18nClientConfig } from '../../i18n';
	import type { AdminLocaleClientConfig } from '../../localization';
	import type { FormFieldMeta } from '@flexicms/core/admin/form-meta';
	import type { ConfiguredLabel, LivePreviewBreakpoint } from '@flexicms/core/flexi/types';
	import type { DocumentLockState } from '@flexicms/core/locks';
	import type { RelationshipTargetsBootstrap } from '../../lib/relationship-targets-server';
	import DocForm from './DocForm.svelte';

	/**
	 * Adaptador de los globals al formulario de documento compartido.
	 * `DocForm` con `entity="global"` usa los endpoints `/api/globals/{slug}`,
	 * el mismo doc-header, layout de campos y barra de acciones que una
	 * colección, con la cabecera de estado reducida a Status + Last saved.
	 */
	let {
		i18n,
		localeConfig = null,
		slug,
		label,
		description = undefined,
		fields = [],
		initial = null,
		relationshipTargetsInitial = {},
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
		label: ConfiguredLabel;
		description?: ConfiguredLabel;
		fields: FormFieldMeta[];
		initial?: Record<string, unknown> | null;
		relationshipTargetsInitial?: RelationshipTargetsBootstrap;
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
</script>

<DocForm
	entity="global"
	mode="edit"
	{i18n}
	{localeConfig}
	{slug}
	{label}
	{description}
	{fields}
	{initial}
	{relationshipTargetsInitial}
	{previewEnabled}
	{previewURL}
	{livePreviewEnabled}
	{livePreviewInitiallyOpen}
	{livePreviewURL}
	{livePreviewBreakpoints}
	{versionsHref}
	{versionsCount}
	{draftsEnabled}
	{draftsValidate}
	{schedulePublishEnabled}
	{autosaveOptions}
	{revertVersionId}
	canSave={canUpdate}
	generate={slugLocks}
	{lockState}
	{lockEndpoint}
	{lockListURL}
	{lockDuration}
/>
