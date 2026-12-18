<script lang="ts">
	import type { SVGAttributes } from 'svelte/elements';

	let {
		class: className = undefined,
		...rest
	}: SVGAttributes<SVGSVGElement> = $props();
</script>

<svg width="24" height="24" class={className} viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false" {...rest}>
<path d="M4 12a1 1 0 0 1 1-1h14a1 1 0 1 1 0 2H5a1 1 0 0 1-1-1Z" fill="currentColor" />
</svg>
