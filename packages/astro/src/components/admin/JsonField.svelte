<script lang="ts">
	import MonacoEditor from './MonacoEditor.svelte';

	interface Props {
		value?: string;
		disabled?: boolean;
		error?: boolean;
		id?: string;
		oninput?: (raw: string) => void;
	}

	let {
		value = $bindable(''),
		disabled = false,
		error = false,
		id = undefined,
		oninput = undefined,
	}: Props = $props();
</script>

<MonacoEditor {id} bind:value language="json" {disabled} {error} {oninput} />
