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
		// Payload-parity: sin `admin.language`, el campo code es texto plano (no
		// arranca el worker de TypeScript). Configura `admin.language` por campo.
		language = 'plaintext',
		disabled = false,
		error = false,
		id = undefined,
		oninput = undefined,
	}: Props = $props();
</script>

<MonacoEditor {id} bind:value language={language || 'plaintext'} {disabled} {error} {oninput} />
