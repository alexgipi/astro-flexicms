<script lang="ts">
	import { onMount, type Component } from 'svelte';

	/**
	 * Shell mínimo del editor rich text: el runtime (Tiptap/ProseMirror) se
	 * importa dinámicamente cuando el campo se acerca al viewport, de modo que
	 * su chunk no se descarga en el bundle inicial de FieldRenderer ni en
	 * páginas sin campos richText (o con ellos fuera de pantalla). El contexto
	 * Svelte (i18n del Admin) fluye con normalidad al runtime.
	 */
	type Props = Record<string, any>;
	let props: Props = $props();
	let Runtime = $state<Component<Props> | null>(null);
	let host = $state<HTMLDivElement>();
	let started = false;
	let disposed = false;
	let startedObserver: IntersectionObserver | undefined;

	function start() {
		if (started || disposed) return;
		started = true;
		startedObserver?.disconnect();
		startedObserver = undefined;
		void import('./RichTextEditorRuntime.svelte')
			.then((module) => {
				if (!disposed) Runtime = module.default;
			})
			.catch((error) => {
				console.error('[flexicms] No se pudo cargar el editor rich text', error);
			});
	}

	onMount(() => {
		disposed = false;
		if (typeof IntersectionObserver === 'undefined' || !host) {
			start();
		} else {
			startedObserver = new IntersectionObserver(
				(entries) => {
					if (entries.some((entry) => entry.isIntersecting)) start();
				},
				{ rootMargin: '300px 0px' },
			);
			startedObserver.observe(host);
		}
		return () => {
			disposed = true;
			startedObserver?.disconnect();
		};
	});
</script>

{#if Runtime}
	<Runtime {...props} />
{:else}
	<div class="rte rte--loading" aria-busy="true" bind:this={host}></div>
{/if}

<style>
	.rte--loading {
		min-height: 120px;
	}
</style>
