<script lang="ts">
	import { computePosition, flip, offset, shift, type VirtualElement } from '@floating-ui/dom';
	import type { Component } from 'svelte';

	import type { InsertMenuGroup, InsertMenuItem } from './insert-menu';
	import { defaultIconFor } from './components/icons';

	interface Props {
		groups: InsertMenuGroup[];
		activeId: string | null;
		reference: () => Element | VirtualElement | null;
		labels?: Record<string, string>;
		icons?: Record<string, string>;
		onSelect: (item: InsertMenuItem) => void;
		onHover: (id: string) => void;
	}

	const {
		groups,
		activeId,
		reference,
		labels = undefined,
		icons = undefined,
		onSelect,
		onHover,
	}: Props = $props();

	let menuElement: HTMLElement | undefined = $state();
	let revision = $state(0);

	function optionId(id: string) {
		return `rte-insert-option-${id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
	}

	function decorateSvg(svg: string): string {
		return svg.replace(/<svg\b([^>]*)>/i, (_match, attrs: string) => {
			let next = attrs;
			if (!/aria-hidden=/.test(next)) next += ' aria-hidden="true"';
			if (!/focusable=/.test(next)) next += ' focusable="false"';
			return `<svg${next}>`;
		});
	}

	function resolveIcon(id: string) {
		const override = icons?.[id];
		if (typeof override === 'string' && override.trim() !== '') {
			return { kind: 'svg' as const, svg: decorateSvg(override) };
		}
		const component = defaultIconFor(id) as Component | undefined;
		if (component) return { kind: 'component' as const, component };
		return null;
	}

	async function updatePosition() {
		if (!menuElement) return;
		const ref = reference();
		if (!ref) {
			menuElement.style.visibility = 'hidden';
			return;
		}
		menuElement.style.position = 'absolute';
		const { x, y } = await computePosition(ref, menuElement, {
			placement: 'bottom-start',
			strategy: 'absolute',
			middleware: [offset(6), flip(), shift({ padding: 8 })],
		});
		if (!menuElement) return;
		menuElement.style.left = `${x}px`;
		menuElement.style.top = `${y}px`;
		menuElement.style.visibility = 'visible';
	}

	$effect(() => {
		// Reposiciona cuando cambia el filtro/activo o el DOM del editor.
		void groups;
		void activeId;
		void revision;
		updatePosition();
	});

	$effect(() => {
		if (!activeId || !menuElement) return;
		const active = menuElement.querySelector<HTMLElement>(`#${optionId(activeId)}`);
		if (active && typeof active.scrollIntoView === 'function') {
			active.scrollIntoView({ block: 'nearest' });
		}
	});

	$effect(() => {
		if (typeof window === 'undefined') return;
		const bump = () => {
			revision += 1;
		};
		window.addEventListener('resize', bump);
		window.addEventListener('scroll', bump, true);
		return () => {
			window.removeEventListener('resize', bump);
			window.removeEventListener('scroll', bump, true);
		};
	});

	function handleMouseDown(event: MouseEvent) {
		// El foco debe seguir en el editor: el menú no es un input.
		event.preventDefault();
	}
</script>

<div
	bind:this={menuElement}
	class="rte-insert-menu"
	role="presentation"
	style="visibility: hidden; position: absolute;"
	onmousedown={handleMouseDown}
>
	{#if groups.length === 0}
		<div class="rte-insert-empty" role="status">{labels?.['fields.noResults'] ?? 'Sin resultados'}</div>
	{:else}
		<ul
			class="rte-insert-list"
			role="listbox"
			tabindex="-1"
			aria-label={labels?.['fields.insertMenu'] ?? 'Insertar'}
			aria-activedescendant={activeId ? optionId(activeId) : undefined}
		>
			{#each groups as group (group.id)}
				<li class="rte-insert-group" role="presentation">
					<div class="rte-insert-group-label" role="presentation">{group.label}</div>
					<div role="group" aria-label={group.label}>
						{#each group.items as item (item.id)}
							{@const icon = resolveIcon(item.iconId)}
							<button
								type="button"
								id={optionId(item.id)}
								role="option"
								aria-selected={activeId === item.id}
								class="rte-insert-item"
								class:active={activeId === item.id}
								onmouseenter={() => onHover(item.id)}
								onclick={() => onSelect(item)}
							>
								<span class="rte-insert-item-icon" aria-hidden="true">
									{#if icon?.kind === 'svg'}
										{@html icon.svg}
									{:else if icon?.kind === 'component'}
										{@const IconComponent = icon.component}
										<IconComponent class="rte-insert-item-svg" />
									{/if}
								</span>
								<span class="rte-insert-item-label">{item.label}</span>
							</button>
						{/each}
					</div>
				</li>
			{/each}
		</ul>
	{/if}
</div>

<style>
	.rte-insert-menu {
		z-index: 50;
		min-width: 13rem;
		max-height: 20rem;
		overflow-y: auto;
		padding: 4px;
		border: 1px solid var(--admin-border, #ebebeb);
		border-radius: var(--admin-radius-sm, 4px);
		background: var(--admin-bg, #fff);
		color: var(--admin-fg, #1f2328);
		box-shadow: 0 4px 16px rgb(0 0 0 / 0.18);
	}

	.rte-insert-list {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	.rte-insert-group + .rte-insert-group {
		margin-top: 4px;
		padding-top: 4px;
		border-top: 1px solid var(--admin-border, #ebebeb);
	}

	.rte-insert-group-label {
		padding: 4px 8px;
		font-size: 0.7rem;
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--admin-fg-muted, #6e7781);
	}

	.rte-insert-item {
		display: flex;
		align-items: center;
		gap: 8px;
		width: 100%;
		padding: 6px 8px;
		border: 0;
		border-radius: var(--admin-radius-sm, 4px);
		background: transparent;
		color: inherit;
		font: inherit;
		text-align: start;
		cursor: pointer;
	}

	.rte-insert-item:hover,
	.rte-insert-item.active {
		background: var(--admin-accent-subtle, #ddf4ff);
		color: var(--admin-accent, #0969da);
	}

	.rte-insert-item-icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 1rem;
		height: 1rem;
		flex: none;
	}

	.rte-insert-item-icon :global(svg) {
		width: 1rem;
		height: 1rem;
	}

	.rte-insert-empty {
		padding: 10px 12px;
		color: var(--admin-fg-muted, #6e7781);
		font-size: 0.85rem;
	}
</style>
