import type { Collection } from "@flexicms/core/flexi/types";

const media: Collection = {
  slug: "media",
  labels: { singular: "Media file", plural: "Media" },
  access: { read: () => true },
  upload: {
    // hideRemoveFile: true,
    imageSizes: {
      thumbnail: { width: 400, height: 400, fit: "cover" },
      card: { width: 800, height: 600, fit: "cover" },
    },
    adminThumbnail: "thumbnail",
  },
  admin: {
    group: {
      en: "Content",
      es: "Contenido",
      ca: "Contingut",
    }
  },
  fields: [
    { name: "alt", type: "text", label: "Alt", required: true },
    { name: "caption", type: "text", label: "Caption" },
  ],
};

export default media;
