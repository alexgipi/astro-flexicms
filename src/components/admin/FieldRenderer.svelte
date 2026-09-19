<script lang="ts">
	import { evalFieldCondition, validateFieldMeta, type CollectErrorsArgs } from '../../lib/admin/field-form';
	import type { FormFieldMeta } from '../../lib/admin/form-meta';
	import FieldWrapper from './FieldWrapper.svelte';
	import TextField from './TextField.svelte';
	import SelectField from './SelectField.svelte';
	import RadioField from './RadioField.svelte';
	import JsonField from './JsonField.svelte';
	import ArrayEditor from './ArrayEditor.svelte';
	import BlockEditor from './BlockEditor.svelte';
	import GroupEditor from './GroupEditor.svelte';

	interface Props {
		field: FormFieldMeta;
		/** Path del campo (`gallery` o `gallery.0.url`). */
		path: string;
		/** Valor draft en ese path. */
		value: unknown;
		/** Documento raíz completo (data de condition). */
		data: Record<string, unknown>;
		/** Objeto padre del campo (draft para top-level, fila para anidados). */
		sibling: Record<string, unknown>;
		/** Errores por path (`{ 'gallery': msg, 'gallery.0.url': msg }`). */
		errors: Record<string, string>;
		mode: 'create' | 'edit';
		id?: unknown;
		disabled: boolean;
		/** Actualiza el draft en `path`. */
		oninput: (path: string, value: unknown) => void;
		/** Extra (top-level): campo slug autogenerado, checkbox "Autogenerar". */
		autogenActive?: boolean;
		onAutogenToggle?: (checked: boolean) => void;
		/** Extra (top-level): regenerar slugs desde el campo fuente al teclear. */
		onSourceSlug?: () => void;
		/**
		 * Validación en vivo del campo (sobrescribe la default de tipo).
		 * DocForm la provee para respetar autogen; sin ella se usa
		 * `validateFieldMeta` igual que en el server.
		 */
		liveValidate?: (
			path: string,
			field: FormFieldMeta,
			newValue: unknown,
		) => string | undefined;
	}

	let {
		field,
		path,
		value,
		data,
		sibling,
		errors,
		mode,
		id = undefined,
		disabled,
		oninput,
		autogenActive = false,
		onAutogenToggle = undefined,
		onSourceSlug = undefined,
		liveValidate = undefined,
	}: Props = $props();

	const operation = $derived(mode === 'create' ? 'create' : 'update');

	const visible = $derived(evalFieldCondition(field, data, sibling, operation, path));

	const required = $derived(Boolean(field.required && !(field.autogenName && autogenActive)));

	const validationArgs = $derived<CollectErrorsArgs>({
		mode,
		id,
		root: data,
		event: 'onChange',
	});

	/** Id del control para el `<label for>` (los arrays no tienen control único). */
	const controlId = $derived('fld-' + path.replace(/\./g, '-'));

	function emit(newValue: unknown) {
		oninput(path, newValue);
		onSourceSlug?.();
		// Valida el campo (live override o default de tipo) y, si es array, cada fila.
		errors[path] = liveValidate
			? (liveValidate(path, field, newValue) ?? '')
			: (validateFieldMeta(field, newValue, path, validationArgs, sibling) ?? '');
		if (field.type === 'array') validateRows();
		if (field.type === 'blocks') validateBlocks();
		if (field.type === 'group') validateGroup();
	}

	function validateGroup() {
		const group =
			value && typeof value === 'object' && !Array.isArray(value) ? value : {};
		for (const nested of field.fields ?? []) {
			const nestedPath = `${path}.${nested.name}`;
			errors[nestedPath] =
				validateFieldMeta(
					nested,
					(group as Record<string, unknown>)[nested.name],
					nestedPath,
					validationArgs,
					group,
				) ?? '';
		}
	}

	function validateRows() {
		const rows = Array.isArray(value) ? value : [];
		for (let i = 0; i < rows.length; i += 1) {
			const row = rows[i] as Record<string, unknown>;
			if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
			for (const nested of field.fields ?? []) {
				const nestedPath = `${path}.${i}.${nested.name}`;
				errors[nestedPath] =
					validateFieldMeta(nested, row[nested.name], nestedPath, validationArgs, row) ?? '';
			}
		}
	}

	function validateBlocks() {
		const rows = Array.isArray(value) ? value : [];
		for (let i = 0; i < rows.length; i += 1) {
			const row = rows[i] as Record<string, unknown>;
			if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
			const block = (field.blocks ?? []).find((b) => b.slug === String(row.blockType ?? ''));
			for (const nested of block?.fields ?? []) {
				const nestedPath = `${path}.${i}.${nested.name}`;
				errors[nestedPath] =
					validateFieldMeta(nested, row[nested.name], nestedPath, validationArgs, row) ?? '';
			}
		}
	}
</script>

{#if visible}
	<div class="fr">
		<FieldWrapper
			label={field.label}
			required={required}
			readOnlyHint={disabled}
			uniqueHint={field.unique === true}
			description={field.description}
			error={errors[path]}
			inline={field.type === 'checkbox'}
			hideLabel={field.type === 'array' || field.type === 'group'}
			htmlFor={field.type === 'array' || field.type === 'blocks' || field.type === 'group' ? undefined : controlId}
		>
			{#if field.autogenName && field.type === 'slug'}
				<span class="fr-gen">
					<input
						type="checkbox"
						id={`gen-${path}`}
						checked={autogenActive}
						onchange={(e) => onAutogenToggle?.((e.currentTarget as HTMLInputElement).checked)}
					/>
					<label for={`gen-${path}`}>Autogenerar</label>
				</span>
			{/if}
			{#if field.type === 'array'}
				<ArrayEditor
					{field}
					{path}
					value={Array.isArray(value) ? value : []}
					{data}
					{mode}
					{id}
					{disabled}
					{errors}
					oninput={(p, v) => {
						oninput(p, v);
						errors[p] = liveValidate
							? (liveValidate(p, field, v) ?? '')
							: (validateFieldMeta(field, v, p, validationArgs, sibling) ?? '');
					}}
					onvalidate={(nestedPath, nestedField, nestedValue, row) => {
						errors[nestedPath] =
							validateFieldMeta(
								nestedField,
								nestedValue,
								nestedPath,
								validationArgs,
								row,
							) ?? '';
					}}
				/>
			{:else if field.type === 'blocks'}
				<BlockEditor
					{field}
					{path}
					value={Array.isArray(value) ? value : []}
					{data}
					sibling={sibling}
					{mode}
					{id}
					{disabled}
					{errors}
					oninput={(p, v) => {
						oninput(p, v);
						errors[p] = liveValidate
							? (liveValidate(p, field, v) ?? '')
							: (validateFieldMeta(field, v, p, validationArgs, sibling) ?? '');
					}}
					onvalidate={(nestedPath, nestedField, nestedValue, row) => {
						errors[nestedPath] =
							validateFieldMeta(
								nestedField,
								nestedValue,
								nestedPath,
								validationArgs,
								row,
							) ?? '';
					}}
				/>
			{:else if field.type === 'group'}
				<GroupEditor
					{field}
					{path}
					value={(value && typeof value === 'object' && !Array.isArray(value) ? value : {}) as Record<string, unknown>}
					{data}
					{mode}
					{id}
					{disabled}
					{errors}
					oninput={(p, v) => {
						oninput(p, v);
						errors[p] = liveValidate
							? (liveValidate(p, field, v) ?? '')
							: (validateFieldMeta(field, v, p, validationArgs, sibling) ?? '');
					}}
					onvalidate={(nestedPath, nestedField, nestedValue, sibling) => {
						errors[nestedPath] =
							validateFieldMeta(
								nestedField,
								nestedValue,
								nestedPath,
								validationArgs,
								sibling,
							) ?? '';
					}}
				/>
			{:else if field.type === 'textarea' || field.type === 'code' || field.type === 'email' || field.type === 'relationship'}
				{#if field.type === 'code'}
					<TextField
						kind="textarea"
						mono
						id={controlId}
						value={String(value ?? '')}
						placeholder={field.placeholder}
						rows={4}
						maxLength={field.maxLength}
						disabled={disabled}
						oninput={(v) => emit(v)}
					/>
				{:else if field.type === 'email'}
					<TextField
						kind="text"
						inputType="email"
						id={controlId}
						value={String(value ?? '')}
						placeholder={field.placeholder}
						autoComplete={field.autoComplete}
						maxLength={field.maxLength}
						disabled={disabled}
						oninput={(v) => emit(v)}
					/>
				{:else if field.type === 'relationship'}
					<TextField
						kind="text"
						id={controlId}
						value={String(value ?? '')}
						placeholder={field.hasMany ? 'IDs separados por coma' : field.placeholder}
						maxLength={field.maxLength}
						disabled={disabled}
						oninput={(v) => emit(v)}
					/>
				{:else}
					<TextField
						kind="textarea"
						id={controlId}
						value={String(value ?? '')}
						placeholder={field.placeholder}
						rows={field.rows}
						maxLength={field.maxLength}
						disabled={disabled}
						oninput={(v) => emit(v)}
					/>
				{/if}
			{:else if field.type === 'select'}
				{#if field.options !== undefined && field.options !== null}
					<SelectField
						options={field.options}
						multiple={field.hasMany}
						id={controlId}
						placeholder={field.isClearable ? undefined : field.placeholder}
						isClearable={field.isClearable}
						disabled={disabled}
						required={required}
						value={field.hasMany ? ((value as string[]) ?? []) : ((value as string) ?? '')}
						oninput={(v) => emit(v)}
					/>
				{:else}
					<span class="fr-missing">Falta configurar <code>options</code>.</span>
				{/if}
			{:else if field.type === 'radio'}
				{#if field.options !== undefined && field.options !== null}
					<RadioField
						options={field.options}
						name={path}
						id={controlId}
						layout={field.layout}
						disabled={disabled}
						required={required}
						value={(value as string) ?? ''}
						oninput={(v) => emit(v ?? '')}
					/>
				{:else}
					<span class="fr-missing">Falta configurar <code>options</code>.</span>
				{/if}
			{:else if field.type === 'json'}
				<JsonField
					id={controlId}
					value={String(value ?? '')}
					disabled={disabled}
					oninput={(v) => emit(v)}
				/>
			{:else if field.type === 'checkbox'}
				<input
					id={controlId}
					class="fr-checkbox"
					type="checkbox"
					checked={Boolean(value)}
					disabled={disabled}
					onchange={(e) => emit((e.currentTarget as HTMLInputElement).checked)}
				/>
			{:else if field.type === 'date'}
				<TextField
					kind="text"
					inputType="datetime-local"
					id={controlId}
					value={String(value ?? '')}
					required={required}
					disabled={disabled}
					oninput={(v) => emit(v)}
				/>
			{:else if field.kind === 'password'}
				<TextField
					kind="text"
					inputType="password"
					id={controlId}
					value={String(value ?? '')}
					placeholder={mode === 'edit' ? 'Dejar vacío para mantener la actual' : ''}
					autoComplete="new-password"
					required={required && mode === 'create'}
					disabled={disabled}
					oninput={(v) => emit(v)}
				/>
			{:else if field.type === 'number'}
				<TextField
					kind="text"
					inputType="number"
					id={controlId}
					value={String(value ?? '')}
					placeholder={field.placeholder}
					step={field.step ?? 'any'}
					min={field.min}
					max={field.max}
					required={required}
					disabled={disabled}
					oninput={(v) => emit(v)}
				/>
			{:else}
				<TextField
					kind="text"
					id={controlId}
					value={String(value ?? '')}
					placeholder={field.placeholder}
					autoComplete={field.autoComplete}
					maxLength={field.maxLength}
					disabled={disabled}
					readonly={field.autogenName ? autogenActive : false}
					oninput={(v) => emit(v)}
				/>
			{/if}
		</FieldWrapper>
	</div>
{/if}

<style>
	.fr {
		display: grid;
		gap: var(--admin-space-1);
	}

	.fr-gen {
		display: flex;
		align-items: center;
		gap: var(--admin-space-2);
		font-size: 0.85rem;
		color: var(--admin-fg-muted);
	}

	.fr-gen label {
		cursor: pointer;
	}

	.fr-gen input[type='checkbox'] {
		width: 1rem;
		height: 1rem;
	}

	.fr-checkbox {
		width: 1rem;
		height: 1rem;
		margin: 0;
		cursor: pointer;
	}

	.fr-missing {
		font-size: 0.85rem;
		color: var(--admin-fg-muted);
	}
</style>