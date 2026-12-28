<script lang="ts">
	import type { Editor } from '@tiptap/core';

	import {
		hasCommand,
		runCommand,
		controlLabel,
		getControlDefinition,
		isSelectorId,
		BUILTIN_CONTROLS,
		SELECTOR_CONTROLS,
		type BuiltinControl,
		type ToolbarItem,
	} from './toolbar';
	import {
		isInlineControlId,
		type RichTextControl,
		type RichTextControlGroup,
		type RichTextDropdown,
		type RichTextEditorConfig,
	} from './config';
	import { defaultIconFor } from './components/icons';
	import { tick, type Component } from 'svelte';

	interface Props {
		editor: Editor;
		groups: RichTextControlGroup[];
		variant?: 'toolbar' | 'bubble';
		labels?: Record<string, string>;
		icons?: RichTextEditorConfig['icons'];
		class?: string;
	}

	const {
		editor,
		groups,
		variant = 'toolbar',
		labels = undefined,
		icons = undefined,
		class: className = undefined,
	}: Props = $props();

	type ResolvedIcon =
		| { kind: 'svg'; svg: string }
		| { kind: 'component'; component: Component }
		| null;

	function decorateSvg(svg: string): string {
		return svg.replace(/<svg\b([^>]*)>/i, (_match, attrs: string) => {
			let next = attrs;
			if (!/aria-hidden=/.test(next)) next += ' aria-hidden="true"';
			if (!/focusable=/.test(next)) next += ' focusable="false"';
			return `<svg${next}>`;
		});
	}

	function resolveIcon(id: string, inline?: string): ResolvedIcon {
		if (inline) return { kind: 'svg', svg: decorateSvg(inline) };
		const override = icons?.[id];
		if (typeof override === 'string' && override.trim() !== '') {
			return { kind: 'svg', svg: decorateSvg(override) };
		}
		const component = defaultIconFor(id) as Component | undefined;
		if (component) return { kind: 'component', component };
		return null;
	}

	interface UiItem {
		kind: 'button';
		key: string;
		id: string;
		label: string;
		icon: ResolvedIcon;
		iconId: string;
		active: boolean;
		exists: boolean;
		available: boolean;
		command: string;
		options?: Record<string, unknown>;
		isLink: boolean;
	}

	interface UiSeparator {
		kind: 'separator';
		key: string;
	}

	interface UiDropdown {
		kind: 'dropdown';
		key: string;
		id: string;
		label: string;
		icon: ResolvedIcon;
		active: boolean;
		items: UiItem[];
	}

	interface UiPair {
		kind: 'pair';
		key: string;
		items: UiItem[];
	}

	type UiControl = UiItem | UiSeparator | UiDropdown | UiPair;

	let revision = $state(0);
	let openDropdown = $state<string | null>(null);
	let linkOpen = $state(false);
	let linkHref = $state('');
	let linkInput: HTMLInputElement | undefined = $state();
	let rootElement: HTMLElement | undefined = $state();

	$effect(() => {
		const onTransaction = () => {
			revision += 1;
		};
		editor.on('transaction', onTransaction);
		return () => editor.off('transaction', onTransaction);
	});

	function closePopoversOnOutside(event: PointerEvent) {
		if (!rootElement) return;
		const target = event.target;
		if (target instanceof Node && rootElement.contains(target)) return;
		openDropdown = null;
		linkOpen = false;
	}

	$effect(() => {
		if (!openDropdown && !linkOpen) return;
		document.addEventListener('pointerdown', closePopoversOnOutside, true);
		return () => document.removeEventListener('pointerdown', closePopoversOnOutside, true);
	});

	function itemFromDefinition(id: string, definition: BuiltinControl): UiItem {
		const link = id === 'link';
		const label = labels?.[id] ?? definition.label;
		return {
			kind: 'button',
			key: id,
			id,
			label,
			icon: resolveIcon(id, definition.icon),
			iconId: id,
			active: link ? editor.isActive('link') : definition.isActive ? definition.isActive(editor) : editor.isActive(id),
			exists: link ? Boolean(editor.schema.marks.link) : hasCommand(editor, definition.command),
			available: link
				? Boolean(editor.schema.marks.link)
				: definition.isAvailable
					? definition.isAvailable(editor)
					: true,
			command: definition.command,
			options: definition.options,
			isLink: link,
		};
	}

	function itemFromToolbarItem(item: ToolbarItem): UiItem {
		const link = item.id === 'link';
		const active = link ? editor.isActive('link') : item.isActive ? item.isActive(editor) : editor.isActive(item.id);
		return {
			kind: 'button',
			key: item.id,
			id: item.id,
			label: item.label || labels?.[item.id] || item.id,
			icon: resolveIcon(item.id, item.icon),
			iconId: item.id,
			active,
			exists: link ? Boolean(editor.schema.marks.link) : hasCommand(editor, item.command),
			available: link ? Boolean(editor.schema.marks.link) : item.isAvailable ? item.isAvailable(editor) : true,
			command: item.command,
			options: item.options,
			isLink: link,
		};
	}

	function itemFromString(id: string, inDropdown: boolean): UiItem | null {
		if (isSelectorId(id)) return null;
		if (inDropdown && id === 'link') {
			const def = BUILTIN_CONTROLS.link;
			return itemFromDefinition(id, def);
		}
		const def = getControlDefinition(id);
		if (!def) return null;
		return itemFromDefinition(id, def);
	}

	/** Items de un selector `headings`/`lists` filtrados por schema. */
	function selectorItems(id: 'headings' | 'lists'): UiItem[] {
		const candidates =
			id === 'headings'
				? (['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const)
				: (['bulletList', 'orderedList'] as const);
		return candidates
			.map((candidate) => itemFromDefinition(candidate, BUILTIN_CONTROLS[candidate]))
			.filter((item) => item.exists);
	}

	function buildDropdownItems(items: Array<string | ToolbarItem>, inlineOnly: boolean): UiItem[] {
		const out: UiItem[] = [];
		for (const item of items) {
			let ui: UiItem | null;
			if (typeof item === 'string') {
				ui = itemFromString(item, true);
			} else {
				ui = itemFromToolbarItem(item);
			}
			if (!ui) continue;
			if (!ui.exists) continue;
			if (inlineOnly && !isInlineControlId(ui.id)) continue;
			out.push(ui);
		}
		return out;
	}

	function buildDropdown(control: RichTextDropdown, index: number, inlineOnly: boolean): UiDropdown | null {
		const items = buildDropdownItems(control.items, inlineOnly);
		if (items.length === 0) return null;
		const activeItem = items.find((item) => item.active);
		const ownIcon = resolveIcon(control.id, control.icon);
		const label = control.label ?? labels?.[control.id] ?? control.id;
		return {
			kind: 'dropdown',
			key: `${control.id}-${index}`,
			id: control.id,
			label,
			// Trigger: icono del item activo si hay alguno; si no, el icono propio.
			icon: activeItem ? activeItem.icon : ownIcon,
			active: Boolean(activeItem),
			items,
		};
	}

	function buildSelectorControl(control: 'headings' | 'lists', index: number): UiDropdown | null {
		const items = selectorItems(control);
		if (items.length === 0) return null;
		const activeItem = items.find((item) => item.active);
		const definition = SELECTOR_CONTROLS[control];
		return {
			kind: 'dropdown',
			key: `${control}-${index}`,
			id: control,
			label: labels?.[control] ?? definition.label,
			icon: activeItem ? activeItem.icon : resolveIcon(control),
			active: Boolean(activeItem),
			items,
		};
	}

	function buildControl(control: RichTextControl, index: number, inlineOnly: boolean): UiControl | null {
		if (typeof control === 'string') {
			if (inlineOnly && !isInlineControlId(control)) return null;
			if (isSelectorId(control)) {
				if (inlineOnly) return null;
				return buildSelectorControl(control, index);
			}
			const item = itemFromString(control, false);
			if (!item || !item.exists) return null;
			return item;
		}
		if ('type' in control && control.type === 'dropdown') {
			return buildDropdown(control, index, inlineOnly);
		}
		const candidate = control as ToolbarItem;
		// Un control ya expandido por resolveControlGroups que es la definici?n
		// built-in conserva su label i18n y, si es selector, su lista din?mica.
		if (isSelectorId(candidate.id) && SELECTOR_CONTROLS[candidate.id] === candidate) {
			if (inlineOnly) return null;
			return buildSelectorControl(candidate.id, index);
		}
		if (BUILTIN_CONTROLS[candidate.id] === candidate) {
			if (inlineOnly && !isInlineControlId(candidate.id)) return null;
			const builtinItem = itemFromString(candidate.id, false);
			if (!builtinItem || !builtinItem.exists) return null;
			return builtinItem;
		}
		const item = itemFromToolbarItem(candidate);
		if (inlineOnly && !isInlineControlId(item.id)) return null;
		if (item.exists) return item;
		return null;
	}

	const uiGroups = $derived.by<UiControl[][]>(() => {
		void revision;
		const inlineOnly = variant === 'bubble';
		const result: UiControl[][] = [];
		for (const group of groups) {
			const controls: UiControl[] = [];
			for (let i = 0; i < group.length; i += 1) {
				const control = group[i] as RichTextControl | ToolbarItem;
				if (typeof control === 'object' && control !== null && 'kind' in control && control.kind === 'separator') {
					controls.push({ kind: 'separator', key: `sep-${i}` });
					continue;
				}
				const ui = buildControl(control as RichTextControl, i, inlineOnly);
				if (ui) controls.push(ui);
			}
			const paired: UiControl[] = [];
			for (let j = 0; j < controls.length; j += 1) {
				const current = controls[j];
				const next = controls[j + 1];
				if (
					current?.kind === 'button' &&
					current.id === 'undo' &&
					next?.kind === 'button' &&
					next.id === 'redo'
				) {
					paired.push({
						kind: 'pair',
						key: `${current.key}-${next.key}`,
						items: [current, next],
					});
					j += 1;
					continue;
				}
				if (current) paired.push(current);
			}
			if (paired.length > 0) result.push(paired);
		}
		return result;
	});

	async function openLinkEditor() {
		const attrs = editor.getAttributes('link');
		linkHref = typeof attrs.href === 'string' ? attrs.href : '';
		openDropdown = null;
		linkOpen = !linkOpen;
		if (linkOpen) {
			await tick();
			linkInput?.focus();
			linkInput?.select();
		}
	}

	function applyLink() {
		const href = linkHref.trim();
		if (href === '') {
			editor.chain().focus().extendMarkRange('link').unsetLink().run();
		} else {
			editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
		}
		linkOpen = false;
	}

	function removeLink() {
		editor.chain().focus().extendMarkRange('link').unsetLink().run();
		linkOpen = false;
	}

	function triggerItem(item: UiItem) {
		if (item.isLink) {
			openLinkEditor();
			return;
		}
		runCommand(editor, item.command, item.options);
	}

	function onButtonClick(item: UiItem) {
		if (variant === 'toolbar' && item.isLink) {
			openLinkEditor();
			return;
		}
		triggerItem(item);
	}

	function toggleDropdown(id: string) {
		openDropdown = openDropdown === id ? null : id;
		linkOpen = false;
	}

	function pickDropdownItem(item: UiItem) {
		openDropdown = null;
		triggerItem(item);
	}

	function preventMouseDown(event: MouseEvent) {
		event.preventDefault();
	}

	function handleControlKeydown(event: KeyboardEvent, item: UiItem) {
		if (event.key === 'Enter' || event.key === ' ') {
			event.preventDefault();
			onButtonClick(item);
		}
	}
</script>

{#snippet iconMarkup(icon: ResolvedIcon)}
	{#if icon?.kind === 'svg'}
		<span class="rte-icon" aria-hidden="true">{@html icon.svg}</span>
	{:else if icon?.kind === 'component'}
		{@const IconComponent = icon.component}
		<span class="rte-icon" aria-hidden="true"><IconComponent class="rte-icon-svg" /></span>
	{/if}
{/snippet}

{#snippet controlButton(control: UiItem)}
	<button
		type="button"
		class="rte-control-button"
		class:active={control.active}
		aria-pressed={control.active}
		disabled={!control.available}
		aria-label={control.label}
		title={control.label}
		onmousedown={preventMouseDown}
		onclick={() => onButtonClick(control)}
		onkeydown={(event) => handleControlKeydown(event, control)}
	>
		{#if control.icon}
			{@render iconMarkup(control.icon)}
		{:else}
			<span class="rte-control-text">{control.label}</span>
		{/if}
	</button>
{/snippet}

<div
	bind:this={rootElement}
	class={[variant === 'bubble' ? 'rte-bubble-controls' : 'rte-toolbar-controls', className]}
	role={variant === 'toolbar' ? 'toolbar' : 'group'}
	aria-label="Formato"
>
	{#each uiGroups as group, groupIndex (groupIndex)}
		{#if groupIndex > 0}
			<span class="rte-control-separator" role="separator" aria-orientation="vertical"></span>
		{/if}
		<div class="rte-control-group">
			{#each group as control (control.key)}
				{#if control.kind === 'separator'}
					<span class="rte-control-separator" role="separator" aria-orientation="vertical"></span>
				{:else if control.kind === 'pair'}
					<div class="rte-control-pair">
						{#each control.items as item (item.key)}
							{@render controlButton(item)}
						{/each}
					</div>
				{:else if control.kind === 'dropdown'}
					<div class="rte-dropdown" data-rte-dropdown>
						<button
							type="button"
							class="rte-control-button rte-dropdown-trigger"
							class:active={control.active}
							aria-haspopup="menu"
							aria-expanded={openDropdown === control.id}
							aria-label={control.label}
							title={control.label}
							onmousedown={preventMouseDown}
							onclick={() => toggleDropdown(control.id)}
						>
							{#if control.icon}
								{@render iconMarkup(control.icon)}
							{:else}
								<span class="rte-control-text">{control.label}</span>
							{/if}
							<span class="rte-dropdown-caret" aria-hidden="true">▾</span>
						</button>
						{#if openDropdown === control.id}
							<div class="rte-dropdown-menu" role="menu">
								{#each control.items as item (item.key)}
									<button
										type="button"
										role="menuitemradio"
										aria-checked={item.active}
										class="rte-control-button rte-dropdown-item"
										class:active={item.active}
										disabled={!item.available}
										aria-label={item.label}
										title={item.label}
										onmousedown={preventMouseDown}
										onclick={() => pickDropdownItem(item)}
									>
										{#if item.icon}
											{@render iconMarkup(item.icon)}
										{:else}
											<span class="rte-control-text">{item.label}</span>
										{/if}
									</button>
								{/each}
							</div>
						{/if}
					</div>
				{:else}
					{@render controlButton(control)}
				{/if}
			{/each}
		</div>
	{/each}

	{#if linkOpen}
		<div class="rte-link-editor" role="group">
			<input
				bind:this={linkInput}
				class="rte-link-input"
				type="url"
				placeholder={labels?.['fields.linkHref'] ?? 'https://…'}
				aria-label={labels?.['fields.linkHref'] ?? 'URL'}
				bind:value={linkHref}
				onkeydown={(event) => {
					if (event.key === 'Enter') {
						event.preventDefault();
						applyLink();
					} else if (event.key === 'Escape') {
						event.preventDefault();
						linkOpen = false;
					}
				}}
			/>
			<button type="button" class="rte-link-action" title={labels?.['fields.applyLink'] ?? 'Aplicar'} onclick={applyLink}>
				{labels?.['fields.applyLink'] ?? 'Aplicar'}
			</button>
			<button
				type="button"
				class="rte-link-action"
				title={labels?.['fields.removeLink'] ?? 'Quitar'}
				onclick={removeLink}
			>
				{labels?.['fields.removeLink'] ?? 'Quitar'}
			</button>
		</div>
	{/if}
</div>

<style>
	.rte-toolbar-controls,
	.rte-bubble-controls {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--admin-space-1, 0.25rem);
		position: relative;
	}

	.rte-control-group {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 2px;
		min-width: 0;
	}

	.rte-control-pair {
		display: inline-flex;
		flex-wrap: nowrap;
		align-items: center;
		gap: 2px;
	}

	.rte-control-separator {
		width: 1px;
		align-self: stretch;
		margin-inline: var(--admin-space-1, 0.25rem);
		background: var(--admin-border, #ebebeb);
	}

	.rte-control-button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 26px;
		height: 26px;
		min-width: 26px;
		padding: 0;
		box-sizing: border-box;
		border: 1px solid transparent;
		border-radius: var(--admin-radius-sm, 4px);
		background: transparent;
		color: var(--admin-fg, #1f2328);
		font-family: inherit;
		font-size: 0.85rem;
		line-height: 1.4;
		cursor: pointer;
	}

	.rte-control-button:hover:not(:disabled) {
		border-color: var(--admin-border, #ebebeb);
		background: var(--admin-bg-muted, rgb(0 0 0 / 0.06));
	}

	.rte-control-button.active {
		border-color: var(--admin-accent, #0969da);
		background: var(--admin-accent-subtle, #ddf4ff);
		color: var(--admin-accent, #0969da);
	}

	.rte-control-button:disabled {
		cursor: default;
		opacity: 0.4;
	}

	.rte-icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
	}

	.rte-icon :global(.rte-icon-svg) {
		width: 16px;
		height: 16px;
	}

	.rte-icon :global(svg) {
		width: 16px;
		height: 16px;
	}

	.rte-dropdown {
		position: relative;
		display: inline-flex;
	}

	.rte-dropdown-caret {
		font-size: 0.6rem;
		margin-inline-start: 1px;
		opacity: 0.7;
	}

	.rte-dropdown-menu {
		position: absolute;
		top: calc(100% + 2px);
		inset-inline-start: 0;
		z-index: 30;
		display: grid;
		gap: 2px;
		min-width: 7rem;
		padding: 4px;
		border: 1px solid var(--admin-border, #ebebeb);
		border-radius: var(--admin-radius-sm, 4px);
		background: var(--admin-bg, #fff);
		box-shadow: 0 4px 12px rgb(0 0 0 / 0.15);
	}

	.rte-dropdown-item {
		justify-content: flex-start;
	}

	.rte-link-editor {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		margin-inline-start: 4px;
	}

	.rte-link-input {
		min-width: 11rem;
		padding: 2px 6px;
		border: 1px solid var(--admin-border, #ebebeb);
		border-radius: var(--admin-radius-sm, 4px);
		background: var(--admin-bg, #fff);
		color: var(--admin-fg, #1f2328);
		font: inherit;
	}

	.rte-link-action {
		padding: 2px 6px;
		border: 1px solid var(--admin-border, #ebebeb);
		border-radius: var(--admin-radius-sm, 4px);
		background: var(--admin-bg, #fff);
		color: var(--admin-fg, #1f2328);
		font: inherit;
		cursor: pointer;
	}
</style>
