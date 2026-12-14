
import type { Collection } from "@flexicms/core/flexi/types";
import { generateKeyBetween, generateNKeysBetween, isValidOrderKey } from "@flexicms/core/orderable";

const COLLECTION = "product_categories";
const ORDER_SORT = [{ field: "order", direction: "asc" }];

type CategoryRow = Record<string, unknown> & { id: string | number };

function relationId(value: unknown): string | undefined {
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const ref = value as { id?: unknown; value?: unknown };
    const id = ref.id ?? ref.value;
    if (typeof id === "string" || typeof id === "number") return String(id);
  }
  return undefined;
}

function orderKey(value: unknown): string | null {
  return isValidOrderKey(value) ? value : null;
}

/** Lazy, idempotent backfill: legacy docs without a key are re-keyed as a whole. */
async function ensureOrderKeys(flexicms: any, req: any): Promise<void> {
  const all = await flexicms.find({
    collection: COLLECTION,
    sort: [{ field: "createdAt", direction: "asc" }, { field: "id", direction: "asc" }],
    limit: 0,
    depth: 0,
    joins: false,
    showHiddenFields: true,
  })
  const docs = all.docs as CategoryRow[]
  if (docs.every((doc) => isValidOrderKey(doc.order))) return

  const children = new Map<string | null, CategoryRow[]>()
  const ids = new Set(docs.map((doc) => String(doc.id)))
  for (const doc of docs) {
    const parentId = relationId(doc.parent)
    const key = parentId && ids.has(parentId) ? parentId : null
    children.set(key, [...(children.get(key) ?? []), doc])
  }

  // Depth-first walk: children land immediately below their parent.
  const ordered: CategoryRow[] = []
  const visited = new Set<string>()
  const visit = (parentId: string | null): void => {
    for (const doc of children.get(parentId) ?? []) {
      const id = String(doc.id)
      if (visited.has(id)) continue
      visited.add(id)
      ordered.push(doc)
      visit(id)
    }
  }
  visit(null)
  for (const doc of docs) {
    const id = String(doc.id)
    if (visited.has(id)) continue
    visited.add(id)
    ordered.push(doc)
  }

  const keys = generateNKeysBetween(null, null, ordered.length)
  for (let index = 0; index < ordered.length; index++) {
    const doc = ordered[index]
    if (doc.order === keys[index]) continue
    await flexicms.update({
      collection: COLLECTION,
      id: doc.id,
      data: { order: keys[index] },
      req,
    })
  }
}

const productCategories: Collection = {
  slug: COLLECTION,
  labels: { singular: "Product Category", plural: "Product Categories" },
  access: {
    read: () => true
  },
  admin: {
    useAsTitle: "title",
    tree: { parentField: "parent", field: "title", sortField: "order" },
    group: {
      en: "Content",
      es: "Contenido",
      ca: "Contingut",
    }
  },
  defaultSort: "order",
  hooks: {
    beforeValidate: [
      async ({ data, originalDoc, req }: any) => {
        if (!data) return data

        const flexicms = req.flexicms
        // The Admin can serialize an unset text field as an empty string.
        if (!isValidOrderKey(data.order)) delete data.order

        // `data.parent` can be null/undefined when the relationship is cleared.
        const parentValue = data.parent !== undefined ? data.parent : originalDoc?.parent
        const parentId = relationId(parentValue)

        const existing = await flexicms.find({
          collection: COLLECTION,
          where: {
            and: [
              { slug: { equals: data.slug } },
              parentId
                ? { parent: { equals: parentId } }
                : { parent: { exists: false } },
              { id: { not_equals: originalDoc?.id } },
            ],
          },
          limit: 1,
          joins: false,
        })

        if (existing.docs.length) {
          throw new Error('A category with this slug already exists under this parent.')
        }

        // Assign order only when creating or changing parent.
        const previousParentId = relationId(originalDoc?.parent)
        if (originalDoc && parentId === previousParentId) return data

        await ensureOrderKeys(flexicms, req)

        if (!parentId) {
          // Root: first in the table, above every existing document.
          const first = await flexicms.find({
            collection: COLLECTION,
            sort: ORDER_SORT,
            limit: 1,
            depth: 0,
            joins: false,
            showHiddenFields: true,
          })
          data.order = generateKeyBetween(null, orderKey(first.docs[0]?.order))
          return data
        }

        // Child: between its parent and the parent's first child, so it shows
        // up as the first child, immediately below the parent in the flat list.
        const parent = await flexicms.findByID({
          collection: COLLECTION,
          id: parentId,
          depth: 0,
          joins: false,
          showHiddenFields: true,
        })
        const parentOrder = orderKey(parent?.order)
        if (!parentOrder) throw new Error('Parent category has no valid order key.')

        const firstChild = await flexicms.find({
          collection: COLLECTION,
          where: { parent: { equals: parentId } },
          sort: ORDER_SORT,
          limit: 1,
          depth: 0,
          joins: false,
          showHiddenFields: true,
        })

        let upper = orderKey(firstChild.docs[0]?.order)
        if (!upper || upper <= parentOrder) {
          // No children yet (or an inverted legacy key): use the next document
          // after the parent as the upper bound.
          const next = await flexicms.find({
            collection: COLLECTION,
            where: { order: { greater_than: parentOrder } },
            sort: ORDER_SORT,
            limit: 1,
            depth: 0,
            joins: false,
            showHiddenFields: true,
          })
          upper = orderKey(next.docs[0]?.order)
        }

        data.order = generateKeyBetween(parentOrder, upper)
        return data
      },
    ],
  },
  indexes: [
    {
      fields: ['parent', 'slug'],
      unique: true,
    },
  ],
  fields: [
    { name: "title", type: "text", label: "Title", required: true },
    {
      name: "slug",
      type: "slug",
      label: "Slug",
      required: true,
      admin: {
        position: "sidebar",
      }
    },
    {
      name: "parent",
      type: "relationship",
      label: "Parent Category",
      relationTo: "product_categories",
      admin: {
        position: "sidebar",
      }
    },
    {
      name: "order",
      type: "text",
      hidden: true,
    },
    { name: "body", type: "textarea", label: "Body" },
    {
      name: "subcategories",
      type: "join",
      label: "Subcategories",
      collection: COLLECTION,
      on: "parent",
      defaultLimit: 100,
      maxDepth: 1,
      admin: {
        defaultColumns: ["title", "slug"],
        position: "sidebar",
      },
    },
  ],
};

export default productCategories;
