# @flexicms/json-tree-viewer

Reusable Svelte 5 JSON tree viewer used by the FlexiCMS Admin API view.

```svelte
<script lang="ts">
  import { JSONTreeViewer } from '@flexicms/json-tree-viewer';
</script>

<JSONTreeViewer json={data} />
```

## Props

| Prop | Type | Description |
| --- | --- | --- |
| `json` | `unknown` | JSON value to render. Objects and arrays render as collapsible branches. |
| `class` | `string?` | Optional class for the outer `.json-tree-viewer` wrapper. |

The component derives its colors from the host theme tokens (`--color-success-450`, `--color-warning-450`, `--theme-elevation-*`, `--font-mono`, `--base`) and includes fallbacks for standalone usage.
