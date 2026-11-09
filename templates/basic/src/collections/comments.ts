import type { Collection } from "@flexicms/core/flexi/types";

const comments: Collection = {
  slug: "comments",
  labels: { singular: "Comment", plural: "Comments" },
  access: { read: () => true },
  fields: [
    { name: "title", type: "text", label: "Title", required: true },
    { name: "body", type: "textarea", label: "Body" },
    {
      name: "author",
      type: "relationship",
      label: "Author",
      relationTo: "users",
      maxDepth: 1,
    },
  ],
};

export default comments;
