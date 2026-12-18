<script lang="ts">
	import type { SVGAttributes } from 'svelte/elements';

	let {
		class: className = undefined,
		...rest
	}: SVGAttributes<SVGSVGElement> = $props();
</script>

<svg width="24" height="24" class={className} viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false" {...rest}>
<path fill-rule="evenodd" clip-rule="evenodd" d="M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5Zm2 0v14h12V5H6Z" fill="currentColor" />
</svg>
