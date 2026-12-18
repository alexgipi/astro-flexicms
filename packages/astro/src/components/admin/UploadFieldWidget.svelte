<script lang="ts">
	import { onDestroy } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { getTranslation } from '../../svelte-i18n.svelte';
	import type { FormUploadMeta } from '@flexicms/core/admin/form-meta';
	import type { UploadEdits } from '@flexicms/core/uploads/edits';

	interface UploadCropRequest {
		target: 'selected' | 'current';
		fileName: string;
		fileSrc: string;
		mimeType?: string;
	}

	let {
		upload,
		slug,
		id = undefined,
		mode,
		current = null,
		selectedFiles = [],
		selectedPreviewUrl = null,
		currentFileUrl = null,
		currentPreviewUrl = null,
		canSelect = true,
		canRemoveCurrent = false,
		disabled = false,
		uploadEdits = null,
		onfileschange,
		onrename,
		onremovecurrent,
		oncroprequest,
	}: {
		upload: FormUploadMeta;
		slug: string;
		id?: string | number;
		mode: 'create' | 'edit';
		current?: Record<string, unknown> | null;
		selectedFiles?: File[];
		selectedPreviewUrl?: string | null;
		currentFileUrl?: string | null;
		currentPreviewUrl?: string | null;
		canSelect?: boolean;
		canRemoveCurrent?: boolean;
		disabled?: boolean;
		uploadEdits?: UploadEdits | null;
		onfileschange: (files: File[]) => void;
		onrename: (name: string) => void;
		onremovecurrent: () => void;
		oncroprequest: (request: UploadCropRequest) => void;
	} = $props();

	const { t } = getTranslation();
	const multiple = $derived(mode === 'create' && upload.bulkUpload);
	const selectedFile = $derived(selectedFiles[0]);
	const hasCurrent = $derived(typeof current?.filename === 'string' && current.filename.length > 0);
	const hiddenOnCreate = $derived(upload.hideFileInputOnCreate && mode === 'create' && !hasCurrent && selectedFiles.length === 0);
	const showEditSelected = $derived(isAdjustableImage(selectedFile?.type) && upload.crop !== false && Boolean(selectedPreviewUrl));
	const showEditCurrent = $derived(isAdjustableImage(current?.mimeType) && upload.crop !== false && Boolean(currentFileUrl));
	const cacheKey = $derived(String(current?.updatedAt ?? current?.filesize ?? ''));

	const currentMeta = $derived.by(() => {
		const parts: string[] = [];
		if (typeof current?.filesize === 'number' && Number.isFinite(current.filesize)) {
			parts.push(formatUploadFilesize(current.filesize));
		}
		if (typeof current?.width === 'number' && typeof current?.height === 'number') {
			parts.push(`${current.width}x${current.height}`);
		}
		if (typeof current?.mimeType === 'string' && current.mimeType) parts.push(current.mimeType);
		return parts.join(' - ');
	});

	let fileInput: HTMLInputElement | undefined = $state();
	let showUrlInput = $state(false);
	let fileUrl = $state('');
	let fetchingUrl = $state(false);
	let dragging = $state(false);
	let copied = $state(false);
	let dragDepth = 0;
	let copyTimer: ReturnType<typeof setTimeout> | undefined;

	onDestroy(() => {
		if (copyTimer) clearTimeout(copyTimer);
	});

	function isAdjustableImage(mimeType: unknown): boolean {
		return typeof mimeType === 'string'
			&& mimeType.startsWith('image/')
			&& mimeType !== 'image/svg+xml'
			&& mimeType !== 'image/jxl';
	}

	function isImageMime(mimeType: unknown): boolean {
		return typeof mimeType === 'string' && mimeType.startsWith('image/');
	}

	function extensionOf(name: unknown): string {
		const value = typeof name === 'string' ? name : '';
		const ext = value.split('.').pop() ?? '';
		return (ext === value ? '' : ext).slice(0, 5).toUpperCase() || t('general.file').slice(0, 5).toUpperCase();
	}

	function formatUploadFilesize(bytes: number): string {
		if (bytes === 0) return '0 bytes';
		const k = 1024;
		const sizes = [' bytes', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB', 'ZB', 'YB'];
		const index = Math.min(sizes.length - 1, Math.floor(Math.log(bytes) / Math.log(k)));
		return `${parseFloat((bytes / k ** index).toFixed(0))}${sizes[index]}`;
	}

	function withVersion(url: string | null): string {
		if (!url) return '';
		if (!cacheKey) return url;
		const separator = url.includes('?') ? '&' : '?';
		return `${url}${separator}v=${encodeURIComponent(cacheKey)}`;
	}

	function acceptFiles(list: FileList | File[] | null | undefined): void {
		if (disabled) return;
		const files = Array.from(list ?? []);
		if (files.length === 0) return;
		onfileschange(multiple ? files : [files[0]]);
		showUrlInput = false;
		fileUrl = '';
	}

	function onFileInputChange(event: Event): void {
		const input = event.currentTarget as HTMLInputElement;
		acceptFiles(input.files);
		input.value = '';
	}

	function openUrlInput(): void {
		showUrlInput = true;
	}

	function closeUrlInput(): void {
		showUrlInput = false;
		fileUrl = '';
	}

	function fileNameFromUrl(value: string): string {
		try {
			const parsed = new URL(value, window.location.origin);
			const candidate = decodeURIComponent(parsed.pathname.split('/').filter(Boolean).pop() ?? '');
			return candidate || 'download';
		} catch {
			return 'download';
		}
	}

	function guessMimeType(filename: string): string {
		const ext = filename.split('.').pop()?.toLowerCase() ?? '';
		const map: Record<string, string> = {
			jpg: 'image/jpeg',
			jpeg: 'image/jpeg',
			png: 'image/png',
			webp: 'image/webp',
			gif: 'image/gif',
			avif: 'image/avif',
			bmp: 'image/bmp',
			tiff: 'image/tiff',
			pdf: 'application/pdf',
		};
		return map[ext] ?? 'application/octet-stream';
	}

	async function errorMessageFrom(response: Response): Promise<string | undefined> {
		try {
			const payload: unknown = await response.json();
			if (payload && typeof payload === 'object') {
				const record = payload as Record<string, unknown>;
				const first = Array.isArray(record.errors)
					? (record.errors[0] as Record<string, unknown> | undefined)
					: undefined;
				if (typeof first?.message === 'string') return first.message;
				if (typeof record.error === 'string') return record.error;
			}
		} catch {
			// Respuesta no JSON: se usa el mensaje genérico.
		}
		return undefined;
	}

	async function submitUrl(): Promise<void> {
		const src = fileUrl.trim();
		if (!src || fetchingUrl || upload.pasteURL === false || disabled) return;
		fetchingUrl = true;
		try {
			let blob: Blob | undefined;
			let filename = fileNameFromUrl(src);
			try {
				const response = await fetch(src);
				if (!response.ok) throw new Error(`Fetch failed with status: ${response.status}`);
				blob = await response.blob();
			} catch {
				const params = new URLSearchParams({ collection: slug, src });
				if (id !== undefined && id !== null && id !== '') params.set('id', String(id));
				const response = await fetch(`/api/admin/upload/paste-url?${params.toString()}`);
				if (!response.ok) {
					const message = await errorMessageFrom(response);
					toast.error(message ?? (response.status === 403 || response.status === 400 ? t('upload.urlNotAllowed') : t('upload.fetchFailed')));
					return;
				}
				blob = await response.blob();
				const disposition = response.headers.get('content-disposition') ?? '';
				const headerName = disposition.match(/filename\*?=(?:UTF-8''|")?([^";]+)/i)?.[1];
				if (headerName) {
					try {
						filename = decodeURIComponent(headerName.replace(/^"|"$/g, ''));
					} catch {
						filename = headerName.replace(/^"|"$/g, '');
					}
				}
			}
			if (!blob) {
				toast.error(t('upload.fetchFailed'));
				return;
			}
			const type = blob.type || guessMimeType(filename);
			const file = new File([blob], filename || 'download', { type });
			acceptFiles([file]);
		} catch {
			toast.error(t('upload.fetchFailed'));
		} finally {
			fetchingUrl = false;
		}
	}

	function onDragEnter(event: DragEvent): void {
		if (disabled) return;
		event.preventDefault();
		event.stopPropagation();
		dragDepth += 1;
		dragging = true;
	}

	function onDragOver(event: DragEvent): void {
		if (disabled) return;
		event.preventDefault();
		event.stopPropagation();
		if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
	}

	function onDragLeave(event: DragEvent): void {
		if (disabled) return;
		event.preventDefault();
		event.stopPropagation();
		dragDepth = Math.max(0, dragDepth - 1);
		if (dragDepth === 0) dragging = false;
	}

	function onDrop(event: DragEvent): void {
		if (disabled) return;
		event.preventDefault();
		event.stopPropagation();
		dragDepth = 0;
		dragging = false;
		acceptFiles(event.dataTransfer?.files);
	}

	function onPaste(event: ClipboardEvent): void {
		if (disabled) return;
		const files = event.clipboardData?.files;
		if (files && files.length > 0) {
			event.preventDefault();
			acceptFiles(files);
		}
	}

	async function copyUrl(url: string | null): Promise<void> {
		if (!url) return;
		try {
			if (navigator.clipboard?.writeText) {
				await navigator.clipboard.writeText(url);
			} else {
				throw new Error('Clipboard API unavailable');
			}
		} catch {
			const textarea = document.createElement('textarea');
			textarea.value = url;
			textarea.setAttribute('readonly', '');
			textarea.style.position = 'fixed';
			textarea.style.opacity = '0';
			document.body.appendChild(textarea);
			textarea.select();
			try {
				document.execCommand('copy');
			} catch {
				// Si el navegador bloquea ambas vías, el usuario aún puede abrir el enlace.
			}
			textarea.remove();
		}
		copied = true;
		if (copyTimer) clearTimeout(copyTimer);
		copyTimer = setTimeout(() => {
			copied = false;
		}, 1500);
	}

	function openSelectedCrop(): void {
		if (!selectedFile || !selectedPreviewUrl) return;
		oncroprequest({
			target: 'selected',
			fileName: selectedFile.name,
			fileSrc: selectedPreviewUrl,
			mimeType: selectedFile.type,
		});
	}

	function openCurrentCrop(): void {
		if (!currentFileUrl) return;
		oncroprequest({
			target: 'current',
			fileName: String(current?.filename ?? 'file'),
			fileSrc: withVersion(currentFileUrl),
			mimeType: typeof current?.mimeType === 'string' ? current.mimeType : undefined,
		});
	}
</script>

{#if !hiddenOnCreate}
	<div class="uf" class:uf-disabled={disabled}>
		{#if selectedFile}
			<div class="uf-upload" aria-live="polite">
				<div class="uf-thumb-wrap uf-thumb-wrap--selected">
					{#if upload.displayPreview && selectedPreviewUrl && isImageMime(selectedFile.type)}
						<img src={selectedPreviewUrl} alt={t('form.filePreview', { name: selectedFile.name || t('collections.file') })} />
					{:else}
						<span class="uf-extension" aria-hidden="true">{extensionOf(selectedFile.name)}</span>
					{/if}
				</div>
				<div class="uf-file-adjustments">
					<input
						class="uf-filename"
						type="text"
						value={selectedFile.name}
						title={selectedFile.name}
						aria-label={t('upload.fileName')}
						disabled={disabled}
						oninput={(event) => onrename(event.currentTarget.value)}
					/>
					{#if selectedFiles.length > 1}
						<small class="uf-bulk">{t('form.bulkFilesSelected', { count: selectedFiles.length })}</small>
					{/if}
					{#if showEditSelected}
						<div class="uf-upload-actions">
							<button type="button" class="uf-pill" disabled={disabled} onclick={openSelectedCrop}>
								{t('upload.editImage')}
							</button>
						</div>
					{/if}
				</div>
				<button
					type="button"
					class="uf-remove uf-remove--inline"
					aria-label={t('form.cancelFileSelection')}
					title={t('form.cancelFileSelection')}
					disabled={disabled}
					onclick={() => onfileschange([])}
				>×</button>
			</div>
		{:else if hasCurrent}
			<div class="uf-details">
				<header>
					{#if upload.displayPreview}
						<div class="uf-thumb-wrap uf-details__thumb">
							{#if currentPreviewUrl && isImageMime(current?.mimeType)}
								<img src={withVersion(currentPreviewUrl)} alt={t('form.filePreview', { name: String(current?.filename ?? '') })} />
							{:else}
								<span class="uf-extension" aria-hidden="true">{extensionOf(current?.filename)}</span>
							{/if}
						</div>
					{/if}
					<div class="uf-main-detail">
						<div class="uf-file-meta">
							<div class="uf-file-meta__url">
								{#if currentFileUrl}
									<a href={currentFileUrl} target="_blank" rel="noopener noreferrer" title={String(current?.filename ?? '')}>
										{String(current?.filename ?? '')}
									</a>
									<span class="uf-copy-wrap">
										<button
											type="button"
											class="uf-copy"
											aria-label={t('general.copyUrl')}
											title={t('general.copyUrl')}
											onclick={() => void copyUrl(currentFileUrl)}
										>
											<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
												<rect x="8" y="8" width="11" height="11" rx="1.5"></rect>
												<path d="M16 8V6.5A1.5 1.5 0 0 0 14.5 5h-8A1.5 1.5 0 0 0 5 6.5v8A1.5 1.5 0 0 0 6.5 16H8"></path>
											</svg>
										</button>
										<span class="uf-copy-tooltip" class:visible={copied} role={copied ? 'status' : undefined}>
											{copied ? t('general.copied') : t('general.copyUrl')}
										</span>
									</span>
								{:else}
									<span class="uf-filename-text">{String(current?.filename ?? '')}</span>
								{/if}
							</div>
							{#if currentMeta}
								<div class="uf-file-meta__size-type">{currentMeta}</div>
							{/if}
						</div>
						{#if showEditCurrent}
							<div class="uf-upload-actions">
								<button type="button" class="uf-pill" disabled={disabled} onclick={openCurrentCrop}>
									{t('upload.editImage')}
								</button>
							</div>
						{/if}
					</div>
					{#if mode === 'edit' && canRemoveCurrent && !upload.hideRemoveFile}
						<button
							type="button"
							class="uf-remove uf-remove--details"
							aria-label={t('form.removeFile')}
							title={t('form.removeFile')}
							disabled={disabled}
							onclick={onremovecurrent}
						>×</button>
					{/if}
				</header>
			</div>
		{:else if showUrlInput}
			<div class="uf-upload uf-upload--remote">
				<div class="uf-remote-wrap">
					<input
						class="uf-remote-file"
						type="text"
						value={fileUrl}
						aria-label={t('upload.pasteURL')}
						disabled={disabled || fetchingUrl}
						oninput={(event) => (fileUrl = event.currentTarget.value)}
						onkeydown={(event) => {
							if (event.key === 'Enter') {
								event.preventDefault();
								void submitUrl();
							}
						}}
					/>
					<div class="uf-add-file-wrap">
						<button
							type="button"
							class="uf-pill"
							disabled={disabled || fetchingUrl || !fileUrl.trim()}
							onclick={() => void submitUrl()}
						>
							{fetchingUrl ? t('upload.uploading') : t('upload.addFile')}
						</button>
					</div>
				</div>
				<button
					type="button"
					class="uf-remove uf-remove--inline"
					aria-label={t('general.cancel')}
					title={t('general.cancel')}
					disabled={fetchingUrl}
					onclick={closeUrlInput}
				>×</button>
			</div>
		{:else if canSelect}
			<div
				class="dropzone uf-dropzone"
				class:dragging
				role="group"
				aria-label={t('upload.selectFile')}
				ondragenter={onDragEnter}
				ondragover={onDragOver}
				ondragleave={onDragLeave}
				ondrop={onDrop}
				onpaste={onPaste}
			>
				<div class="uf-dropzone-content">
					<div class="uf-dropzone-buttons">
						<button type="button" class="uf-pill" disabled={disabled} onclick={() => fileInput?.click()}>
							{t('upload.selectFile')}
						</button>
						<input
							bind:this={fileInput}
							class="uf-hidden-input"
							type="file"
							accept={upload.mimeTypes?.join(', ')}
							multiple={multiple}
							tabindex="-1"
							aria-hidden="true"
							disabled={disabled}
							onchange={onFileInputChange}
						/>
						{#if upload.pasteURL}
							<span class="uf-or-text">{t('upload.or')}</span>
							<button type="button" class="uf-pill" disabled={disabled} onclick={openUrlInput}>
								{t('upload.pasteURL')}
							</button>
						{/if}
					</div>
					<p class="uf-drag-text">{t('upload.or')} {t('upload.dragAndDrop')}</p>
				</div>
			</div>
		{/if}
	</div>
{/if}

<style>
	.uf {
		position: relative;
		margin-bottom: var(--base);
		background: var(--theme-elevation-50);
		border-radius: var(--style-radius-s);
		color: var(--theme-text);
		font-family: var(--font-body);
		font-size: 13px;
		line-height: 20px;
	}

	.uf-upload {
		display: flex;
	}

	.uf-thumb-wrap {
		position: relative;
		display: grid;
		place-items: center;
		overflow: hidden;
		background: var(--theme-elevation-100);
		color: var(--theme-elevation-500);
		font-size: 12px;
		font-weight: 700;
		letter-spacing: 0.02em;
	}

	.uf-thumb-wrap img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}

	.uf-thumb-wrap--selected {
		width: 150px;
		flex: 0 0 150px;
		min-height: 132px;
	}

	.uf-thumb-wrap--selected img {
		position: absolute;
		inset: 0;
		min-height: 100%;
	}

	.uf-extension {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 100%;
		height: 100%;
		min-height: 2rem;
	}

	.uf-file-adjustments,
	.uf-remote-wrap {
		box-sizing: border-box;
		padding: var(--base);
		width: 100%;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: calc(var(--base) / 2);
	}

	.uf-filename,
	.uf-remote-file {
		box-sizing: border-box;
		width: 100%;
		height: 40px;
		padding: 8px 10px;
		border: 1px solid var(--theme-elevation-150);
		border-radius: var(--style-radius-m);
		background-color: var(--theme-bg);
		color: var(--theme-text);
		font: inherit;
		font-size: 13px;
		line-height: 1.4;
		appearance: none;
	}

	.uf-filename:focus-visible,
	.uf-remote-file:focus-visible {
		outline: var(--accessibility-outline);
		outline-offset: var(--accessibility-outline-offset);
	}

	.uf-filename:disabled,
	.uf-remote-file:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}

	.uf-bulk {
		color: var(--theme-elevation-450);
		font-size: 12px;
	}

	.uf-upload-actions,
	.uf-add-file-wrap {
		display: flex;
		gap: calc(var(--base) / 2);
		flex-wrap: wrap;
	}

	.uf-upload-actions {
		margin-top: calc(var(--base) * 0.5);
	}

	.uf-pill {
		padding: calc(var(--base) * 0.25) calc(var(--base) * 0.5);
		border: none;
		border-radius: var(--style-radius-m);
		background-color: var(--theme-elevation-150);
		color: var(--theme-elevation-800);
		font: inherit;
		font-size: 13px;
		line-height: 1.4;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		cursor: pointer;
	}

	.uf-pill:hover:not(:disabled) {
		background-color: var(--theme-elevation-100);
	}

	.uf-pill:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}

	.uf-pill:focus-visible,
	.uf-remove:focus-visible,
	.uf-copy:focus-visible {
		outline: var(--accessibility-outline);
		outline-offset: var(--accessibility-outline-offset);
	}

	.uf-remove {
		display: grid;
		place-items: center;
		width: 26px;
		height: 26px;
		flex: 0 0 26px;
		padding: 0;
		border: 1px solid var(--theme-border-color);
		border-radius: 50%;
		background: var(--theme-input-bg);
		color: var(--theme-text);
		font-size: 16px;
		line-height: 1;
		cursor: pointer;
		box-shadow: 0 1px 2px rgb(0 0 0 / 12%);
	}

	.uf-remove:hover:not(:disabled) {
		border-color: var(--theme-elevation-400);
	}

	.uf-remove:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}

	.uf-remove--inline {
		margin: calc(var(--base) * 1.5) var(--base) var(--base) 0;
		align-self: flex-start;
	}

	.uf-upload--remote .uf-remove {
		margin-top: calc(var(--base) * 1.25);
	}

	.uf-details {
		background: var(--theme-elevation-50);
		border: 1px solid var(--theme-border-color);
		border-radius: var(--style-radius-m);
		box-shadow: 0 1px 2px rgb(0 0 0 / 10%);
	}

	.uf-details header {
		display: flex;
		flex-direction: row;
		flex-wrap: wrap;
		position: relative;
	}

	.uf-details__thumb {
		width: calc(var(--base) * 7);
		flex: 0 0 calc(var(--base) * 7);
		min-height: calc(var(--base) * 7);
		max-height: calc(var(--base) * 7);
		align-self: stretch;
	}

	.uf-main-detail {
		padding: calc(var(--base) * 0.8) calc(var(--base) * 1.2);
		flex-grow: 1;
		flex-basis: 0;
		min-width: 280px;
		max-width: 100%;
		display: flex;
		flex-direction: column;
		justify-content: center;
		align-self: stretch;
		gap: calc(var(--base) * 0.2);
		padding-right: calc(var(--base) * 3);
	}

	.uf-file-meta {
		min-width: 0;
	}

	.uf-file-meta__url {
		display: flex;
		gap: calc(var(--base) * 0.4);
		align-items: center;
		min-width: 0;
	}

	.uf-file-meta__url a,
	.uf-filename-text {
		font-weight: 600;
		color: var(--theme-text);
		text-decoration: none;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.uf-file-meta__url a:hover,
	.uf-file-meta__url a:focus-visible {
		text-decoration: underline;
	}

	.uf-file-meta__size-type {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--theme-elevation-450);
	}

	.uf-copy-wrap {
		position: relative;
		display: inline-flex;
		align-items: center;
		flex: 0 0 auto;
	}

	.uf-copy {
		display: grid;
		place-items: center;
		width: 24px;
		height: 24px;
		padding: 0;
		border: 0;
		border-radius: 50%;
		background: transparent;
		color: var(--theme-elevation-450);
		cursor: pointer;
	}

	.uf-copy:hover {
		color: var(--theme-text);
	}

	.uf-copy-tooltip {
		position: absolute;
		z-index: 3;
		bottom: calc(100% + 6px);
		left: 50%;
		transform: translateX(-50%);
		padding: 4px 8px;
		border-radius: 4px;
		background: var(--theme-elevation-800);
		color: var(--theme-elevation-0);
		font-size: 12px;
		line-height: 1.2;
		white-space: nowrap;
		opacity: 0;
		pointer-events: none;
		transition: opacity 100ms;
	}

	.uf-copy-wrap:hover .uf-copy-tooltip,
	.uf-copy-wrap:focus-within .uf-copy-tooltip,
	.uf-copy-tooltip.visible {
		opacity: 1;
	}

	.uf-remove--details {
		position: absolute;
		top: calc(var(--base) * 0.8);
		right: var(--base);
	}

	.uf-dropzone {
		position: relative;
		display: flex;
		align-items: center;
		box-sizing: border-box;
		width: 100%;
		padding: calc(var(--base) * 2.25) var(--base);
		border: 1px dotted var(--theme-elevation-400);
		border-radius: var(--style-radius-s);
		background: transparent;
		box-shadow: 0 0 0 0 transparent;
		transition: all 100ms cubic-bezier(0, 0.2, 0.2, 1);
	}

	.uf-dropzone.dragging {
		border-color: var(--theme-success-500);
		background: var(--theme-success-150);
		box-shadow: 0 2px 8px rgb(0 0 0 / 18%);
	}

	.uf-dropzone-content {
		display: flex;
		flex-wrap: wrap;
		gap: calc(var(--base) * 0.4);
		justify-content: space-between;
		align-items: center;
		width: 100%;
	}

	.uf-dropzone-buttons {
		display: flex;
		gap: calc(var(--base) * 0.5);
		align-items: center;
	}

	.uf-or-text {
		color: var(--theme-elevation-450);
		text-transform: lowercase;
	}

	.uf-drag-text {
		flex-shrink: 0;
		margin: 0;
		text-transform: lowercase;
		align-self: center;
		color: var(--theme-elevation-450);
	}

	.uf-hidden-input {
		position: absolute;
		width: 1px;
		height: 1px;
		padding: 0;
		margin: -1px;
		overflow: hidden;
		clip: rect(0 0 0 0);
		clip-path: inset(50%);
		white-space: nowrap;
		border: 0;
	}

	@media (max-width: 48rem) {
		.uf-upload {
			flex-wrap: wrap;
			justify-content: space-between;
		}

		.uf-remove--inline {
			margin: var(--base);
			order: 2;
		}

		.uf-file-adjustments {
			order: 3;
			border-top: 2px solid var(--theme-elevation-0);
			padding: calc(var(--base) * 0.5);
			gap: 0;
		}

		.uf-thumb-wrap--selected {
			order: 1;
			width: 50%;
			flex-basis: 50%;
		}

		.uf-details .uf-main-detail {
			padding: var(--base);
			padding-right: calc(var(--base) * 3);
		}
	}
</style>
