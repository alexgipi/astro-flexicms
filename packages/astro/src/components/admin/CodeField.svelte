<script lang="ts">
	import MonacoEditor from './MonacoEditor.svelte';

	interface Props {
		value?: string;
		language?: string;
		disabled?: boolean;
		error?: boolean;
		id?: string;
		oninput?: (raw: string) => void;
	}

	let {
		value = $bindable(''),
		language = 'javascript',
		disabled = false,
		error = false,
		id = undefined,
		oninput = undefined,
	}: Props = $props();
</script>

<MonacoEditor {id} bind:value language={language || 'javascript'} {disabled} {error} {oninput} />
