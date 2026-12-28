<script lang="ts">
	interface Option {
		label: string;
		value: string;
		description?: string;
		action?: boolean;
	}

	interface Props {
		options: Option[];
		value?: string | string[];
		multiple?: boolean;
		placeholder?: string;
		isClearable?: boolean;
		searchable?: boolean;
		disabled?: boolean;
		required?: boolean;
		id?: string;
		ariaLabel?: string;
		oninput?: (value: string | string[] | null) => void;
		/** Acción auxiliar del menú (p. ej. "More versions") sin cerrar el desplegable. */
		onaction?: (value: string) => void;
	}

	let {
		options,
		value = $bindable(''),
		multiple = false,
		placeholder = undefined,
		isClearable = true,
		searchable = true,
		disabled = false,
		required = false,
		id = undefined,
		ariaLabel = undefined,
		oninput = undefined,
		onaction = undefined,
	}: Props = $props();

	let open = $state(false);
	let query = $state('');
	let activeIndex = $state(-1);
	let rootEl = $state<HTMLDivElement | null>(null);
	let inputEl = $state<HTMLInputElement | null>(null);

	const selectedValues = $derived.by<string[]>(() => {
		const current = value;
		if (multiple) {
			if (Array.isArray(current)) return current.filter((v) => v !== '').map(String);
			if (current === null || current === undefined || current === '') return [];
			return [String(current)];
		}
		if (Array.isArray(current)) return current.length > 0 && current[0] !== '' ? [String(current[0])] : [];
		return current === null || current === undefined || current === '' ? [] : [String(current)];
	});

	const selectedOptions = $derived(
		selectedValues
			.map((selected) => options.find((option) => option.value === selected))
			.filter((option): option is Option => Boolean(option)),
	);

	const singleOption = $derived(multiple ? undefined : selectedOptions[0]);

	const visibleOptions = $derived.by<Option[]>(() => {
		let list = options;
		if (multiple) {
			list = list.filter((option) => !selectedValues.includes(option.value));
		}
		const search = query.trim().toLowerCase();
		if (search === '') return list;
		return list.filter(
			(option) =>
				option.label.toLowerCase().includes(search) || option.value.toLowerCase().includes(search),
		);
	});

	const showClear = $derived(isClearable && selectedValues.length > 0 && !disabled);
	const listId = $derived(id ? `${id}-listbox` : undefined);

	function commit(next: string | string[] | null) {
		value = (next ?? '') as string | string[];
		oninput?.(next);
	}

	function openMenu() {
		if (disabled) return;
		open = true;
		query = '';
		const list = visibleOptions;
		const selectedIndex = list.findIndex((option) => selectedValues.includes(option.value));
		activeIndex = selectedIndex >= 0 ? selectedIndex : list.length > 0 ? 0 : -1;
	}

	function closeMenu() {
		open = false;
		query = '';
		activeIndex = -1;
	}

	function toggleMenu() {
		if (disabled) return;
		if (open) closeMenu();
		else openMenu();
		inputEl?.focus();
	}

	function selectOption(option: Option) {
		if (disabled) return;
		if (option.action) {
			onaction?.(option.value);
			query = '';
			open = true;
			activeIndex = 0;
			return;
		}
		if (multiple) {
			const next = selectedValues.includes(option.value)
				? selectedValues.filter((v) => v !== option.value)
				: [...selectedValues, option.value];
			commit(next);
			query = '';
			open = true;
			const nextList = options.filter((candidate) => !next.includes(candidate.value));
			activeIndex = nextList.length > 0 ? 0 : -1;
			return;
		}
		commit(option.value);
		closeMenu();
	}

	function clearValue() {
		if (disabled || !isClearable) return;
		commit(multiple ? [] : null);
		closeMenu();
		inputEl?.focus();
	}

	function removeTag(optionValue: string) {
		if (disabled) return;
		commit(selectedValues.filter((v) => v !== optionValue));
	}

	function handleControlClick(e: MouseEvent) {
		if (disabled) return;
		if ((e.target as HTMLElement | null)?.closest('button')) return;
		if (!searchable) {
			if (open) closeMenu();
			else openMenu();
			inputEl?.focus();
			return;
		}
		if (!open) openMenu();
		inputEl?.focus();
	}

	function handleInput(e: Event) {
		if (disabled || !searchable) return;
		query = (e.currentTarget as HTMLInputElement).value;
		if (!open) open = true;
		activeIndex = visibleOptions.length > 0 ? 0 : -1;
	}

	function handleKeyDown(e: KeyboardEvent) {
		if (disabled) return;
		switch (e.key) {
			case 'ArrowDown':
				e.preventDefault();
				if (!open) openMenu();
				else if (visibleOptions.length > 0) {
					activeIndex = Math.min(visibleOptions.length - 1, activeIndex + 1);
				}
				break;
			case 'ArrowUp':
				e.preventDefault();
				if (!open) openMenu();
				else if (visibleOptions.length > 0) {
					activeIndex = Math.max(0, activeIndex <= 0 ? 0 : activeIndex - 1);
				}
				break;
			case 'Enter': {
				e.preventDefault();
				if (!open) {
					openMenu();
				} else if (activeIndex >= 0 && visibleOptions[activeIndex]) {
					selectOption(visibleOptions[activeIndex]);
				}
				break;
			}
			case 'Escape':
				if (open) {
					e.preventDefault();
					closeMenu();
				}
				break;
			case 'Tab':
				closeMenu();
				break;
			case 'Backspace':
				if (query === '' && multiple && selectedValues.length > 0) {
					removeTag(selectedValues[selectedValues.length - 1]);
				}
				break;
		}
	}

	function handleFocusOut(e: FocusEvent) {
		const next = e.relatedTarget as Node | null;
		if (open && next && rootEl && !rootEl.contains(next)) closeMenu();
	}

	function handleWindowClick(e: MouseEvent) {
		if (!open) return;
		const target = e.target as Node | null;
		if (target && rootEl && !rootEl.contains(target)) closeMenu();
	}
</script>

<svelte:window onclick={handleWindowClick} />

<div class="sf" bind:this={rootEl} onfocusout={handleFocusOut}>
	<div
		class="sf-control"
		role="presentation"
		class:sf-open={open}
		class:sf-multi={multiple}
		class:sf-disabled={disabled}
		class:sf-non-searchable={!searchable}
		onclick={handleControlClick}
		onkeydown={(e) => {
			if (e.target === e.currentTarget) handleKeyDown(e);
		}}
	>
		<div class="sf-values" class:sf-values-single={!multiple}>
			{#if multiple}
				{#each selectedOptions as option (option.value)}
					<span class="sf-tag">
						<span class="sf-tag-label" title={option.label}>{option.label}</span>
						<button
							type="button"
							class="sf-tag-remove"
							aria-label="Remove"
							title="Remove"
							disabled={disabled}
							onclick={(e) => {
								e.stopPropagation();
								removeTag(option.value);
							}}
						>
							<svg viewBox="0 0 20 20" aria-hidden="true">
								<path
									d="M14 6L6 14M6 6L14 14"
									fill="none"
									stroke="currentColor"
									stroke-width="1"
									stroke-linecap="square"
								></path>
							</svg>
						</button>
					</span>
				{/each}
			{:else if singleOption && query === ''}
				<span class="sf-single" title={singleOption.label}>{singleOption.label}</span>
			{:else if !singleOption && placeholder && query === ''}
				<span class="sf-placeholder">{placeholder}</span>
			{/if}

			<input
				bind:this={inputEl}
				{id}
				class="sf-input"
				type="text"
				role="combobox"
				aria-label={ariaLabel}
				autocomplete="off"
				autocapitalize="none"
				autocorrect="off"
				spellcheck="false"
				aria-autocomplete={searchable ? 'list' : 'none'}
				aria-expanded={open}
				aria-haspopup="listbox"
				aria-controls={open ? listId : undefined}
				aria-activedescendant={open && activeIndex >= 0 && listId ? `${listId}-option-${activeIndex}` : undefined}
				aria-required={required || undefined}
				aria-disabled={disabled || undefined}
				aria-readonly={!searchable || undefined}
				readonly={!searchable}
				inputmode={searchable ? undefined : 'none'}
				disabled={disabled}
				value={query}
				oninput={handleInput}
				onkeydown={handleKeyDown}
			/>
			{#if !multiple && query === '' && singleOption?.description}
				<span class="sf-single-description">{singleOption.description}</span>
			{/if}
		</div>

		<div class="sf-indicators">
			{#if showClear}
				<button
					type="button"
					class="sf-icon-button sf-clear"
					aria-label="Clear selection"
					title="Clear"
					onclick={(e) => {
						e.stopPropagation();
						clearValue();
					}}
				>
					<svg viewBox="0 0 20 20" aria-hidden="true">
						<path
							d="M14 6L6 14M6 6L14 14"
							fill="none"
							stroke="currentColor"
							stroke-width="1"
							stroke-linecap="square"
						></path>
					</svg>
				</button>
			{/if}
			<button
				type="button"
				class="sf-icon-button sf-chevron"
				tabindex="-1"
				aria-hidden="true"
				onclick={(e) => {
					e.stopPropagation();
					toggleMenu();
				}}
			>
				<svg viewBox="0 0 20 20">
					<path
						d="M14 8L10 12L6 8"
						fill="none"
						stroke="currentColor"
						stroke-width="1"
						stroke-linecap="square"
					></path>
				</svg>
			</button>
		</div>
	</div>

	{#if open && visibleOptions.length > 0}
		<div class="sf-menu" role="listbox" id={listId} aria-multiselectable={multiple || undefined}>
			{#each visibleOptions as option, index (option.value)}
				<div
					id={listId ? `${listId}-option-${index}` : undefined}
					class="sf-option"
					class:sf-option-active={index === activeIndex}
					class:sf-option-selected={selectedValues.includes(option.value)}
					class:sf-option-action={option.action}
					role="option"
					tabindex="-1"
					aria-selected={selectedValues.includes(option.value)}
					onmousedown={(e) => e.preventDefault()}
					onclick={(e) => {
						e.stopPropagation();
						selectOption(option);
					}}
					onkeydown={(e) => {
						if (e.key === 'Enter' || e.key === ' ') {
							e.preventDefault();
							selectOption(option);
						}
					}}
					onmousemove={() => (activeIndex = index)}
				>
					<span class="sf-option-label">{option.label}</span>
					{#if option.description}
						<span class="sf-option-description">{option.description}</span>
					{/if}
				</div>
			{/each}
		</div>
	{/if}
</div>

<style>
	.sf {
		position: relative;
		width: 100%;
	}

	.sf-control {
		display: flex;
		align-items: center;
		width: 100%;
		min-height: 38px;
		padding: 7px 12px;
		border: 1px solid var(--theme-elevation-150);
		border-radius: 3px;
		background: var(--theme-input-bg);
		color: var(--theme-elevation-800);
		font-size: 13px;
		line-height: 20px;
		box-shadow: 0 2px 2px -1px rgba(0, 0, 0, 0.1);
		cursor: text;
		transition-property: border, box-shadow, background-color;
		transition-duration: 0.1s, 0.1s, 0.5s;
		transition-timing-function: cubic-bezier(0, 0.2, 0.2, 1);
	}

	.sf-control.sf-non-searchable,
	.sf-control.sf-non-searchable .sf-input {
		cursor: pointer;
	}

	.sf-control.sf-non-searchable .sf-input {
		caret-color: transparent;
	}

	.sf-control:hover:not(.sf-disabled) {
		border-color: var(--theme-elevation-250);
		box-shadow: 0 2px 2px -1px #0003;
	}

	.sf-control.sf-open,
	.sf-control:focus-within {
		border-color: var(--theme-elevation-400);
		outline: none;
	}

	.sf-disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}

	.sf-values {
		display: flex;
		flex: 1;
		flex-wrap: wrap;
		align-items: center;
		gap: 2px;
		min-width: 0;
	}

	.sf-values-single {
		flex-wrap: nowrap;
		padding: 2px;
	}

	.sf-single,
	.sf-placeholder {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.sf-single-description {
		flex: 0 0 auto;
		padding-left: 12px;
		color: var(--theme-elevation-500);
		font-size: 13px;
		line-height: 20px;
		white-space: nowrap;
	}

	.sf-placeholder {
		color: var(--theme-elevation-400);
	}

	.sf-input {
		flex: 1 1 0;
		width: 100%;
		min-width: 2px;
		height: 20px;
		margin: 0;
		padding: 0;
		border: 0;
		outline: 0;
		background: transparent;
		color: inherit;
		font: inherit;
		line-height: 20px;
	}

	.sf-input:disabled {
		cursor: not-allowed;
	}

	.sf-indicators {
		display: flex;
		flex-shrink: 0;
		align-items: center;
	}

	.sf-icon-button {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 20px;
		height: 20px;
		margin: 0;
		padding: 0;
		border: 0;
		background: transparent;
		color: var(--theme-elevation-800);
		cursor: pointer;
	}

	.sf-icon-button:disabled {
		cursor: not-allowed;
	}

	.sf-icon-button:hover:not(:disabled) {
		color: var(--theme-elevation-1000);
	}

	.sf-icon-button svg {
		width: 20px;
		height: 20px;
	}

	.sf-tag {
		display: inline-flex;
		align-items: center;
		height: 22px;
		border: 1px solid var(--theme-elevation-150);
		border-radius: 3px;
		background: var(--theme-input-bg);
		color: var(--theme-elevation-800);
		font-size: 12px;
		line-height: 20px;
	}

	.sf-tag-label {
		padding: 0 8px;
		white-space: nowrap;
	}

	.sf-tag-remove {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 20px;
		height: 20px;
		margin: 0;
		padding: 0;
		border: 0;
		background: transparent;
		color: inherit;
		cursor: pointer;
	}

	.sf-tag-remove:disabled {
		cursor: not-allowed;
	}

	.sf-tag-remove svg {
		width: 20px;
		height: 20px;
	}

	.sf-menu {
		position: absolute;
		top: 100%;
		right: 0;
		left: 0;
		z-index: 60;
		max-height: 300px;
		overflow: auto;
		margin: 0;
		padding: 0;
		border-radius: 0;
		background: var(--theme-input-bg);
		box-shadow: 0 -2px 16px -2px rgba(0, 0, 0, 0.2);
	}

	.sf-option {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 7.5px 15px;
		color: var(--theme-elevation-800);
		font-size: 13px;
		line-height: 20px;
		cursor: default;
	}

	.sf-option-label {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.sf-option-description {
		flex: 0 0 auto;
		color: var(--theme-elevation-500);
		white-space: nowrap;
	}

	.sf-option-action .sf-option-label {
		color: var(--theme-elevation-500);
	}

	.sf-option:hover,
	.sf-option-active {
		background: var(--theme-elevation-100);
	}

	.sf-option-selected {
		background: var(--theme-elevation-300);
	}
</style>
