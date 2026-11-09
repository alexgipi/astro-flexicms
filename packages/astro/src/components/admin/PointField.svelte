<script lang="ts">
	import { getTranslation } from '../../svelte-i18n.svelte';
	const { t } = getTranslation();
	interface Props {
		/** Punto como `[lng, lat]` (números), o `null`/`undefined` si está vacío. */
		value?: [number, number] | null;
		disabled?: boolean;
		id?: string;
		required?: boolean;
		oninput?: (value: [number, number] | null) => void;
	}

	let { value = $bindable(null), disabled = false, id = undefined, required = false, oninput = undefined }: Props = $props();

	const initialRaw =
		Array.isArray(value) && value.length === 2
			? ([Number(value[0]), Number(value[1])] as [number, number])
			: null;
	let lngTxt = $state(initialRaw !== null ? String(initialRaw[0]) : '');
	let latTxt = $state(initialRaw !== null ? String(initialRaw[1]) : '');
	/** Último `value` observado: la sincronización prop→state solo se dispara cuando el prop cambia externamente. */
	let lastSource: [number, number] | null | undefined = initialRaw;

	function syncFromProp() {
		const raw = Array.isArray(value) && value.length === 2
			? ([Number(value[0]), Number(value[1])] as [number, number])
			: null;
		const same =
			raw === lastSource ||
			(raw !== null && lastSource !== undefined && lastSource !== null && raw[0] === lastSource[0] && raw[1] === lastSource[1]);
		lastSource = raw;
		if (same) return;
		lngTxt = raw !== null ? String(raw[0]) : '';
		latTxt = raw !== null ? String(raw[1]) : '';
	}

	$effect(syncFromProp);

	function handleNumberInput(e: Event, kind: 'lng' | 'lat') {
		const target = e.currentTarget as HTMLInputElement;
		if (kind === 'lng') lngTxt = target.value;
		else latTxt = target.value;
		emitOnChange();
	}

	function emitOnChange() {
		const lng = lngTxt.trim() === '' ? null : Number(lngTxt);
		const lat = latTxt.trim() === '' ? null : Number(latTxt);
		if ((lng !== null && !Number.isFinite(lng)) || (lat !== null && !Number.isFinite(lat))) {
			return;
		}
		if (lng === null && lat === null) {
			if (value !== null) oninput?.(null);
			return;
		}
		if (lng !== null && lat !== null) {
			const next: [number, number] = [lng, lat];
			if (value?.[0] !== lng || value?.[1] !== lat) oninput?.(next);
		}
	}
</script>

<div class="pf">
	<label class="pf-label" for={id ? `${id}-lng` : undefined}>{t('fields.longitude')}</label>
	<input
		id={id ? `${id}-lng` : undefined}
		class="pf-input"
		type="number"
		step="any"
		placeholder={t('fields.exampleLongitude')}
		value={lngTxt}
		disabled={disabled}
		oninput={(e) => handleNumberInput(e, 'lng')}
	/>
	<label class="pf-label" for={id ? `${id}-lat` : undefined}>{t('fields.latitude')}</label>
	<input
		id={id ? `${id}-lat` : undefined}
		class="pf-input"
		type="number"
		step="any"
		placeholder={t('fields.exampleLatitude')}
		value={latTxt}
		disabled={disabled}
		oninput={(e) => handleNumberInput(e, 'lat')}
	/>
</div>

<style>
	.pf {
		display: grid;
		grid-template-columns: auto 1fr auto 1fr;
		gap: var(--admin-space-2);
		align-items: center;
	}

	.pf-label {
		font-size: 0.8rem;
		color: var(--admin-fg-muted);
		white-space: nowrap;
	}

	.pf-input {
		width: 100%;
		padding: var(--admin-space-2);
		border: 1px solid var(--admin-border);
		border-radius: var(--admin-radius-sm);
		background: var(--admin-bg);
		color: var(--admin-fg);
	}

	.pf-input:focus {
		outline: none;
		border-color: var(--admin-accent);
	}

	.pf-input:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}
</style>
