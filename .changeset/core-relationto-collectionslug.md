---
'@flexicms/core': patch
---

Type `relationTo` on `relationship` and `upload` fields with `CollectionSlug | CollectionSlug[]` (falling back to `string` when generated types are not available). `CollectionSlug`, `GeneratedCollections`, `GeneratedGlobals` and `GlobalSlug` move to `flexi/types.ts` and are re-exported from `local-api/types.ts`; `CollectionField` remains as a compatibility alias for generic code.
