<script lang="ts">
	import type { ChatToolPart } from '../../types';

	let { part }: { part: ChatToolPart } = $props();

	interface FieldMeta {
		name?: string;
		type?: string;
		required?: boolean;
		localized?: boolean;
		fields?: FieldMeta[];
		blocks?: Array<{ slug?: string; fields?: FieldMeta[] }>;
	}
	interface OwnerMeta {
		slug?: string;
		trash?: boolean;
		useAsTitle?: string;
		defaultColumns?: string[];
		fields?: FieldMeta[];
	}

	interface LocalizationMeta {
		locales?: string[];
		defaultLocale?: string;
	}

	const data = $derived.by(() => {
		const output = part.output;
		if (!output || typeof output !== 'object' || Array.isArray(output)) {
			return {
				localization: undefined as LocalizationMeta | undefined,
				collections: [],
				globals: [],
			} as {
				localization?: LocalizationMeta;
				collections: OwnerMeta[];
				globals: OwnerMeta[];
			};
		}
		const record = output as {
			localization?: LocalizationMeta;
			collections?: OwnerMeta[];
			globals?: OwnerMeta[];
		};
		return {
			localization:
				record.localization && typeof record.localization === 'object'
					? record.localization
					: undefined,
			collections: Array.isArray(record.collections) ? record.collections : [],
			globals: Array.isArray(record.globals) ? record.globals : [],
		};
	});

	const localeSummary = $derived(
		data.localization?.locales?.length
			? `${data.localization.locales.join(', ')}${
					data.localization.defaultLocale
						? ` (default: ${data.localization.defaultLocale})`
						: ''
				}`
			: '',
	);

	function fieldLabel(field: FieldMeta): string {
		const suffix = field.required ? '*' : '';
		const localized = field.localized ? ' [localized]' : '';
		return `${field.name ?? '?'}: ${field.type ?? '?'}${suffix}${localized}`;
	}

	function ownerMetaLabel(owner: OwnerMeta): string {
		const parts: string[] = [];
		if (owner.useAsTitle) parts.push(`title: ${owner.useAsTitle}`);
		if (Array.isArray(owner.defaultColumns) && owner.defaultColumns.length > 0) {
			parts.push(`columns: ${owner.defaultColumns.join(', ')}`);
		}
		return parts.join(' · ');
	}
</script>

<div class="fc-widget fc-widget--describe">
	<div class="fc-widget__head">
		<span class="fc-widget__title">Content schema</span>
		<span class="fc-widget__meta">
			{data.collections.length} collections · {data.globals.length} globals
			{#if localeSummary}
				· locales: {localeSummary}
			{/if}
		</span>
	</div>
	{#each [...data.collections, ...data.globals] as owner, index (owner.slug ?? index)}
		<div class="fc-widget__owner">
			<div class="fc-widget__owner-name">
				{owner.slug}
				{#if owner.trash}
					<span class="fc-widget__badge">trash</span>
				{/if}
			</div>
			{#if Array.isArray(owner.fields)}
				<div class="fc-widget__fields">
					{owner.fields.slice(0, 40).map(fieldLabel).join(' · ')}
				</div>
			{:else if ownerMetaLabel(owner)}
				<div class="fc-widget__fields">{ownerMetaLabel(owner)}</div>
			{/if}
		</div>
	{/each}
</div>

<style>
	.fc-widget { width: 100%; min-width: 0; font-size: 12px; line-height: 1.4; color: var(--fc-chat-assistant-bubble-fg, #1f2328); }
	.fc-widget__head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
	.fc-widget__title { font-weight: 600; }
	.fc-widget__meta { color: var(--fc-chat-muted, #59636e); font-size: 11px; }
	.fc-widget__owner { padding: 6px 8px; border: 1px solid var(--fc-chat-border, #ddd); border-radius: 8px; background: var(--fc-chat-assistant-bubble-bg, #f6f8fa); margin-bottom: 4px; }
	.fc-widget__owner-name { font-weight: 600; }
	.fc-widget__badge { margin-inline-start: 6px; padding: 1px 5px; border: 1px solid var(--fc-chat-border, #ddd); border-radius: 999px; color: var(--fc-chat-muted, #59636e); font-size: 10px; font-weight: 500; }
	.fc-widget__fields { color: var(--fc-chat-muted, #59636e); font-size: 11px; overflow-wrap: anywhere; }
</style>
