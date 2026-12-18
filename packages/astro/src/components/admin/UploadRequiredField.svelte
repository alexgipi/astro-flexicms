<script lang="ts">
	import type { FormFieldMeta } from '@flexicms/core/admin/form-meta';
	import PointField from './PointField.svelte';
	import { requiredFieldBlockReason, requiredFieldJsonHint, usesJsonRequiredFieldEditor } from '@flexicms/core/admin/upload-required-fields';
	import { formatFieldLabel, resolveConfiguredLabel } from '@flexicms/core/flexi/labels';
	const translation = getTranslation();
	const { t } = translation;

	interface Props {
		field: FormFieldMeta;
		value: unknown;
		disabled: boolean;
		oninput: (value: unknown) => void;
	}

	let { field, value, disabled, oninput }: Props = $props();
	let jsonDraft = $state('');
	let jsonError = $state('');

	const controlId = $derived(`upload-required-${field.name.replace(/[^a-zA-Z0-9_-]/g, '-')}`);
	const blockReason = $derived(requiredFieldBlockReason(field));
	const useJsonEditor = $derived(!blockReason && usesJsonRequiredFieldEditor(field));

	$effect(() => {
		if (!useJsonEditor) return;
		jsonDraft = typeof value === 'string' ? value : JSON.stringify(value ?? {}, null, 2);
	});

	function updateJsonDraft(event: Event) {
		jsonDraft = (event.currentTarget as HTMLTextAreaElement).value;
		jsonError = '';
		oninput(jsonDraft);
	}

	function commitJson() {
		try {
			JSON.parse(jsonDraft);
			jsonError = '';
		} catch {
			jsonError = 'Introduce un JSON válido.';
		}
	}

	function updateNumber(event: Event) {
		const raw = (event.currentTarget as HTMLInputElement).value;
		oninput(raw === '' ? null : Number(raw));
	}
</script>

<div class="urf-required-field">
		<label for={controlId}>{resolveConfiguredLabel(field.label, translation.i18n.language, translation.i18n.fallbackLanguage, formatFieldLabel(field.name))}<span aria-hidden="true"> *</span></label>
		{#if field.type === 'checkbox'}
			<input
				id={controlId}
				class="urf-checkbox"
				type="checkbox"
				checked={Boolean(value)}
				disabled={disabled}
				onchange={(event) => oninput((event.currentTarget as HTMLInputElement).checked)}
			/>
		{:else if field.type === 'select' && field.options?.length}
			<select
				id={controlId}
				class="urf-control"
				multiple={field.hasMany === true}
				disabled={disabled}
				onchange={(event) => {
					const select = event.currentTarget;
					const selected = field.hasMany
						? Array.from(select.selectedOptions).map((option) => option.value)
						: select.value || null;
					oninput(selected);
				}}
			>
				{#if !field.hasMany}
					<option value="">{t('general.select')}…</option>
				{/if}
				{#each field.options as option (option.value)}
					<option value={option.value} selected={Array.isArray(value) ? value.includes(option.value) : value === option.value}>{option.label}</option>
				{/each}
			</select>
		{:else if field.type === 'radio' && field.options?.length}
			<div class="urf-radio-options">
				{#each field.options as option (option.value)}
					<label>
						<input
							type="radio"
							name={controlId}
							value={option.value}
							checked={value === option.value}
							disabled={disabled}
							onchange={() => oninput(option.value)}
						/>
						{option.label}
					</label>
				{/each}
			</div>
		{:else if field.type === 'point'}
			<PointField
				id={controlId}
				value={(Array.isArray(value) && value.length === 2 ? [Number(value[0]), Number(value[1])] : null) as [number, number] | null}
				{disabled}
				oninput={(next) => oninput(next)}
			/>
		{:else if blockReason}
			<p class="urf-blocked" role="alert">{blockReason}</p>
		{:else if useJsonEditor}
			<textarea id={controlId} class="urf-control urf-json" value={jsonDraft} disabled={disabled} oninput={updateJsonDraft} onblur={commitJson}></textarea>
			<small class="urf-field-description">{requiredFieldJsonHint(field)}</small>
			{#if jsonError}<small class="urf-error">{jsonError}</small>{/if}
		{:else if field.type === 'textarea' || field.type === 'code'}
			<textarea
				id={controlId}
				class="urf-control"
				value={String(value ?? '')}
				rows={field.rows ?? (field.type === 'code' ? 4 : 2)}
				maxlength={field.maxLength}
				placeholder={field.placeholder}
				disabled={disabled}
				oninput={(event) => oninput((event.currentTarget as HTMLTextAreaElement).value)}
			></textarea>
		{:else}
			<input
				id={controlId}
				class="urf-control"
				type={field.type === 'number' ? 'number' : field.type === 'email' ? 'email' : field.type === 'date' ? 'datetime-local' : 'text'}
				value={String(value ?? '')}
				min={field.min}
				max={field.max}
				step={field.step ?? 'any'}
				maxlength={field.maxLength}
				placeholder={field.placeholder}
				disabled={disabled}
				oninput={field.type === 'number' ? updateNumber : (event) => oninput((event.currentTarget as HTMLInputElement).value)}
			/>
		{/if}
		{#if field.description}<small class="urf-field-description">{field.description}</small>{/if}
</div>

<style>
	.urf-required-field { display: grid; gap: var(--admin-space-1); }
	.urf-required-field > label { font-size: 0.9rem; font-weight: 600; }
	.urf-required-field > label span { color: var(--theme-error-500); }
	.urf-control { box-sizing: border-box; width: 100%; min-height: 2.5rem; padding: var(--admin-space-2); border: 1px solid var(--admin-border); border-radius: var(--admin-radius-sm); background: var(--admin-bg); color: var(--admin-fg); }
	.urf-control:focus { outline: 2px solid var(--admin-accent); outline-offset: 2px; }
	.urf-control:disabled, .urf-checkbox:disabled { opacity: 0.6; cursor: not-allowed; }
	.urf-checkbox { width: 1rem; height: 1rem; }
	.urf-radio-options { display: grid; gap: var(--admin-space-2); }
	.urf-radio-options label { display: flex; align-items: center; gap: var(--admin-space-2); }
	.urf-json { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
	.urf-blocked { margin: 0; padding: var(--admin-space-2); border: 1px solid var(--theme-error-600); border-radius: var(--admin-radius-sm); background: var(--theme-error-100); color: var(--theme-error-600); font-size: 0.875rem; }
	.urf-field-description { color: var(--admin-fg-muted); }
	.urf-error { color: var(--theme-error-600); font-size: 0.875rem; }
</style>
