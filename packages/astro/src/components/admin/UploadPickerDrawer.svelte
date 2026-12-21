<script lang="ts">
	import { tick, type Component } from 'svelte';
	import { getTranslation } from '../../svelte-i18n.svelte';
	import { DEFAULT_LIMIT } from '@flexicms/core/pagination';
	import type { CollectionLabels, ConfiguredLabel, FieldType } from '@flexicms/core/flexi/types';

	interface PickerField {
		name: string;
		type: FieldType;
		label: ConfiguredLabel;
		relationTo?: string | string[];
		hasMany?: boolean;
		components?: { Cell?: string };
	}

	interface PickerTarget {
		slug: string;
		labels?: CollectionLabels;
		canCreate: boolean;
		uploadThumbnailSize?: string;
		fields: PickerField[];
		defaultColumns: string[];
		relatedUseAsTitle?: Record<string, string>;
		canTrash: boolean;
		canDeletePermanently: boolean;
		trashEnabled: boolean;
		draftsEnabled: boolean;
	}

	interface Props {
		open: boolean;
		target: PickerTarget | undefined;
		label: string;
		selectedIds?: string[];
		multiple?: boolean;
		fetchDocs: (request: { page: number; limit: number; search: string }) => Promise<{
			docs?: Record<string, unknown>[];
			totalDocs?: number;
			totalPages?: number;
			hasPrevPage?: boolean;
			hasNextPage?: boolean;
		}>;
		onpick: (doc: Record<string, unknown>) => void;
		onunpick?: (doc: Record<string, unknown>) => void;
		onpickmany?: (docs: Record<string, unknown>[]) => void;
		onunpickmany?: (docs: Record<string, unknown>[]) => void;
		oncreate: () => void;
		onclose: () => void;
	}

	let {
		open,
		target,
		label,
		selectedIds = [],
		multiple = false,
		fetchDocs,
		onpick,
		onunpick = undefined,
		onpickmany = undefined,
		onunpickmany = undefined,
		oncreate,
		onclose,
	}: Props = $props();
	const { t } = getTranslation();
	let panel: HTMLElement | undefined = $state();
	/** CollectionView (tabla/grid completa) se carga solo al abrir el picker. */
	let PickerView = $state<Component<any> | null>(null);

	$effect(() => {
		if (!open || !target || PickerView) return;
		void import('./CollectionView.svelte')
			.then((module) => {
				PickerView = module.default;
			})
			.catch((error) => {
				console.error('[flexicms] No se pudo cargar el selector de documentos', error);
			});
	});

	$effect(() => {
		if (!open || typeof document === 'undefined') return;
		const previousOverflow = document.body.style.overflow;
		document.body.style.overflow = 'hidden';
		return () => { document.body.style.overflow = previousOverflow; };
	});

	$effect(() => {
		if (!open) return;
		void tick().then(() => panel?.focus());
		const handleKeydown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				event.preventDefault();
				event.stopPropagation();
				onclose();
			}
		};
		window.addEventListener('keydown', handleKeydown);
		return () => window.removeEventListener('keydown', handleKeydown);
	});
</script>

{#if open && target}
	<div class="upd-layer">
		<button type="button" class="upd-backdrop" aria-label={t('fields.closeDialog')} onclick={onclose}></button>
		<div
			bind:this={panel}
			class="upd-panel"
			role="dialog"
			aria-modal="true"
			aria-label={label}
			tabindex="-1"
		>
			{#if PickerView}
				<PickerView
					slug={target.slug}
					labels={target.labels}
					uploadEnabled={true}
					draftsEnabled={target.draftsEnabled}
					uploadThumbnailSize={target.uploadThumbnailSize}
					fields={target.fields}
					defaultColumns={target.defaultColumns}
					relatedUseAsTitle={target.relatedUseAsTitle ?? {}}
					initialDocs={[]}
					initialTotalDocs={0}
					initialTotalPages={1}
					initialHasPrevPage={false}
					initialHasNextPage={false}
					initialPage={1}
					initialLimit={DEFAULT_LIMIT}
					initialSearch=""
					initialNotFound=""
					initialColumns={null}
					initialView="list"
					canCreate={target.canCreate}
					canTrash={target.canTrash}
					canDeletePermanently={target.canDeletePermanently}
					trashEnabled={target.trashEnabled}
					trashView={false}
					picker={true}
					pickerMultiple={multiple}
					pickedIds={selectedIds}
					{fetchDocs}
					autoLoad={true}
					manageUrl={false}
					{onpick}
					{onunpick}
					{onpickmany}
					{onunpickmany}
					{oncreate}
					onclose={onclose}
				/>
			{:else}
				<div class="upd-loading" aria-busy="true"></div>
			{/if}
		</div>
	</div>
{/if}

<style>
	.upd-layer {
		position: fixed;
		z-index: 1200;
		inset: 0;
		display: flex;
		justify-content: flex-end;
	}

	.upd-backdrop {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		padding: 0;
		border: 0;
		background: rgb(0 0 0 / 12%);
		cursor: default;
	}

	.upd-loading {
		min-height: 120px;
	}

	.upd-panel {
		position: relative;
		z-index: 1;
		width: min(100% - 3.75rem, 120rem);
		height: 100%;
		padding-top: 1.5rem;
		overflow: auto;
		outline: none;
		background: var(--admin-bg);
		color: var(--admin-fg);
		box-shadow: -0.5rem 0 2rem rgb(0 0 0 / 16%);
	}

	@media (max-width: 40rem) {
		.upd-panel {
			width: 100%;
		}
	}
</style>
