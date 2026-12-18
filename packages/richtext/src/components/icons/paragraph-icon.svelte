<script lang="ts">
	import type { SVGAttributes } from 'svelte/elements';

	let {
		class: className = undefined,
		...rest
	}: SVGAttributes<SVGSVGElement> = $props();
</script>

<svg width="24" height="24" class={className} viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false" {...rest}>
<path d="M7 5h10a1 1 0 1 1 0 2h-1v12a1 1 0 1 1-2 0v-5h-2a4 4 0 0 1-4-4V7a2 2 0 0 1 2-2h-3a1 1 0 1 1 0-2Zm4 2H9v2a2 2 0 0 0 2 2h2V7H11Z" fill="currentColor" />
</svg>
