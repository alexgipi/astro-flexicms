<script lang="ts" generics="T extends object">
    import { useLivePreview } from '@flexicms/live-preview/svelte';

    let {
        serverURL,
        initialData,
    }: {
        serverURL: string;
        /** Tipo generado de la colección (p. ej. `Posts`), sin index signature. */
        initialData: T;
    } = $props();

    // depth debe coincidir con el de la petición inicial en la página .astro.
    // El hook captura intencionadamente el valor inicial de ambas props.
    // svelte-ignore state_referenced_locally
    const preview = useLivePreview<T>({ serverURL, initialData, depth: 1 });
</script>

<p>Draft preview · client-side</p>
{#if preview.isLoading}<p>Loading…</p>{/if}
<h1>{String((preview.data as { title?: unknown }).title ?? 'Untitled')}</h1>
<p>
    {String((preview.data as { body?: unknown }).body ?? 'No content')}
</p>
