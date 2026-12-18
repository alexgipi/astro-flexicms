<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { getTranslation } from '../../svelte-i18n.svelte';
	import type { UploadCrop } from '@flexicms/core/uploads/edits';

	type DragMode = 'new' | 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

	interface DragState {
		mode: DragMode;
		pointerId: number;
		startX: number;
		startY: number;
		startCrop: UploadCrop;
		previousCrop: UploadCrop;
		frameLeft: number;
		frameTop: number;
		frameWidth: number;
		frameHeight: number;
		startPercentX: number;
		startPercentY: number;
	}

	let {
		fileName,
		fileSrc,
		initialCrop = null,
		onCancel,
		onApply,
	}: {
		fileName: string;
		fileSrc: string;
		initialCrop?: UploadCrop | null;
		onCancel: () => void;
		onApply: (crop: UploadCrop) => void;
	} = $props();

	const { t } = getTranslation();
	const MIN_PERCENT = 1;
	const handles: Exclude<DragMode, 'new' | 'move'>[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

	let panel: HTMLElement | undefined = $state();
	let frame: HTMLDivElement | undefined = $state();
	let img: HTMLImageElement | undefined = $state();
	let naturalWidth = $state(0);
	let naturalHeight = $state(0);
	let imageLoaded = $state(false);
	let loadFailed = $state(false);

	function clamp(value: number, min: number, max: number): number {
		return Math.min(max, Math.max(min, value));
	}

	function bounded(next: UploadCrop): UploadCrop {
		const x = clamp(next.x, 0, 100);
		const y = clamp(next.y, 0, 100);
		const width = clamp(next.width, 0, 100 - x);
		const height = clamp(next.height, 0, 100 - y);
		return { x, y, width, height };
	}

	function initialCropValue(value: UploadCrop | null): UploadCrop {
		if (!value) return { x: 0, y: 0, width: 100, height: 100 };
		const x = clamp(Number(value.x), 0, 99.9999);
		const y = clamp(Number(value.y), 0, 99.9999);
		const width = clamp(Number(value.width), 0.0001, 100 - x);
		const height = clamp(Number(value.height), 0.0001, 100 - y);
		return { x, y, width, height };
	}

	let crop = $state<UploadCrop>(initialCropValue(untrack(() => initialCrop)));
	let drag = $state<DragState | null>(null);

	const cropPxWidth = $derived(imageLoaded ? Math.max(1, Math.round((crop.width / 100) * naturalWidth)) : 0);
	const cropPxHeight = $derived(imageLoaded ? Math.max(1, Math.round((crop.height / 100) * naturalHeight)) : 0);
	const shadeTop = $derived(`top:0;left:0;right:0;height:${crop.y}%`);
	const shadeBottom = $derived(`top:${crop.y + crop.height}%;left:0;right:0;bottom:0`);
	const shadeLeft = $derived(`top:${crop.y}%;left:0;width:${crop.x}%;height:${crop.height}%`);
	const shadeRight = $derived(`top:${crop.y}%;left:${crop.x + crop.width}%;right:0;height:${crop.height}%`);

	onMount(() => {
		const previousOverflow = document.body.style.overflow;
		document.body.style.overflow = 'hidden';
		void tick().then(() => panel?.focus());
		if (img?.complete && img.naturalWidth > 0) handleImageLoad();
		return () => {
			document.body.style.overflow = previousOverflow;
		};
	});

	function handleImageLoad(): void {
		if (!img) return;
		naturalWidth = img.naturalWidth;
		naturalHeight = img.naturalHeight;
		imageLoaded = naturalWidth > 0 && naturalHeight > 0;
		loadFailed = !imageLoaded;
	}

	function beginDrag(event: PointerEvent, mode: DragMode): void {
		if (!imageLoaded || !frame || event.button !== 0) return;
		event.preventDefault();
		event.stopPropagation();
		const rect = frame.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0) return;
		const pointerX = clamp(((event.clientX - rect.left) / rect.width) * 100, 0, 100);
		const pointerY = clamp(((event.clientY - rect.top) / rect.height) * 100, 0, 100);
		drag = {
			mode,
			pointerId: event.pointerId,
			startX: event.clientX,
			startY: event.clientY,
			startCrop: { ...crop },
			previousCrop: { ...crop },
			frameLeft: rect.left,
			frameTop: rect.top,
			frameWidth: rect.width,
			frameHeight: rect.height,
			startPercentX: pointerX,
			startPercentY: pointerY,
		};
		try {
			frame.setPointerCapture(event.pointerId);
		} catch {
			// Algunos entornos sintéticos no soportan captura de puntero.
		}
	}

	function onFramePointerDown(event: PointerEvent): void {
		if (!imageLoaded || !frame || event.button !== 0) return;
		const target = event.target as HTMLElement | null;
		if (target?.closest('.ucd-crop-box')) return;
		beginDrag(event, 'new');
	}

	function onCropBoxPointerDown(event: PointerEvent): void {
		beginDrag(event, 'move');
	}

	function onHandlePointerDown(event: PointerEvent, mode: Exclude<DragMode, 'new' | 'move'>): void {
		beginDrag(event, mode);
	}

	function onFramePointerMove(event: PointerEvent): void {
		const current = drag;
		if (!current || event.pointerId !== current.pointerId) return;
		event.preventDefault();
		if (current.mode === 'new') {
			const pointerX = clamp(((event.clientX - current.frameLeft) / current.frameWidth) * 100, 0, 100);
			const pointerY = clamp(((event.clientY - current.frameTop) / current.frameHeight) * 100, 0, 100);
			crop = bounded({
				x: Math.min(current.startPercentX, pointerX),
				y: Math.min(current.startPercentY, pointerY),
				width: Math.abs(pointerX - current.startPercentX),
				height: Math.abs(pointerY - current.startPercentY),
			});
			return;
		}
		const deltaX = ((event.clientX - current.startX) / current.frameWidth) * 100;
		const deltaY = ((event.clientY - current.startY) / current.frameHeight) * 100;
		const start = current.startCrop;
		if (current.mode === 'move') {
			crop = {
				x: clamp(start.x + deltaX, 0, 100 - start.width),
				y: clamp(start.y + deltaY, 0, 100 - start.height),
				width: start.width,
				height: start.height,
			};
			return;
		}
		let left = start.x;
		let right = start.x + start.width;
		let top = start.y;
		let bottom = start.y + start.height;
		if (current.mode.includes('w')) left = clamp(left + deltaX, 0, right - MIN_PERCENT);
		if (current.mode.includes('e')) right = clamp(right + deltaX, left + MIN_PERCENT, 100);
		if (current.mode.includes('n')) top = clamp(top + deltaY, 0, bottom - MIN_PERCENT);
		if (current.mode.includes('s')) bottom = clamp(bottom + deltaY, top + MIN_PERCENT, 100);
		crop = bounded({ x: left, y: top, width: right - left, height: bottom - top });
	}

	function onFramePointerUp(event: PointerEvent): void {
		const current = drag;
		if (!current || event.pointerId !== current.pointerId) return;
		if (current.mode === 'new' && (crop.width < MIN_PERCENT || crop.height < MIN_PERCENT)) {
			crop = { ...current.previousCrop };
		} else {
			crop = bounded({
				x: crop.x,
				y: crop.y,
				width: clamp(crop.width, MIN_PERCENT / 2, 100 - crop.x),
				height: clamp(crop.height, MIN_PERCENT / 2, 100 - crop.y),
			});
		}
		drag = null;
		try {
			if (frame?.hasPointerCapture(event.pointerId)) frame.releasePointerCapture(event.pointerId);
		} catch {
			// Sin captura activa.
		}
	}

	function setCropPixel(dimension: 'width' | 'height', raw: string): void {
		if (!imageLoaded) return;
		const value = Number.parseInt(raw, 10);
		if (!Number.isFinite(value) || value <= 0) return;
		const total = dimension === 'width' ? naturalWidth : naturalHeight;
		if (!total || total <= 0) return;
		const pixels = Math.min(value, total);
		const percentage = clamp((pixels / total) * 100, 0.0001, 100);
		if (dimension === 'width') {
			const width = percentage;
			const x = clamp(crop.x, 0, 100 - width);
			crop = bounded({ ...crop, x, width });
		} else {
			const height = percentage;
			const y = clamp(crop.y, 0, 100 - height);
			crop = bounded({ ...crop, y, height });
		}
	}

	function resetCrop(): void {
		crop = { x: 0, y: 0, width: 100, height: 100 };
	}

	function apply(): void {
		if (!imageLoaded) return;
		const next = bounded(crop);
		const round = (value: number): number => Math.round(value * 10000) / 10000;
		const x = round(clamp(next.x, 0, 99.9999));
		const y = round(clamp(next.y, 0, 99.9999));
		const width = Math.max(0.0001, round(Math.min(100 - x, Math.max(0.0001, next.width))));
		const height = Math.max(0.0001, round(Math.min(100 - y, Math.max(0.0001, next.height))));
		onApply({ x, y, width, height });
	}

	function handleKeydown(event: KeyboardEvent): void {
		event.stopPropagation();
		if (event.key === 'Escape') {
			event.preventDefault();
			onCancel();
			return;
		}
		if (event.key !== 'Tab' || !panel) return;
		const focusable = [...panel.querySelectorAll<HTMLElement>(
			'button:not(:disabled), input:not(:disabled), [tabindex]:not([tabindex="-1"])',
		)].filter((element) => element.offsetParent !== null);
		if (focusable.length === 0) {
			event.preventDefault();
			panel.focus();
			return;
		}
		const first = focusable[0];
		const last = focusable[focusable.length - 1];
		if (event.shiftKey && (document.activeElement === first || document.activeElement === panel)) {
			event.preventDefault();
			last.focus();
		} else if (!event.shiftKey && document.activeElement === last) {
			event.preventDefault();
			first.focus();
		}
	}

	function handleBlurInput(dimension: 'width' | 'height', element: HTMLInputElement): void {
		element.value = String(dimension === 'width' ? cropPxWidth : cropPxHeight);
	}
</script>

<div class="ucd-layer">
	<button type="button" class="ucd-backdrop" aria-label={t('general.cancel')} onclick={onCancel}></button>
	<div
		bind:this={panel}
		class="ucd-panel"
		role="dialog"
		aria-modal="true"
		aria-label={`${t('general.editing')} ${fileName}`}
		tabindex="-1"
		onkeydown={handleKeydown}
	>
		<header class="ucd-header">
			<h2 title={`${t('general.editing')} ${fileName}`}>{t('general.editing')} {fileName}</h2>
			<div class="ucd-actions">
				<button type="button" class="ucd-btn-secondary" onclick={onCancel}>{t('general.cancel')}</button>
				<button type="button" class="ucd-btn-primary" disabled={!imageLoaded} onclick={apply}>{t('general.applyChanges')}</button>
			</div>
		</header>
		<div class="ucd-tool-wrap">
			<div class="ucd-crop">
				<div
					bind:this={frame}
					class="ucd-frame"
					class:dragging={drag !== null}
					role="application"
					aria-label={t('upload.setCropArea')}
					tabindex="-1"
					onpointerdown={onFramePointerDown}
					onpointermove={onFramePointerMove}
					onpointerup={onFramePointerUp}
					onpointercancel={onFramePointerUp}
				>
					<img
						bind:this={img}
						src={fileSrc}
						alt={t('upload.setCropArea')}
						draggable="false"
						onload={handleImageLoad}
						onerror={() => {
							imageLoaded = false;
							loadFailed = true;
						}}
					/>
					{#if imageLoaded}
						<div class="ucd-shade" style={shadeTop}></div>
						<div class="ucd-shade" style={shadeBottom}></div>
						<div class="ucd-shade" style={shadeLeft}></div>
						<div class="ucd-shade" style={shadeRight}></div>
						<div
							class="ucd-crop-box"
							role="group"
							aria-label={t('upload.setCropArea')}
							style={`left:${crop.x}%;top:${crop.y}%;width:${crop.width}%;height:${crop.height}%`}
							onpointerdown={onCropBoxPointerDown}
						>
							{#each handles as handle (`${handle}`)}
								<div
									class={`ucd-handle ucd-handle--${handle}`}
									role="presentation"
									onpointerdown={(event) => onHandlePointerDown(event, handle)}
								></div>
							{/each}
						</div>
					{/if}
				</div>
			</div>
			<aside class="ucd-sidebar">
				<div class="ucd-group">
					<div class="ucd-title-wrap">
						<h3>{t('upload.crop')}</h3>
						<button type="button" class="ucd-reset" disabled={!imageLoaded} onclick={resetCrop}>{t('general.reset')}</button>
					</div>
					<p class="ucd-description">{t('upload.cropToolDescription')}</p>
					<div class="ucd-inputs-wrap">
						<label class="ucd-input">
							<span>{t('upload.width')} (px)</span>
							<input
								type="number"
								min="1"
								max={naturalWidth || undefined}
								value={cropPxWidth}
								disabled={!imageLoaded}
								oninput={(event) => setCropPixel('width', event.currentTarget.value)}
								onblur={(event) => handleBlurInput('width', event.currentTarget)}
							/>
						</label>
						<label class="ucd-input">
							<span>{t('upload.height')} (px)</span>
							<input
								type="number"
								min="1"
								max={naturalHeight || undefined}
								value={cropPxHeight}
								disabled={!imageLoaded}
								oninput={(event) => setCropPixel('height', event.currentTarget.value)}
								onblur={(event) => handleBlurInput('height', event.currentTarget)}
							/>
						</label>
					</div>
					{#if loadFailed}
						<p class="ucd-error" role="alert">{t('upload.fetchFailed')}</p>
					{/if}
				</div>
			</aside>
		</div>
	</div>
</div>

<style>
	.ucd-layer {
		position: fixed;
		z-index: 1300;
		inset: 0;
		display: flex;
		justify-content: flex-end;
	}

	.ucd-backdrop {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		border: 0;
		background: rgb(0 0 0 / 25%);
		cursor: default;
	}

	.ucd-panel {
		position: relative;
		z-index: 1;
		display: flex;
		flex-direction: column;
		width: min(100% - 3.75rem, 120rem);
		height: 100%;
		overflow: hidden;
		background: var(--theme-bg);
		color: var(--theme-text);
		box-shadow: -0.5rem 0 2rem rgb(0 0 0 / 16%);
		outline: none;
	}

	.ucd-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-shrink: 0;
		height: calc(var(--base) * 5);
		padding: 0 var(--gutter-h);
		border-bottom: 1px solid var(--theme-elevation-150);
		gap: var(--base);
	}

	.ucd-header h2 {
		margin: 0;
		min-width: 0;
		font-family: var(--font-body);
		font-size: 1.35rem;
		font-weight: 600;
		line-height: 1.25;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.ucd-actions {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: var(--base);
		margin-left: auto;
		padding: calc(var(--base) * 0.5) 0;
		flex-shrink: 0;
		white-space: nowrap;
	}

	.ucd-btn-primary,
	.ucd-btn-secondary {
		padding: calc(var(--base) * 0.5) calc(var(--base) * 0.8);
		border: 0;
		border-radius: var(--style-radius-s);
		font-family: var(--font-body);
		font-size: 13px;
		line-height: 1.2;
		cursor: pointer;
	}

	.ucd-btn-primary {
		background: var(--theme-elevation-800);
		color: var(--theme-elevation-0);
	}

	.ucd-btn-primary:hover:not(:disabled) {
		background: var(--theme-elevation-600);
	}

	.ucd-btn-secondary {
		background: transparent;
		color: var(--theme-text);
		box-shadow: inset 0 0 0 1px var(--theme-elevation-800);
	}

	.ucd-btn-secondary:hover:not(:disabled) {
		color: var(--theme-elevation-600);
		box-shadow: inset 0 0 0 1px var(--theme-elevation-400);
	}

	.ucd-btn-primary:disabled {
		background: var(--theme-elevation-200);
		color: var(--theme-elevation-800);
		cursor: not-allowed;
	}

	.ucd-btn-primary:focus-visible,
	.ucd-btn-secondary:focus-visible,
	.ucd-reset:focus-visible {
		outline: var(--accessibility-outline);
		outline-offset: var(--accessibility-outline-offset);
	}

	.ucd-tool-wrap {
		display: flex;
		flex: 1;
		min-height: 0;
		justify-content: flex-end;
	}

	.ucd-crop {
		box-sizing: border-box;
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: flex-start;
		justify-content: center;
		padding: calc(var(--base) * 1.5) calc(var(--base) * 1.5) calc(var(--base) * 1.5) var(--gutter-h);
		overflow: auto;
	}

	.ucd-frame {
		position: relative;
		display: inline-flex;
		max-width: 100%;
		line-height: 0;
		touch-action: none;
		user-select: none;
		cursor: crosshair;
	}

	.ucd-frame.dragging {
		cursor: grabbing;
	}

	.ucd-frame img {
		display: block;
		max-width: 100%;
		max-height: calc(100vh - var(--base) * 8.5);
		width: auto;
		height: auto;
		pointer-events: none;
		user-select: none;
	}

	.ucd-shade {
		position: absolute;
		background: rgb(0 0 0 / 45%);
		pointer-events: none;
	}

	.ucd-crop-box {
		position: absolute;
		box-sizing: border-box;
		border: 1px dashed #fff;
		cursor: move;
		touch-action: none;
	}

	.ucd-handle {
		position: absolute;
		width: 8px;
		height: 8px;
		border: 1px solid #111;
		background: #fff;
		box-sizing: border-box;
	}

	.ucd-handle--nw { top: -4px; left: -4px; cursor: nwse-resize; }
	.ucd-handle--n { top: -4px; left: calc(50% - 4px); cursor: ns-resize; }
	.ucd-handle--ne { top: -4px; right: -4px; cursor: nesw-resize; }
	.ucd-handle--e { top: calc(50% - 4px); right: -4px; cursor: ew-resize; }
	.ucd-handle--se { bottom: -4px; right: -4px; cursor: nwse-resize; }
	.ucd-handle--s { bottom: -4px; left: calc(50% - 4px); cursor: ns-resize; }
	.ucd-handle--sw { bottom: -4px; left: -4px; cursor: nesw-resize; }
	.ucd-handle--w { top: calc(50% - 4px); left: -4px; cursor: ew-resize; }

	.ucd-sidebar {
		box-sizing: border-box;
		flex: 0 0 calc(350px + var(--gutter-h));
		width: calc(350px + var(--gutter-h));
		min-width: calc(350px + var(--gutter-h));
		border-left: 1px solid var(--theme-elevation-150);
		padding-top: calc(var(--base) * 1.5);
	}

	.ucd-group {
		display: flex;
		flex-direction: column;
		gap: calc(var(--base) * 0.5);
		padding-right: var(--gutter-h);
		padding-left: calc(var(--base) * 1.5);
		width: 100%;
		box-sizing: border-box;
	}

	.ucd-title-wrap {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--base);
	}

	.ucd-title-wrap h3 {
		margin: 0;
		font-family: var(--font-body);
		font-size: 1.05rem;
		font-weight: 600;
		line-height: 1.25;
	}

	.ucd-reset {
		height: fit-content;
		padding: 0 calc(var(--base) * 0.4);
		border: 0;
		border-radius: var(--style-radius-s);
		background-color: var(--theme-elevation-150);
		color: var(--theme-elevation-800);
		font-family: var(--font-body);
		font-size: 12px;
		line-height: 1.8;
		cursor: pointer;
	}

	.ucd-reset:hover:not(:disabled) {
		background-color: var(--theme-elevation-100);
	}

	.ucd-reset:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}

	.ucd-description {
		margin: calc(var(--base) * 0.5) 0 0;
		font-family: var(--font-body);
		font-size: 13px;
		line-height: 1.5;
		color: var(--theme-text);
	}

	.ucd-inputs-wrap {
		display: flex;
		gap: var(--base);
		margin-top: calc(var(--base) * 0.5);
	}

	.ucd-input {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: calc(var(--base) * 0.35);
		font-family: var(--font-body);
		font-size: 13px;
		line-height: 1.4;
		color: var(--theme-text);
	}

	.ucd-input input {
		box-sizing: border-box;
		width: 100%;
		height: 40px;
		padding: 8px 10px;
		border: 1px solid var(--theme-elevation-150);
		border-radius: var(--style-radius-m);
		background: var(--theme-input-bg);
		color: var(--theme-text);
		font: inherit;
		font-size: 13px;
		appearance: textfield;
		-moz-appearance: textfield;
	}

	.ucd-input input::-webkit-outer-spin-button,
	.ucd-input input::-webkit-inner-spin-button {
		appearance: none;
		margin: 0;
	}

	.ucd-input input:focus-visible {
		outline: var(--accessibility-outline);
		outline-offset: var(--accessibility-outline-offset);
	}

	.ucd-input input:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}

	.ucd-error {
		margin: calc(var(--base) * 0.5) 0 0;
		color: var(--theme-error-500);
		font-size: 13px;
	}

	@media (max-width: 64rem) {
		.ucd-tool-wrap {
			flex-direction: column-reverse;
		}

		.ucd-sidebar {
			flex: 0 0 auto;
			width: 100%;
			min-width: 0;
			border-left: 0;
			border-bottom: 1px solid var(--theme-elevation-150);
			padding-bottom: calc(var(--base) * 1.5);
		}

		.ucd-crop {
			padding-left: calc(var(--base) * 1.5);
		}
	}

	@media (max-width: 40rem) {
		.ucd-panel {
			width: 100%;
		}

		.ucd-header {
			height: auto;
			min-height: calc(var(--base) * 4);
			padding-block: calc(var(--base) * 0.5);
			flex-wrap: wrap;
		}

		.ucd-inputs-wrap {
			flex-direction: column;
		}
	}
</style>
