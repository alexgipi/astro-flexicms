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
		fields?: FieldMeta[];
	}

	const data = $derived.by(() => {
		const output = part.output;
		if (!output || typeof output !== 'object' || Array.isArray(output)) {
			return { collections: [], globals: [] } as { collections: OwnerMeta[]; globals: OwnerMeta[] };
		}
		const record = output as { collections?: OwnerMeta[]; globals?: OwnerMeta[] };
		return {
			collections: Array.isArray(record.collections) ? record.collections : [],
			globals: Array.isArray(record.globals) ? record.globals : [],
		};
	});

	function fieldLabel(field: FieldMeta): string {
		const suffix = field.required ? '*' : '';
		const localized = field.localized ? ' [localized]' : '';
		return `${field.name ?? '?'}: ${field.type ?? '?'}${suffix}${localized}`;
	}
</script>

<div class="fc-widget fc-widget--describe">
	<div class="fc-widget__head">
		<span class="fc-widget__title">Content schema</span>
		<span class="fc-widget__meta">
			{data.collections.length} collections · {data.globals.length} globals
		</span>
	</div>
	{#each [...data.collections, ...data.globals] as owner, index (owner.slug ?? index)}
		<div class="fc-widget__owner">
			<div class="fc-widget__owner-name">{owner.slug}</div>
			<div class="fc-widget__fields">
				{(owner.fields ?? []).slice(0, 40).map(fieldLabel).join(' · ')}
			</div>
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
	.fc-widget__fields { color: var(--fc-chat-muted, #59636e); font-size: 11px; overflow-wrap: anywhere; }
</style>
