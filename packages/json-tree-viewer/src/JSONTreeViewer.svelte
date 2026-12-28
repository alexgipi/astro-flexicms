<script lang="ts">
	import {
		formatJsonPrimitive,
		isJsonContainer,
		jsonEntries,
		jsonKeyLabel,
		jsonValueKind,
	} from './json-tree';

	interface Props {
		/** JSON value to render as a collapsible tree. */
		json: unknown;
		/** Optional class for the outer wrapper. */
		class?: string;
	}

	let { json, class: className = '' }: Props = $props();

	// Collapsed state is keyed by the structural path of each container so it
	// survives small updates to the JSON (e.g. changing API query parameters).
	let collapsed = $state<Record<string, boolean>>({});

	function toggle(path: string) {
		collapsed[path] = !collapsed[path];
	}

	function isCollapsed(path: string): boolean {
		return collapsed[path] === true;
	}
</script>

{#snippet renderBranch(
	key: string | null,
	value: unknown,
	path: string,
	isLast: boolean,
	depth: 'top' | 'nested',
	rootNode: boolean,
)}
	{#if isJsonContainer(value)}
		{@const entries = jsonEntries(value)}
		{@const empty = entries.length === 0}
		{@const brackets = Array.isArray(value) ? ['[', ']'] : ['{', '}']}
		{@const openBracket = brackets[0]}
		{@const closeBracket = brackets[1]}
		{@const closed = isCollapsed(path)}
		{@const comma = isLast ? '' : ','}
		<li class="jtv-node" class:jtv-node--root={rootNode}>
			<button
				type="button"
				class="jtv-toggle"
				class:jtv-toggle--empty={empty}
				aria-label="toggle"
				aria-expanded={empty ? undefined : !closed}
				onclick={() => {
					if (!empty) toggle(path);
				}}
			>
				{#if !empty}
					<svg
						class="jtv-icon jtv-toggle-icon {closed
							? 'jtv-toggle-icon--closed'
							: 'jtv-toggle-icon--open'}"
						height="100%"
						viewBox="0 0 20 20"
						width="100%"
						xmlns="http://www.w3.org/2000/svg"
						aria-hidden="true"
					>
						<path class="stroke" d="M14 8L10 12L6 8" stroke-linecap="square"></path>
					</svg>
				{/if}
				<span>
					{#if key !== null}<span>{jsonKeyLabel(key)}</span>{/if}<span
						class="jtv-bracket jtv-bracket--position-start"
					>{openBracket}</span>{#if empty}<span
							class="jtv-bracket jtv-bracket--position-end"
						>{closeBracket}{comma}</span>{/if}
				</span>
			</button>
			<ul class="jtv-children jtv-children--nested">
				{#if !empty && !closed}
					{#each entries as entry, index (index)}
						{@render renderBranch(
							entry.key,
							entry.value,
							`${path}.${index}`,
							index === entries.length - 1,
							'nested',
							false,
						)}
					{/each}
				{/if}
			</ul>
			{#if !empty}
				<span class="jtv-bracket--nested">
					<span class="jtv-bracket jtv-bracket--position-end">{closeBracket}{comma}</span>
				</span>
			{/if}
		</li>
	{:else}
		<li
			class="jtv-row jtv-row--{depth} jtv-value-type--{jsonValueKind(value)}"
			class:jtv-row--root={rootNode}
		>
			{#if key !== null}<span>{jsonKeyLabel(key)}</span>{/if}<span class="jtv-value"
				>{formatJsonPrimitive(value)}</span
			>{#if !isLast},{/if}
		</li>
	{/if}
{/snippet}

<div class="json-tree-viewer {className}">
	<ul class="jtv-list">
		{@render renderBranch(null, json, '$', true, 'top', true)}
	</ul>
</div>

<style>
	.json-tree-viewer {
		--jtv-string-color: var(--color-success-450, #1294cc);
		--jtv-number-color: var(--color-warning-450, #cc780f);
		--jtv-tab-width: 24px;
		--jtv-base: var(--base, 20px);
		font-family: var(--font-mono, 'SF Mono', Menlo, Consolas, Monaco, monospace);
		font-size: 13px;
		line-height: 20px;
	}

	.jtv-list {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.json-tree-viewer li {
		list-style: none;
	}

	.jtv-children {
		position: relative;
		margin: 0;
		padding-left: var(--jtv-tab-width);
		list-style: none;
	}

	.jtv-children--nested li {
		padding-left: 8px;
	}

	.jtv-children::before {
		content: '';
		position: absolute;
		top: 0;
		width: 1px;
		height: 100%;
		border-left: 1px dashed var(--theme-elevation-200, #d0d0d0);
	}

	.jtv-toggle {
		appearance: none;
		position: relative;
		left: 0;
		display: flex;
		align-items: center;
		gap: 10px 14px;
		width: calc(100% + 3px);
		margin: 0;
		padding: 0;
		border: 0;
		border-radius: 3px 0 0 3px;
		background-color: var(--theme-elevation-50, #f5f5f5);
		color: inherit;
		font: inherit;
		line-height: 20px;
		text-align: left;
		cursor: pointer;
	}

	.jtv-toggle:not(.jtv-toggle--empty) {
		margin-left: calc(var(--jtv-tab-width) * -1 - 10px);
	}

	.jtv-toggle .jtv-toggle-icon .stroke {
		fill: none;
		stroke: var(--theme-elevation-400, #8d8d8d);
		stroke-width: 1px;
	}

	.jtv-toggle:hover {
		background-color: var(--theme-elevation-100, #ebebeb);
	}

	.jtv-toggle--empty {
		cursor: default;
		pointer-events: none;
	}

	.jtv-icon {
		display: block;
		width: 20px;
		height: 20px;
		transition: all;
	}

	.jtv-toggle-icon--open {
		transform: rotate(0deg);
	}

	.jtv-toggle-icon--closed {
		transform: rotate(-90deg);
	}

	.jtv-value-type--number .jtv-value {
		color: var(--jtv-number-color);
	}

	.jtv-value-type--string .jtv-value {
		color: var(--jtv-string-color);
	}

	.jtv-bracket {
		position: relative;
	}

	.jtv-bracket--position-end {
		left: 2px;
		width: calc(100% - 5px);
	}

	.jtv-node--root > .jtv-toggle {
		column-gap: 6px;
		margin-left: 0;
	}

	.jtv-node--root > .jtv-toggle .jtv-toggle-icon {
		margin-left: -4px;
	}

	.jtv-node--root > .jtv-children {
		padding-left: var(--jtv-base);
	}

	.jtv-node--root > .jtv-bracket--nested > .jtv-bracket--position-end {
		padding-left: 16px;
	}
</style>
